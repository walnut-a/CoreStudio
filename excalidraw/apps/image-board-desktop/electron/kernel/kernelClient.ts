import { createHash, randomUUID } from "node:crypto";
import { readFile as fsReadFile, stat as fsStat } from "node:fs/promises";
import path from "node:path";
import {
  AGENT_HTTP_ROUTES,
  createAgentError,
  createAgentOk,
  isAgentErrorCode,
  type AgentEnvelope,
  type AgentErrorEnvelope,
} from "../../src/shared/agentBridgeTypes";
import { IMAGE_FILE_EXTENSIONS } from "../../src/shared/imageFormatProtocol";
import {
  MAX_HTML_ARTIFACT_BYTES,
  MAX_MARKDOWN_ARTIFACT_BYTES,
} from "../agent/agentWriteRequest";
import {
  inspectImageDimensions,
  readLocalImagePayload,
} from "../agent/localImagePayload";
import { getAgentSessionPath } from "../agent/sessionPaths";
import { safeOpenRegularFile } from "../project/safeFileAccess";

export interface KernelBridgeConnection {
  baseUrl: string;
  projectToken: string;
  participantIssuerToken?: string;
}

export interface KernelFetchInit {
  method?: string;
  headers?: Record<string, string>;
  body?: string;
}

export interface KernelFetchResponse {
  json: () => Promise<unknown>;
}

export type KernelFetch = (
  url: string,
  init?: KernelFetchInit,
) => Promise<KernelFetchResponse>;

export interface KernelClientOptions {
  connection?: KernelBridgeConnection;
  env?: NodeJS.ProcessEnv;
  platform?: NodeJS.Platform;
  homeDir?: string;
  fetch?: KernelFetch;
  readFile?: (filePath: string, encoding: "utf8") => Promise<string>;
  randomId?: () => string;
}

const RECOVERY_HINTS: Record<string, string> = {
  BRIDGE_UNAVAILABLE:
    "Start CoreStudio and ensure Agent Bridge is enabled, then retry.",
  AGENT_TARGET_REQUIRED:
    "Call bind_project() (or list_projects() then bind_project(project=...)) to bind this conversation to a CoreStudio project directly, or call board_claim(stableBoardId, pageNonce) if using an embedded browser Board.",
  ACTOR_CLAIM_REQUIRED:
    "Call bind_project() (or list_projects() then bind_project(project=...)) to bind a project directly, or board_claim(stableBoardId, pageNonce) for an embedded browser Board.",
  PROJECT_REQUIRED:
    "Call list_projects() to inspect available open and recent projects, then call bind_project(project=<name or absolute path>).",
  WRITEBACK_CONFLICT:
    "The user edited, locked, or deleted the target card on canvas. Keep the user's changes or use a new artifactId/requestId if creating a separate variant.",
  PROJECT_MISMATCH:
    "The Board claim or reference belongs to a different project. Call list_projects() / bind_project() or ask the user for a fresh connection reference.",
};

const isObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

const isAgentEnvelope = (value: unknown): value is AgentEnvelope<unknown> => {
  if (!isObject(value)) return false;
  if (value.ok === true) return "data" in value;
  if (value.ok !== false || !isObject(value.error)) return false;
  return (
    isAgentErrorCode(value.error.code) &&
    typeof value.error.message === "string"
  );
};

const normalizeBaseUrl = (baseUrl: string) => baseUrl.replace(/\/+$/, "");

function enrichError(envelope: AgentErrorEnvelope): AgentErrorEnvelope;
function enrichError<T>(envelope: AgentEnvelope<T>): AgentEnvelope<T>;
function enrichError<T>(envelope: AgentEnvelope<T>): AgentEnvelope<T> {
  if (envelope.ok) return envelope;
  const hint = RECOVERY_HINTS[envelope.error.code];
  if (!hint) return envelope;
  const err = envelope.error as AgentErrorEnvelope["error"] & {
    recoveryHint?: string;
  };
  if (err.recoveryHint) return envelope;
  return {
    ok: false,
    error: {
      ...err,
      recoveryHint: hint,
    } as AgentErrorEnvelope["error"],
  };
}

const bridgeUnavailable = (details?: unknown): AgentErrorEnvelope =>
  enrichError(
    createAgentError(
      "BRIDGE_UNAVAILABLE",
      "CoreStudio is not running or Agent Bridge is not enabled.",
      details,
    ),
  );

export class KernelClient {
  private cachedSessionFile: {
    sessionPath: string;
    statSig: string;
    connection: KernelBridgeConnection;
  } | null = null;
  private deliverySessionCache = new Map<
    string,
    { roomId: string; localFileTransfer: boolean }
  >();
  private localFileTransferSupported: boolean | null = null;

  constructor(private readonly options: KernelClientOptions = {}) {}

  private invalidateCaches() {
    this.cachedSessionFile = null;
    this.deliverySessionCache.clear();
    this.localFileTransferSupported = null;
  }

  private async resolveConnection(): Promise<KernelBridgeConnection | null> {
    if (this.options.connection) {
      return {
        ...this.options.connection,
        baseUrl: normalizeBaseUrl(this.options.connection.baseUrl),
      };
    }
    const env = this.options.env ?? process.env;
    const envBaseUrl = env.CORESTUDIO_AGENT_BRIDGE_URL;
    const envProjectToken = env.CORESTUDIO_AGENT_PROJECT_TOKEN;
    const envParticipantIssuerToken =
      env.CORESTUDIO_AGENT_PARTICIPANT_ISSUER_TOKEN;
    if (
      envBaseUrl &&
      (envProjectToken !== undefined || envParticipantIssuerToken)
    ) {
      return {
        baseUrl: normalizeBaseUrl(envBaseUrl),
        projectToken: envProjectToken ?? "",
        ...(envParticipantIssuerToken
          ? { participantIssuerToken: envParticipantIssuerToken }
          : {}),
      };
    }
    const sessionPath = getAgentSessionPath({
      env,
      platform: this.options.platform,
      homeDir: this.options.homeDir,
    });
    const useCustomReader = Boolean(this.options.readFile);
    const readText =
      this.options.readFile ??
      ((filePath: string, encoding: "utf8") =>
        fsReadFile(filePath, { encoding }));
    try {
      let statSig = "";
      if (!useCustomReader) {
        const info = await fsStat(sessionPath, { bigint: true });
        statSig = `${info.dev}:${info.ino}:${info.size}:${info.mtimeNs}:${info.ctimeNs}`;
        if (
          this.cachedSessionFile &&
          this.cachedSessionFile.sessionPath === sessionPath &&
          this.cachedSessionFile.statSig === statSig
        ) {
          return this.cachedSessionFile.connection;
        }
      }
      const contents = await readText(sessionPath, "utf8");
      const descriptor = JSON.parse(contents) as {
        bridge?: { baseUrl?: unknown };
        projectToken?: unknown;
        participantIssuerToken?: unknown;
      };
      if (
        typeof descriptor.bridge?.baseUrl !== "string" ||
        typeof descriptor.projectToken !== "string"
      ) {
        return null;
      }
      const connection: KernelBridgeConnection = {
        baseUrl: normalizeBaseUrl(descriptor.bridge.baseUrl),
        projectToken: descriptor.projectToken,
        ...(typeof descriptor.participantIssuerToken === "string"
          ? { participantIssuerToken: descriptor.participantIssuerToken }
          : {}),
      };
      const prev = this.cachedSessionFile?.connection;
      if (
        prev &&
        (prev.baseUrl !== connection.baseUrl ||
          prev.projectToken !== connection.projectToken ||
          prev.participantIssuerToken !== connection.participantIssuerToken)
      ) {
        this.deliverySessionCache.clear();
        this.localFileTransferSupported = null;
      }
      if (!useCustomReader && statSig) {
        this.cachedSessionFile = { sessionPath, statSig, connection };
      }
      return connection;
    } catch {
      this.invalidateCaches();
      return null;
    }
  }

  private resolveFetch(): KernelFetch | null {
    const globalFetch = (
      globalThis as typeof globalThis & { fetch?: KernelFetch }
    ).fetch;
    return this.options.fetch ?? globalFetch?.bind(globalThis) ?? null;
  }

  public async request<T = Record<string, unknown>>(
    method: "GET" | "POST",
    route: string,
    options: {
      body?: Record<string, unknown>;
      sessionRef?: string;
      requiresParticipantIssuer?: boolean;
    } = {},
  ): Promise<AgentEnvelope<T>> {
    const bridge = await this.resolveConnection();
    const fetchImpl = this.resolveFetch();
    if (!bridge || !fetchImpl) return bridgeUnavailable();

    const headers: Record<string, string> = {
      Accept: "application/json",
      ...(bridge.projectToken
        ? { Authorization: `Bearer ${bridge.projectToken}` }
        : {}),
    };
    const init: KernelFetchInit = { method, headers };
    if (options.body) {
      headers["Content-Type"] = "application/json";
      init.body = JSON.stringify(options.body);
    }
    if (options.sessionRef) {
      headers["X-CoreStudio-Agent-Session"] = options.sessionRef;
    }
    if (options.requiresParticipantIssuer && bridge.participantIssuerToken) {
      headers["X-CoreStudio-Participant-Issuer"] =
        bridge.participantIssuerToken;
    }

    let response: KernelFetchResponse;
    try {
      response = await fetchImpl(`${bridge.baseUrl}${route}`, init);
    } catch (error) {
      this.invalidateCaches();
      return bridgeUnavailable({
        baseUrl: bridge.baseUrl,
        sessionDiscovered: true,
        cause: error instanceof Error ? error.message : String(error),
      });
    }
    let json: unknown;
    try {
      json = await response.json();
    } catch {
      return enrichError(
        createAgentError(
          "COMMAND_FAILED",
          "SyncKernel returned a non-JSON response.",
        ),
      );
    }
    if (!isAgentEnvelope(json)) {
      return enrichError(
        createAgentError(
          "COMMAND_FAILED",
          "SyncKernel returned an invalid response envelope.",
        ),
      );
    }
    return enrichError(json as AgentEnvelope<T>);
  }

  public connect(label?: string) {
    return this.request<{ sessionRef: string }>(
      "POST",
      AGENT_HTTP_ROUTES.agentSession,
      {
        body: { displayLabel: label?.trim() || "Agent" },
        requiresParticipantIssuer: true,
      },
    );
  }

  public listProjects(sessionRef?: string) {
    return this.request<{
      projects: Array<{
        projectId: string | null;
        name: string;
        projectPath: string;
        stableBoardId?: string;
        open: boolean;
        active: boolean;
        lastOpenedAt?: string;
      }>;
    }>("GET", AGENT_HTTP_ROUTES.agentProjects, {
      sessionRef,
      requiresParticipantIssuer: true,
    });
  }

  public async bindProject(input: {
    project?: string;
    projectPath?: string;
    projectId?: string;
    stableBoardId?: string;
    sessionRef: string;
  }) {
    const res = await this.request<{
      bound: true;
      project: {
        projectId: string;
        name: string;
        projectPath: string;
        stableBoardId: string;
      };
      roomId: string;
      autoDelivery: { active: boolean };
    }>("POST", AGENT_HTTP_ROUTES.agentProjectBind, {
      body: {
        ...(input.project ? { project: input.project } : {}),
        ...(input.projectPath ? { projectPath: input.projectPath } : {}),
        ...(input.projectId ? { projectId: input.projectId } : {}),
        ...(input.stableBoardId ? { stableBoardId: input.stableBoardId } : {}),
      },
      sessionRef: input.sessionRef,
    });
    if (res.ok && res.data.roomId && res.data.autoDelivery?.active) {
      this.localFileTransferSupported = true;
      this.deliverySessionCache.set(input.sessionRef, {
        roomId: res.data.roomId,
        localFileTransfer: true,
      });
    } else {
      this.deliverySessionCache.delete(input.sessionRef);
    }
    return res;
  }

  public readBoardUrl(project?: string, sessionRef?: string) {
    return this.request<Record<string, unknown>>(
      "POST",
      AGENT_HTTP_ROUTES.boardSession,
      {
        body: project ? { projectPath: project } : {},
        sessionRef,
      },
    );
  }

  public async claimBoard(input: {
    stableBoardId: string;
    pageNonce: string;
    sessionRef: string;
  }) {
    this.deliverySessionCache.delete(input.sessionRef);
    return this.request<Record<string, unknown>>(
      "POST",
      AGENT_HTTP_ROUTES.stableBoardSessionClaim,
      {
        body: {
          stableBoardId: input.stableBoardId,
          pageNonce: input.pageNonce,
        },
        sessionRef: input.sessionRef,
      },
    );
  }

  public readStatus(sessionRef?: string) {
    return this.request<{
      ready?: boolean;
      localFileTransfer?: boolean;
      autoDelivery?: { active?: boolean };
      currentProject?: { agentRoomId?: string; projectPath?: string };
      [key: string]: unknown;
    }>("GET", AGENT_HTTP_ROUTES.status, { sessionRef });
  }

  public readView(
    view: "context" | "project" | "selection" | "board" | "capabilities" | "status",
    sessionRef?: string,
  ) {
    const routeByView = {
      context: AGENT_HTTP_ROUTES.context,
      project: AGENT_HTTP_ROUTES.projectCurrent,
      selection: AGENT_HTTP_ROUTES.sceneSelection,
      board: AGENT_HTTP_ROUTES.sceneBoard,
      capabilities: AGENT_HTTP_ROUTES.capabilities,
      status: AGENT_HTTP_ROUTES.status,
    } as const;
    return this.request<Record<string, unknown>>("GET", routeByView[view], {
      sessionRef,
    });
  }

  public readImagePaths(input: {
    sessionRef?: string;
    selection?: boolean;
    visible?: boolean;
    elementIds?: string[];
  }) {
    return this.request<Record<string, unknown>>(
      "POST",
      AGENT_HTTP_ROUTES.sceneImagePaths,
      {
        body: {
          ...(input.selection ? { selectionOnly: true } : {}),
          ...(input.visible ? { visible: true } : {}),
          ...(input.elementIds?.length ? { elementIds: input.elementIds } : {}),
        },
        sessionRef: input.sessionRef,
      },
    );
  }

  public readLinkedDirectories(sessionRef?: string) {
    return this.request<{
      directories: Array<{
        id: string;
        name: string;
        path?: string;
        status: string;
        fileCount: number;
      }>;
    }>("GET", AGENT_HTTP_ROUTES.agentLinkedDirectories, { sessionRef });
  }

  public async readWorkspace(sessionRef?: string) {
    const [status, context, selection, linkedDirs] = await Promise.all([
      this.readStatus(sessionRef),
      this.readView("context", sessionRef),
      this.readView("selection", sessionRef),
      this.readLinkedDirectories(sessionRef),
    ]);
    if (!status.ok) return status;
    const selectionData = selection.ok
      ? (selection.data as {
          fileIds?: unknown[];
          reference?: { source?: { fileIds?: unknown[] } };
        } | null)
      : null;
    const selectedFileIds = Array.isArray(selectionData?.reference?.source?.fileIds)
      ? selectionData.reference.source.fileIds
      : Array.isArray(selectionData?.fileIds)
      ? selectionData.fileIds
      : [];
    const hasSelectedImages = selectedFileIds.length > 0;
    const selectedImages = hasSelectedImages
      ? await this.readImagePaths({ selection: true, sessionRef })
      : null;
    return createAgentOk({
      sessionRef: sessionRef ?? null,
      status: status.data,
      context: context.ok ? context.data : null,
      selection: selection.ok ? selection.data : null,
      linkedDirectories: linkedDirs.ok ? linkedDirs.data.directories : [],
      ...(selectedImages?.ok ? { selectedImages: selectedImages.data } : {}),
    });
  }

  private async readTextFile(filePath: string, maxBytes: number, label: string) {
    const { handle, stat } = await safeOpenRegularFile(filePath);
    try {
      if (Number(stat.size) > maxBytes) {
        throw new Error(`${label} source file exceeds limit.`);
      }
      const chunks: Buffer[] = [];
      let total = 0;
      const chunkSize = Math.min(256 * 1024, maxBytes + 1);
      const scratch = Buffer.allocUnsafe(chunkSize);
      while (true) {
        const { bytesRead } = await handle.read(scratch, 0, chunkSize, null);
        if (bytesRead === 0) break;
        total += bytesRead;
        if (total > maxBytes) {
          throw new Error(`${label} source file exceeds limit.`);
        }
        chunks.push(Buffer.from(scratch.subarray(0, bytesRead)));
      }
      const bytes = chunks.length === 1 ? chunks[0] : Buffer.concat(chunks, total);
      const text = new TextDecoder("utf-8", { fatal: true }).decode(bytes);
      if (!text.trim()) {
        throw new Error(`${label} source file must not be empty.`);
      }
      return text;
    } finally {
      await handle.close().catch(() => {});
    }
  }

  private async deliverSingleWithRoom(
    input: {
      file: string;
      task: string;
      artifactId?: string;
      requestId?: string;
      prompt?: string;
      referenceFileIds?: string[];
      referenceElementIds?: string[];
      sessionRef: string;
    },
    roomId: string,
    localFileTransfer: boolean,
  ): Promise<AgentEnvelope<Record<string, unknown>>> {
    if (!path.isAbsolute(input.file)) {
      return enrichError(
        createAgentError(
          "BAD_REQUEST",
          `投递文件路径必须是绝对路径：${input.file}`,
        ),
      );
    }
    const resolvedFile = path.resolve(input.file);
    const ext = path.extname(resolvedFile).toLowerCase().slice(1);
    const format = ["md", "markdown"].includes(ext)
      ? "markdown"
      : ["html", "htm"].includes(ext)
      ? "html"
      : IMAGE_FILE_EXTENSIONS.some((value) => value === ext)
      ? "image"
      : null;
    if (!format) {
      return enrichError(
        createAgentError(
          "BAD_REQUEST",
          "Only images, Markdown and HTML are supported for delivery.",
        ),
      );
    }
    if (
      format !== "image" &&
      (input.prompt ||
        input.referenceFileIds?.length ||
        input.referenceElementIds?.length)
    ) {
      return enrichError(
        createAgentError(
          "BAD_REQUEST",
          "Only image deliveries accept image metadata.",
        ),
      );
    }

    const body: Record<string, unknown> = {
      format,
      task: input.task,
      sourcePath: resolvedFile,
      roomId,
      artifactId:
        input.artifactId ??
        createHash("sha256").update(resolvedFile).digest("hex"),
      requestId: input.requestId ?? (this.options.randomId ?? randomUUID)(),
      ...(format === "html" ? { name: path.basename(resolvedFile) } : {}),
      ...(format === "image"
        ? {
            sourceType: "generated",
            generationOrigin: "agent-board",
            ...(input.prompt ? { prompt: input.prompt } : {}),
            ...(input.referenceFileIds?.length
              ? { referenceFileIds: input.referenceFileIds }
              : {}),
            ...(input.referenceElementIds?.length
              ? { referenceElementIds: input.referenceElementIds }
              : {}),
          }
        : {}),
    };

    // Fallback for legacy bridges without localFileTransfer
    if (!localFileTransfer) {
      try {
        if (format === "image") {
          const payload = await readLocalImagePayload(resolvedFile, {
            inspectImage: inspectImageDimensions,
          });
          Object.assign(body, payload);
        } else {
          body.text = await this.readTextFile(
            resolvedFile,
            format === "html"
              ? MAX_HTML_ARTIFACT_BYTES
              : MAX_MARKDOWN_ARTIFACT_BYTES,
            format === "html" ? "HTML" : "Markdown",
          );
        }
      } catch (error) {
        return enrichError(
          createAgentError(
            "COMMAND_FAILED",
            error instanceof Error ? error.message : String(error),
          ),
        );
      }
    }

    return this.request<Record<string, unknown>>(
      "POST",
      AGENT_HTTP_ROUTES.sceneDeliverArtifact,
      { body, sessionRef: input.sessionRef },
    );
  }

  private async resolveDeliverySession(
    sessionRef: string,
    { forceRefresh = false }: { forceRefresh?: boolean } = {},
  ): Promise<
    | { ok: true; roomId: string; localFileTransfer: boolean }
    | AgentErrorEnvelope
  > {
    if (!forceRefresh) {
      const cached = this.deliverySessionCache.get(sessionRef);
      if (cached) {
        return { ok: true, ...cached };
      }
    }
    const status = await this.readStatus(sessionRef);
    if (!status.ok) return status;
    const localFileTransfer = status.data.localFileTransfer === true;
    this.localFileTransferSupported = localFileTransfer;
    const roomId = status.data.currentProject?.agentRoomId;
    if (status.data.autoDelivery?.active !== true || !roomId) {
      this.deliverySessionCache.delete(sessionRef);
      return enrichError(
        createAgentError(
          "AGENT_TARGET_REQUIRED",
          "当前对话尚未绑定项目，请先调用 bind_project()（或 list_projects() 查看可用项目）后再投递。",
        ),
      );
    }
    const entry = { roomId, localFileTransfer };
    this.deliverySessionCache.set(sessionRef, entry);
    return { ok: true, ...entry };
  }

  public async deliverArtifact(input: {
    file: string;
    task: string;
    artifactId?: string;
    requestId?: string;
    prompt?: string;
    referenceFileIds?: string[];
    referenceElementIds?: string[];
    sessionRef?: string;
  }): Promise<AgentEnvelope<Record<string, unknown>>> {
    if (!input.sessionRef) {
      return enrichError(
        createAgentError(
          "AGENT_TARGET_REQUIRED",
          "当前对话尚未绑定项目，请先调用 bind_project()（或 list_projects() 查看可用项目）后再投递。",
        ),
      );
    }
    const hadCached = this.deliverySessionCache.has(input.sessionRef);
    const resolved = await this.resolveDeliverySession(input.sessionRef);
    if (!resolved.ok) return resolved;
    const first = await this.deliverSingleWithRoom(
      { ...input, sessionRef: input.sessionRef },
      resolved.roomId,
      resolved.localFileTransfer,
    );
    const staleCodes = new Set([
      "AGENT_TARGET_REQUIRED",
      "ROOM_CLOSED",
      "SESSION_EPOCH_EXPIRED",
      "PROJECT_MISMATCH",
      "AUTH_REQUIRED",
    ]);
    if (!first.ok && staleCodes.has(first.error.code)) {
      this.deliverySessionCache.delete(input.sessionRef);
      if (
        hadCached &&
        (first.error.code === "AGENT_TARGET_REQUIRED" ||
          first.error.code === "ROOM_CLOSED" ||
          first.error.code === "SESSION_EPOCH_EXPIRED")
      ) {
        // Cached roomId may be stale (e.g. project switched or reopened); refresh once.
        const refreshed = await this.resolveDeliverySession(input.sessionRef, {
          forceRefresh: true,
        });
        if (!refreshed.ok) return refreshed;
        return this.deliverSingleWithRoom(
          { ...input, sessionRef: input.sessionRef },
          refreshed.roomId,
          refreshed.localFileTransfer,
        );
      }
    }
    return first;
  }

  public async deliverArtifacts(input: {
    files: string[];
    task: string;
    prompt?: string;
    referenceFileIds?: string[];
    referenceElementIds?: string[];
    sessionRef?: string;
    onProgress?: (
      completed: number,
      total: number,
      file: string,
    ) => void | Promise<void>;
  }): Promise<AgentEnvelope<Record<string, unknown>>> {
    if (!input.files.length || input.files.length > 32) {
      return enrichError(
        createAgentError("BAD_REQUEST", "批量投递支持 1–32 个文件。"),
      );
    }
    if (!input.sessionRef) {
      return enrichError(
        createAgentError(
          "AGENT_TARGET_REQUIRED",
          "当前对话尚未绑定项目，请先调用 bind_project()（或 list_projects() 查看可用项目）后再投递。",
        ),
      );
    }
    const resolved = await this.resolveDeliverySession(input.sessionRef, {
      forceRefresh: true,
    });
    if (!resolved.ok) return resolved;
    const { roomId, localFileTransfer } = resolved;

    const results: Array<{
      file: string;
      ok: boolean;
      data?: unknown;
      error?: unknown;
    }> = [];
    let delivered = 0;
    let unchanged = 0;
    let failed = 0;
    let frameId: string | undefined;
    const linkedDirectories = new Set<string>();

    for (let index = 0; index < input.files.length; index += 1) {
      const file = input.files[index];
      const res = await this.deliverSingleWithRoom(
        {
          file,
          task: input.task,
          prompt: input.prompt,
          referenceFileIds: input.referenceFileIds,
          referenceElementIds: input.referenceElementIds,
          sessionRef: input.sessionRef,
        },
        roomId,
        localFileTransfer,
      );
      if (res.ok) {
        if (res.data.unchanged === true) unchanged += 1;
        else delivered += 1;
        if (typeof res.data.frameId === "string") frameId = res.data.frameId;
        if (typeof res.data.linkedDirectory === "string") {
          linkedDirectories.add(res.data.linkedDirectory);
        }
        results.push({ file, ok: true, data: res.data });
      } else {
        if (
          res.error.code === "AUTH_REQUIRED" ||
          res.error.code === "ROOM_CLOSED" ||
          res.error.code === "BRIDGE_UNAVAILABLE"
        ) {
          return res;
        }
        failed += 1;
        results.push({ file, ok: false, error: res.error });
      }
      if (input.onProgress) {
        await Promise.resolve(
          input.onProgress(index + 1, input.files.length, file),
        ).catch(() => {});
      }
    }

    const summary = {
      total: input.files.length,
      delivered,
      unchanged,
      failed,
      ...(frameId ? { frameId } : {}),
      linkedDirectories: [...linkedDirectories],
      results,
    };
    return failed === 0
      ? createAgentOk(summary)
      : enrichError(
          createAgentError(
            "COMMAND_FAILED",
            `批量投递部分失败：成功 ${delivered + unchanged}/${input.files.length}，失败 ${failed}。`,
            summary,
          ),
        );
  }

  public async writeHtml(input: {
    file?: string;
    source?: string;
    name?: string;
    requestId?: string;
    elementId?: string;
    expectedVersion?: string;
    dryRun?: boolean;
    sessionRef?: string;
  }): Promise<AgentEnvelope<Record<string, unknown>>> {
    if (!input.file && !input.source) {
      return enrichError(
        createAgentError(
          "BAD_REQUEST",
          "write_html requires either `file` or `source`.",
        ),
      );
    }
    if (Boolean(input.elementId) !== Boolean(input.expectedVersion)) {
      return enrichError(
        createAgentError(
          "BAD_REQUEST",
          "Updates require elementId and expectedVersion together.",
        ),
      );
    }
    const requestId = input.requestId ?? (this.options.randomId ?? randomUUID)();
    const body: Record<string, unknown> = {
      format: "html",
      requestId,
      ...(input.name
        ? { name: input.name }
        : input.file
        ? { name: path.basename(input.file) }
        : {}),
      ...(input.elementId ? { elementId: input.elementId } : {}),
      ...(input.expectedVersion
        ? { expectedVersion: input.expectedVersion }
        : {}),
      ...(input.dryRun ? { dryRun: true } : {}),
    };

    if (input.file) {
      if (!path.isAbsolute(input.file)) {
        return enrichError(
          createAgentError(
            "BAD_REQUEST",
            `HTML 文件路径必须是绝对路径：${input.file}`,
          ),
        );
      }
      const resolvedFile = path.resolve(input.file);
      const status = await this.readStatus(input.sessionRef);
      if (!status.ok) return status;
      if (status.data.localFileTransfer === true) {
        this.localFileTransferSupported = true;
        body.sourcePath = resolvedFile;
      } else {
        this.localFileTransferSupported = false;
        try {
          body.text = await this.readTextFile(
            resolvedFile,
            MAX_HTML_ARTIFACT_BYTES,
            "HTML",
          );
        } catch (error) {
          return enrichError(
            createAgentError(
              "COMMAND_FAILED",
              error instanceof Error ? error.message : String(error),
            ),
          );
        }
      }
    } else {
      body.text = input.source;
    }

    return this.request<Record<string, unknown>>(
      "POST",
      AGENT_HTTP_ROUTES.sceneAddPrompt,
      { body, sessionRef: input.sessionRef },
    );
  }

  public async writeMarkdown(input: {
    file?: string;
    source?: string;
    requestId?: string;
    dryRun?: boolean;
    sessionRef?: string;
  }): Promise<AgentEnvelope<Record<string, unknown>>> {
    if (!input.file && !input.source) {
      return enrichError(
        createAgentError(
          "BAD_REQUEST",
          "write_markdown requires either `file` or `source`.",
        ),
      );
    }
    const body: Record<string, unknown> = {
      format: "markdown",
      requestId: input.requestId ?? (this.options.randomId ?? randomUUID)(),
      ...(input.dryRun ? { dryRun: true } : {}),
    };
    if (input.file) {
      if (!path.isAbsolute(input.file)) {
        return enrichError(
          createAgentError(
            "BAD_REQUEST",
            `Markdown 文件路径必须是绝对路径：${input.file}`,
          ),
        );
      }
      const resolvedFile = path.resolve(input.file);
      const status = await this.readStatus(input.sessionRef);
      if (!status.ok) return status;
      if (status.data.localFileTransfer === true) {
        this.localFileTransferSupported = true;
        body.sourcePath = resolvedFile;
      } else {
        this.localFileTransferSupported = false;
        try {
          body.text = await this.readTextFile(
            resolvedFile,
            MAX_MARKDOWN_ARTIFACT_BYTES,
            "Markdown",
          );
        } catch (error) {
          return enrichError(
            createAgentError(
              "COMMAND_FAILED",
              error instanceof Error ? error.message : String(error),
            ),
          );
        }
      }
    } else {
      body.text = input.source;
    }
    return this.request<Record<string, unknown>>(
      "POST",
      AGENT_HTTP_ROUTES.sceneAddPrompt,
      {
        body,
        sessionRef: input.sessionRef,
      },
    );
  }

  public async writeImage(input: {
    files: string[];
    sourceType: "generated" | "imported";
    generationOrigin?: "agent-board";
    prompt?: string;
    referenceFileIds?: string[];
    referenceElementIds?: string[];
    requestId?: string;
    dryRun?: boolean;
    sessionRef?: string;
  }): Promise<AgentEnvelope<Record<string, unknown>>> {
    if (!input.files.length || input.files.length > 16) {
      return enrichError(
        createAgentError("BAD_REQUEST", "write_image 支持 1–16 张本地图片。"),
      );
    }
    const resolvedPaths: string[] = [];
    for (const file of input.files) {
      if (!path.isAbsolute(file)) {
        return enrichError(
          createAgentError("BAD_REQUEST", `图片路径必须是绝对路径：${file}`),
        );
      }
      resolvedPaths.push(path.resolve(file));
    }
    let useLocalTransfer = this.localFileTransferSupported;
    if (useLocalTransfer === null) {
      const status = await this.readStatus(input.sessionRef);
      if (!status.ok) return status;
      useLocalTransfer = status.data.localFileTransfer === true;
      this.localFileTransferSupported = useLocalTransfer;
    }
    const baseBody: Record<string, unknown> = {
      sourceType: input.sourceType,
      ...(input.sourceType === "generated"
        ? { generationOrigin: input.generationOrigin ?? "agent-board" }
        : {}),
      ...(input.prompt ? { prompt: input.prompt } : {}),
      ...(input.referenceFileIds?.length
        ? { referenceFileIds: input.referenceFileIds }
        : {}),
      ...(input.referenceElementIds?.length
        ? { referenceElementIds: input.referenceElementIds }
        : {}),
      ...(input.dryRun
        ? { dryRun: true }
        : {
            requestId:
              input.requestId ?? (this.options.randomId ?? randomUUID)(),
          }),
    };
    let body: Record<string, unknown>;
    if (useLocalTransfer) {
      // Zero-copy fast path: pass local absolute sourcePath(s) to SyncKernel
      // so images never undergo Base64 inflation over HTTP JSON.
      body =
        resolvedPaths.length === 1
          ? { sourcePath: resolvedPaths[0], ...baseBody }
          : {
              ...baseBody,
              files: resolvedPaths.map((sourcePath) => ({ sourcePath })),
            };
    } else {
      const payloads = [];
      for (const resolvedFile of resolvedPaths) {
        try {
          payloads.push(
            await readLocalImagePayload(resolvedFile, {
              inspectImage: inspectImageDimensions,
            }),
          );
        } catch (error) {
          return enrichError(
            createAgentError(
              "BAD_REQUEST",
              error instanceof Error ? error.message : String(error),
            ),
          );
        }
      }
      body =
        payloads.length === 1
          ? { ...payloads[0], ...baseBody }
          : { ...baseBody, files: payloads };
    }
    return this.request<Record<string, unknown>>(
      "POST",
      AGENT_HTTP_ROUTES.sceneAddImage,
      { body, sessionRef: input.sessionRef },
    );
  }

  public writeDiagram(input: {
    elements?: Record<string, unknown>[];
    mermaid?: string;
    replaceDiagramId?: string;
    requestId?: string;
    anchor?: "auto" | "viewport" | "selection";
    dryRun?: boolean;
    sessionRef?: string;
  }) {
    const isMermaid = typeof input.mermaid === "string" && input.mermaid.trim();
    const format = isMermaid ? "mermaid" : "skeleton";
    const source = isMermaid
      ? input.mermaid
      : JSON.stringify(input.elements ?? []);
    return this.request<Record<string, unknown>>(
      "POST",
      AGENT_HTTP_ROUTES.sceneAddDiagram,
      {
        body: {
          format,
          source,
          requestId: input.requestId ?? (this.options.randomId ?? randomUUID)(),
          ...(input.replaceDiagramId
            ? { replaceDiagramId: input.replaceDiagramId }
            : {}),
          ...(input.anchor ? { anchor: input.anchor } : {}),
          ...(input.dryRun ? { dryRun: true } : {}),
        },
        sessionRef: input.sessionRef,
      },
    );
  }

  public locateCanvas(input: {
    elementId?: string;
    fileId?: string;
    sessionRef?: string;
  }) {
    if (!input.elementId && !input.fileId) {
      return Promise.resolve(
        enrichError(
          createAgentError(
            "BAD_REQUEST",
            "locate_canvas requires either `elementId` or `fileId`.",
          ),
        ),
      );
    }
    return this.request<Record<string, unknown>>(
      "POST",
      AGENT_HTTP_ROUTES.sceneLocate,
      {
        body: {
          ...(input.elementId ? { elementId: input.elementId } : {}),
          ...(input.fileId ? { fileId: input.fileId } : {}),
        },
        sessionRef: input.sessionRef,
      },
    );
  }

  public readPreview(input: {
    diagramId?: string;
    maxDimension?: number;
    sessionRef?: string;
  }) {
    return this.request<{ path?: string; [key: string]: unknown }>(
      "POST",
      AGENT_HTTP_ROUTES.scenePreview,
      {
        body: {
          ...(input.diagramId
            ? { diagramId: input.diagramId }
            : { selectionOnly: true }),
          ...(input.maxDimension ? { maxDimension: input.maxDimension } : {}),
        },
        sessionRef: input.sessionRef,
      },
    );
  }
}
