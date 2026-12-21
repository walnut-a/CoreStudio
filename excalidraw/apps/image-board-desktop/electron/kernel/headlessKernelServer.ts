import { randomUUID } from "node:crypto";
import fs from "node:fs/promises";
import path from "node:path";
import { createSyncKernel } from "./syncKernel";
import { autoLinkDeliveryDirectory } from "./autoLinkDeliveryDirectory";
import {
  resolveProjectBindingTarget,
  type AgentAvailableProject,
} from "./projectDiscovery";
import { LinkedDirectoryStore } from "../project/linkedDirectories";
import { findLinkedDirectoryRuntime } from "../project/linkedDirectoryRuntime";
import { createLocalBridgeServer } from "../agent/localBridgeServer";
import { createTaskGrantStore } from "../agent/taskGrants";
import { createReadAgentProjectCommand } from "../agent/readAgentProjectCommand";
import { createPrepareAgentWriterCommand } from "../agent/prepareAgentWriterCommand";
import { createStableBoardSessionClaimStore } from "../room/stableBoardSessionClaimStore";
import { createProjectProcessLeaseRegistry } from "../room/projectProcessLease";
import { executeProjectRoomAgentWriterCommand } from "../room/projectRoomAgentWriter";
import { writeTextAtomic } from "../project/atomicProjectFile";
import {
  ensureProjectStableBoardId,
  persistImageAssets,
  readProjectBundle,
  readProjectManifestSnapshot,
  writeProjectScene,
} from "../projectFs";

export interface HeadlessKernelServerOptions {
  settingsDirectory: string;
  sessionPath: string;
  preferredPort?: number;
  projectPaths?: string[];
  appName?: string;
  allowHeadlessDelivery?: boolean;
}

export async function startHeadlessKernelServer(
  options: HeadlessKernelServerOptions,
) {
  const settingsDirectory = path.resolve(options.settingsDirectory);
  const sessionPath = path.resolve(options.sessionPath);
  await fs.mkdir(settingsDirectory, { recursive: true });
  await fs.mkdir(path.dirname(sessionPath), { recursive: true });

  const registeredProjects = new Map<
    string,
    {
      projectPath: string;
      name: string;
      agentAccess: {
        token: string;
        enabled: boolean;
        stableBoardId: string;
      };
    }
  >();

  const registerProject = async (projectPath: string) => {
    const resolvedPath = await fs.realpath(projectPath);
    const { project, stableBoardId } = await ensureProjectStableBoardId(
      resolvedPath,
    );
    const record = {
      projectPath: resolvedPath,
      name: project.name,
      agentAccess: {
        token: project.agentAccess.token,
        enabled: project.agentAccess.enabled,
        stableBoardId,
      },
    };
    registeredProjects.set(stableBoardId, record);
    return record;
  };

  for (const projectPath of options.projectPaths ?? []) {
    await registerProject(projectPath);
  }

  const claims = createStableBoardSessionClaimStore();
  const leaseRegistry = createProjectProcessLeaseRegistry({
    appName: options.appName ?? "CoreStudio Kernel",
    pid: process.pid,
    processNonce: randomUUID(),
  });

  let bridgeHandle: Awaited<ReturnType<typeof createLocalBridgeServer>> | null =
    null;

  const kernel = createSyncKernel({
    room: {
      readProjectBundle,
      writeProjectScene,
      projectProcessLeaseRegistry: leaseRegistry,
    },
    getProjectByStableBoardId: async (id) => registeredProjects.get(id) ?? null,
    readProject: readProjectManifestSnapshot,
    claimPage: (input) => claims.claim(input),
    onActorRevoked: (actorId) => claims.revokeActor(actorId),
    disconnectAgentFromRoom: (roomId, actorId) => {
      bridgeHandle?.disconnectAgent(roomId, actorId);
    },
  });

  kernel.lifecycle.start();
  const participantIssuerToken = randomUUID();

  bridgeHandle = await createLocalBridgeServer({
    preferredPort: options.preferredPort ?? 0,
    isAgentAccessEnabled: () => true,
    getCurrentProject: () => [...registeredProjects.values()][0] ?? null,
    participantIssuerToken,
    grants: createTaskGrantStore(),
    issueAgentSession: (input) => kernel.sessionStore.issue(input),
    resolveAgentSession: (ref) => kernel.sessionStore.resolve(ref),
    getProjectRoomParticipantState: async ({ project, actorId, threadId }) =>
      (
        await kernel.roomService.findOpenRoom(project.projectPath)
      )?.getParticipantSelectionByActor(actorId ?? `codex:${threadId}`) ?? null,
    isAgentBoardLive: (actorId, roomId) => {
      if (kernel.lifecycle.isBoardLive(actorId, roomId)) return true;
      if (options.allowHeadlessDelivery === false) return false;
      const binding = kernel.lifecycle
        .listBindings()
        .find((item) => item.actorId === actorId && item.roomId === roomId);
      if (!binding) return false;
      const room = kernel.roomService.manager.get(binding.project.projectId);
      return (
        room?.identity.roomId === roomId &&
        room.identity.sessionEpoch === binding.sessionEpoch &&
        room.lifecycle !== "closed" &&
        room.lifecycle !== "closing"
      );
    },
    onArtifactDelivered: ({ project, sourcePath }) =>
      autoLinkDeliveryDirectory({
        projectPath: project.projectPath,
        profileDirectory: settingsDirectory,
        sourcePath,
      }),
    getProjectLinkedDirectories: async (projectPath) => {
      const realProject = await fs.realpath(projectPath).catch(() => projectPath);
      const runtime = findLinkedDirectoryRuntime(realProject);
      const snapshot =
        runtime && !runtime.isClosed
          ? runtime.store.snapshot()
          : (await LinkedDirectoryStore.open(realProject, settingsDirectory)).snapshot();
      return snapshot.roots
        .filter((root) => root.linked)
        .map((root) => ({
          id: root.id,
          name: root.name,
          ...(root.path ? { path: root.path } : {}),
          status: root.status,
          fileCount: snapshot.files.filter(
            (f) => f.rootId === root.id && f.listed,
          ).length,
        }));
    },
    listAvailableProjects: async () => {
      const openPaths = new Set(
        kernel
          .listOpenRooms()
          .map((room) => room.identity.canonicalProjectPath),
      );
      const byPath = new Map<string, AgentAvailableProject>();
      for (const room of kernel.listOpenRooms()) {
        const p = room.identity.canonicalProjectPath;
        const manifest = await readProjectManifestSnapshot(p).catch(() => null);
        byPath.set(p, {
          projectId: room.identity.projectId,
          name: manifest?.name ?? path.basename(p),
          projectPath: p,
          ...(manifest?.stableBoardId
            ? { stableBoardId: manifest.stableBoardId }
            : {}),
          open: true,
          active: false,
        });
      }
      for (const [stableId, rec] of registeredProjects) {
        if (byPath.has(rec.projectPath)) {
          byPath.get(rec.projectPath)!.stableBoardId = stableId;
          continue;
        }
        const manifest = await readProjectManifestSnapshot(
          rec.projectPath,
        ).catch(() => null);
        byPath.set(rec.projectPath, {
          projectId: manifest?.projectId ?? null,
          name: manifest?.name ?? rec.name,
          projectPath: rec.projectPath,
          stableBoardId: stableId,
          open: openPaths.has(rec.projectPath),
          active: false,
        });
      }
      return [...byPath.values()];
    },
    bindAgentProject: async ({
      actorId,
      sessionRef,
      displayLabel,
      project,
      projectPath,
      projectId,
      stableBoardId,
    }) => {
      const openPaths = new Set(
        kernel
          .listOpenRooms()
          .map((room) => room.identity.canonicalProjectPath),
      );
      const candidates: AgentAvailableProject[] = [];
      for (const [stableId, rec] of registeredProjects) {
        const manifest = await readProjectManifestSnapshot(
          rec.projectPath,
        ).catch(() => null);
        candidates.push({
          projectId: manifest?.projectId ?? null,
          name: manifest?.name ?? rec.name,
          projectPath: rec.projectPath,
          stableBoardId: stableId,
          open: openPaths.has(rec.projectPath),
          active: false,
        });
      }
      const target = resolveProjectBindingTarget(
        { project, projectPath, projectId, stableBoardId },
        candidates,
      );
      const registered = await registerProject(target.projectPath).catch(() => {
        throw Object.assign(
          new Error(
            `目标目录不是有效的 CoreStudio 项目（缺少 project.json）：${target.projectPath}`,
          ),
          { code: "BAD_REQUEST", details: { projectPath: target.projectPath } },
        );
      });
      const bound = await kernel.lifecycle.bindDirect({
        actorId,
        sessionRef,
        displayLabel,
        stableBoardId: registered.agentAccess.stableBoardId,
        project: {
          projectPath: registered.projectPath,
          name: registered.name,
          agentAccess: registered.agentAccess,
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
    },
    resolveAgentProject: (identity) =>
      kernel.lifecycle.resolveTarget(identity.actorId!),
    claimStableBoardSession: (input) =>
      kernel.lifecycle.claim({
        ...input,
        actorId: input.actorId!,
        sessionRef: input.threadId,
      }),
    renderer: {
      request: async () => {
        throw new Error(
          "Headless SyncKernel does not attach a desktop renderer.",
        );
      },
    },
    readAgentProjectCommand: createReadAgentProjectCommand({
      readProjectBundle,
      inspectProjectHealth: async () => ({}),
      getRoomScene: async (projectPath) =>
        (await kernel.roomService.openProject(projectPath)).getSnapshot().scene,
    }),
    prepareAgentWriterCommand: createPrepareAgentWriterCommand({
      readProjectBundle,
    }),
    withAgentWriterCommand: async (
      { project, actorId, displayLabel, request, dryRun },
      prepare,
    ) => {
      const room = await kernel.roomService.openProject(project.projectPath);
      return executeProjectRoomAgentWriterCommand({
        room,
        settingsDirectory,
        actorId: actorId!,
        displayLabel,
        prepare,
        request,
        dryRun,
        persistAssets: (files) =>
          persistImageAssets({ projectPath: project.projectPath, files }),
      });
    },
  });

  await writeTextAtomic(
    sessionPath,
    JSON.stringify(
      {
        bridge: { baseUrl: bridgeHandle.baseUrl, mcpUrl: bridgeHandle.mcpUrl },
        projectToken: "",
        participantIssuerToken,
        pid: process.pid,
        mode: "headless-kernel",
      },
      null,
      2,
    ),
    0o600,
  );

  let stopped = false;
  const stop = async () => {
    if (stopped) return;
    stopped = true;
    kernel.lifecycle.stop();
    await bridgeHandle?.close();
    await kernel.closeAllRooms("app-closed");
    await fs.rm(sessionPath, { force: true }).catch(() => {});
  };

  return {
    baseUrl: bridgeHandle.baseUrl,
    mcpUrl: bridgeHandle.mcpUrl,
    sessionPath,
    participantIssuerToken,
    kernel,
    registerProject,
    stop,
  };
}
