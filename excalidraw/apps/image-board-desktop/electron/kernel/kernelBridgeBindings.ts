import fs from "node:fs/promises";
import path from "node:path";

import type { RoomCollectedLinkedFile } from "../../src/shared/agentBridgeTypes";
import type { ProjectAssetPayload } from "../../src/shared/desktopBridgeTypes";
import { isPresentationAsset } from "../../src/shared/htmlPresentation";
import { IMAGE_MIME_TYPE_BY_EXTENSION } from "../../src/shared/imageFormatProtocol";
import {
  linkedAsset,
  sourceName,
  type LinkedDirectorySnapshot,
} from "../../src/shared/linkedDirectories";
import type {
  ImageAssetRequestRendition,
  ImageRecordMap,
} from "../../src/shared/projectTypes";
import { resolvePresentationAsset } from "../project/htmlPresentations";
import { readLinkedText } from "../project/linkedAccess";
import { LinkedDirectoryStore } from "../project/linkedDirectories";
import { findLinkedDirectoryRuntime } from "../project/linkedDirectoryRuntime";
import { collectPresentation } from "../project/linkedPresentation";
import { ProjectRoomError } from "../room/projectRoom";
import type { createProjectRoomTicketStore } from "../room/projectRoomTicketStore";
import { autoLinkDeliveryDirectory } from "./autoLinkDeliveryDirectory";
import {
  resolveProjectBindingTarget,
  type AgentAvailableProject,
  type ProjectBindingQuery,
} from "./projectDiscovery";
import type { SyncKernel } from "./syncKernel";

export type ProjectRoomTicketStore = ReturnType<
  typeof createProjectRoomTicketStore
>;

export interface SyncKernelBridgeBindingsOptions {
  kernel: SyncKernel;
  settingsDirectory: string;
  listAvailableProjects: () => Promise<AgentAvailableProject[]>;
  ensureProjectForBinding: (projectPath: string) => Promise<{
    projectPath: string;
    name: string;
    stableBoardId: string;
    agentAccess: { token: string; enabled: boolean };
  }>;
  resolveActorId?: (input: { actorId?: string; sessionRef: string }) => string;
  ticketStore?: ProjectRoomTicketStore;
  readProjectAssetPayloads?: (input: {
    projectPath: string;
    fileIds: string[];
    rendition: ImageAssetRequestRendition;
  }) => Promise<Array<ProjectAssetPayload | null>>;
  copyLinkedImage?: (
    projectPath: string,
    targetPath: string,
    mimeType: string,
  ) => Promise<{
    fileId: string;
    width: number;
    height: number;
    imageRecords: ImageRecordMap;
  }>;
}

const FALLBACK_STORE_SCAN_TTL_MS = 2_000;
const FALLBACK_STORE_CACHE_LIMIT = 16;

interface CachedFallbackStore {
  store: LinkedDirectoryStore;
  lastScannedAt: number;
  manifestSig: string;
}

// Unified SyncKernel bridge bindings consumed by both Electron desktop host and
// headless SyncKernel runners so Desktop GUI, Embedded Agent Board, and MCP
// Agents all interact with the exact same kernel behavior.
export function createSyncKernelBridgeBindings(
  options: SyncKernelBridgeBindingsOptions,
) {
  const { kernel, settingsDirectory } = options;
  const fallbackStores = new Map<string, CachedFallbackStore>();

  const canonicalPath = async (projectPath: string) =>
    fs.realpath(projectPath).catch(() => projectPath);

  const readManifestSignature = async (realProject: string): Promise<string> => {
    const manifestPath = path.join(realProject, "linked-directories.json");
    try {
      const stat = await fs.stat(manifestPath, { bigint: true });
      return `${stat.dev}:${stat.ino}:${stat.size}:${stat.mtimeNs}:${stat.ctimeNs}`;
    } catch {
      return "missing";
    }
  };

  const getLinkedStoreForProject = async (
    projectPath: string,
    { refreshIfStale }: { refreshIfStale: boolean },
  ): Promise<LinkedDirectoryStore> => {
    const realProject = await canonicalPath(projectPath);
    const runtime = findLinkedDirectoryRuntime(realProject);
    if (runtime && !runtime.isClosed) {
      fallbackStores.delete(realProject);
      return runtime.store;
    }
    const manifestSig = await readManifestSignature(realProject);
    const existing = fallbackStores.get(realProject);
    if (existing && existing.manifestSig === manifestSig) {
      fallbackStores.delete(realProject);
      fallbackStores.set(realProject, existing);
      if (
        refreshIfStale &&
        Date.now() - existing.lastScannedAt >= FALLBACK_STORE_SCAN_TTL_MS
      ) {
        await existing.store.scan().catch(() => undefined);
        existing.lastScannedAt = Date.now();
        existing.manifestSig = await readManifestSignature(realProject);
      }
      return existing.store;
    }
    if (existing) {
      fallbackStores.delete(realProject);
    }
    const store = await LinkedDirectoryStore.open(
      realProject,
      settingsDirectory,
    );
    if (refreshIfStale) {
      await store.scan().catch(() => undefined);
    }
    fallbackStores.set(realProject, {
      store,
      lastScannedAt: refreshIfStale ? Date.now() : 0,
      manifestSig: await readManifestSignature(realProject),
    });
    while (fallbackStores.size > FALLBACK_STORE_CACHE_LIMIT) {
      const oldest = fallbackStores.keys().next().value;
      if (!oldest) break;
      fallbackStores.delete(oldest);
    }
    return store;
  };

  const evictProjectCache = async (projectPath: string) => {
    const realProject = await canonicalPath(projectPath);
    fallbackStores.delete(realProject);
  };

  const authorizeRoomByResumeToken = (resumeToken: string) => {
    if (!options.ticketStore) {
      throw new ProjectRoomError(
        "ROOM_CLOSED",
        "Project room tickets are not enabled on this host.",
      );
    }
    const grantedIdentity = options.ticketStore.getGrantedIdentity({
      launchTicket: null,
      resumeToken,
    });
    const room = kernel.roomService.manager.get(grantedIdentity.projectId);
    if (!room) {
      throw new ProjectRoomError(
        "ROOM_CLOSED",
        "The project room is no longer active.",
      );
    }
    options.ticketStore.authorizeResumeToken(resumeToken, room.identity);
    return room;
  };

  const onArtifactDelivered = async ({
    project,
    sourcePath,
  }: {
    project: { projectPath: string };
    sourcePath: string;
  }) => {
    const linked = await autoLinkDeliveryDirectory({
      projectPath: project.projectPath,
      profileDirectory: settingsDirectory,
      sourcePath,
    });
    await evictProjectCache(project.projectPath);
    return linked;
  };

  const getProjectLinkedDirectories = async (projectPath: string) => {
    const store = await getLinkedStoreForProject(projectPath, {
      refreshIfStale: false,
    });
    const snapshot = store.snapshot();
    return snapshot.roots
      .filter((root) => root.linked)
      .map((root) => ({
        id: root.id,
        name: root.name,
        ...(root.path ? { path: root.path } : {}),
        status: root.status,
        fileCount: snapshot.files.filter((f) => f.rootId === root.id && f.listed)
          .length,
      }));
  };

  const bindAgentProject = async ({
    actorId,
    sessionRef,
    displayLabel,
    project,
    projectPath,
    projectId,
    stableBoardId,
  }: ProjectBindingQuery & {
    actorId: string;
    sessionRef: string;
    displayLabel: string;
  }) => {
    const candidates = await options.listAvailableProjects();
    const target = resolveProjectBindingTarget(
      { project, projectPath, projectId, stableBoardId },
      candidates,
    );
    const ensured = await options
      .ensureProjectForBinding(target.projectPath)
      .catch((error: unknown) => {
        const code =
          error && typeof error === "object" && "code" in error
            ? String((error as { code?: unknown }).code)
            : "";
        if (code === "ENOENT" || code === "ENOTDIR") {
          throw Object.assign(
            new Error(
              `目标目录不是有效的 CoreStudio 项目（缺少 project.json）：${target.projectPath}`,
            ),
            { code: "BAD_REQUEST", details: { projectPath: target.projectPath } },
          );
        }
        throw Object.assign(
          error instanceof Error ? error : new Error(String(error)),
          {
            code: code && code !== "ENOENT" ? code : "BAD_REQUEST",
            details: { projectPath: target.projectPath },
          },
        );
      });
    const resolvedActorId = options.resolveActorId
      ? options.resolveActorId({ actorId, sessionRef })
      : actorId;
    const bound = await kernel.lifecycle.bindDirect({
      actorId: resolvedActorId,
      sessionRef,
      displayLabel,
      stableBoardId: ensured.stableBoardId,
      project: {
        projectPath: ensured.projectPath,
        name: ensured.name,
        agentAccess: ensured.agentAccess,
      },
    });
    return {
      bound: true as const,
      project: {
        projectId: bound.project.projectId,
        name: bound.project.name,
        projectPath: bound.project.projectPath,
        stableBoardId: bound.stableBoardId,
      },
      roomId: bound.roomId,
      autoDelivery: { active: true },
    };
  };

  const readProjectRoomAssets = options.readProjectAssetPayloads
    ? async ({
        resumeToken,
        fileIds,
        rendition,
      }: {
        resumeToken: string;
        fileIds: string[];
        rendition: ImageAssetRequestRendition;
      }) => {
        const room = authorizeRoomByResumeToken(resumeToken);
        const payloads = await options.readProjectAssetPayloads!({
          projectPath: room.identity.canonicalProjectPath,
          fileIds,
          rendition,
        });
        return payloads.filter(
          (payload): payload is NonNullable<typeof payloads[number]> =>
            payload !== null,
        );
      }
    : undefined;

  const resolveProjectRoomPresentation = options.ticketStore
    ? async ({
        resumeToken,
        asset,
      }: {
        resumeToken: string;
        asset: string;
      }) => {
        const room = authorizeRoomByResumeToken(resumeToken);
        if (!isPresentationAsset(asset)) {
          throw Object.assign(new Error("无效的 HTML 素材。"), {
            code: "BAD_REQUEST",
          });
        }
        const targetPath = await resolvePresentationAsset(
          room.identity.canonicalProjectPath,
          asset,
        );
        const stats = await fs.stat(targetPath).catch(() => null);
        if (!stats?.isFile()) {
          throw Object.assign(new Error("找不到对应的 HTML 卡片文件。"), {
            code: "NOT_FOUND",
          });
        }
        const actorId = options.ticketStore?.getGrantedActorId(resumeToken);
        return {
          projectPath: room.identity.canonicalProjectPath,
          asset,
          ...(actorId ? { actorId } : {}),
        };
      }
    : undefined;

  const readProjectRoomLinkedDirectories = options.ticketStore
    ? async (resumeToken: string): Promise<LinkedDirectorySnapshot> => {
        const room = authorizeRoomByResumeToken(resumeToken);
        const store = await getLinkedStoreForProject(
          room.identity.canonicalProjectPath,
          { refreshIfStale: true },
        );
        const snapshot = store.snapshot();
        // Strip absolute host directory paths before exposing to browser consumers.
        return {
          roots: snapshot.roots.map(({ path: _hostPath, ...rest }) => rest),
          files: snapshot.files,
          folders: snapshot.folders,
        };
      }
    : undefined;

  const collectProjectRoomLinkedFile = options.ticketStore
    ? async ({
        resumeToken,
        sourceId,
      }: {
        resumeToken: string;
        sourceId: string;
      }): Promise<RoomCollectedLinkedFile> => {
        const room = authorizeRoomByResumeToken(resumeToken);
        const realProject = await canonicalPath(
          room.identity.canonicalProjectPath,
        );
        const store = await getLinkedStoreForProject(realProject, {
          refreshIfStale: false,
        });
        const { file } = store.get(sourceId);
        const name = sourceName(file);
        if (file.kind === "image") {
          if (!options.copyLinkedImage) {
            throw Object.assign(new Error("当前内核未启用图片复制能力。"), {
              code: "CAPABILITY_UNAVAILABLE",
            });
          }
          const target = await store.resolve(sourceId);
          const ext = path.extname(target).slice(1).toLowerCase();
          const mime =
            IMAGE_MIME_TYPE_BY_EXTENSION[
              ext as keyof typeof IMAGE_MIME_TYPE_BY_EXTENSION
            ];
          if (!mime) {
            throw Object.assign(new Error("不支持此图片格式。"), {
              code: "BAD_REQUEST",
            });
          }
          const copied = await options.copyLinkedImage(
            realProject,
            target,
            mime,
          );
          return {
            kind: "image",
            fileId: copied.fileId,
            width: copied.width,
            height: copied.height,
            name,
            imageRecords: copied.imageRecords,
          };
        }
        if (file.kind === "html") {
          const collected = await collectPresentation(
            store,
            linkedAsset(sourceId),
          );
          const copiedPath = await resolvePresentationAsset(
            realProject,
            collected.asset,
          );
          const size = (await fs.stat(copiedPath).catch(() => null))?.size ?? 0;
          return {
            kind: "html",
            asset: collected.asset,
            name,
            size,
          };
        }
        if (file.kind === "markdown" || file.kind === "text") {
          const text = await readLinkedText(store, sourceId, 16 * 1024 * 1024);
          return {
            kind: "markdown",
            name,
            text,
          };
        }
        throw Object.assign(
          new Error("Agent Board 暂不支持直接放置此类文件，请在桌面端打开。"),
          { code: "BAD_REQUEST" },
        );
      }
    : undefined;

  return {
    authorizeRoomByResumeToken,
    evictProjectCache,
    onArtifactDelivered,
    getProjectLinkedDirectories,
    listAvailableProjects: options.listAvailableProjects,
    bindAgentProject,
    readProjectRoomAssets,
    resolveProjectRoomPresentation,
    readProjectRoomLinkedDirectories,
    collectProjectRoomLinkedFile,
  };
}
