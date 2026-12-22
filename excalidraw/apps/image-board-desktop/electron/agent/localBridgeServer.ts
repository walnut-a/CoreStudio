import {
  readRoutes,
  WRITE_ROUTES,
  PROJECT_COMMAND_ROUTES,
  type WriteRouteConfig,
  type ProjectCommandRouteConfig,
} from "./localBridgeRoutes";
import {
  isAgentBoardRoutePath,
  serveAgentBoardAsset,
  proxyAgentBoardDevAsset,
} from "./agentBoardAssets";
import { matchesBridgeToken } from "./bridgeToken";
import http from "node:http";
import fs, { constants as fsConstants } from "node:fs/promises";
import { randomUUID } from "node:crypto";
import { pipeline } from "node:stream/promises";

import {
  AGENT_BRIDGE_PROTOCOL_VERSION,
  AGENT_HTTP_ROUTES,
  AGENT_PERMISSIONS,
  createAgentError,
  createAgentOk,
  isAgentDesktopBridgeMethod,
  isAgentErrorCode,
} from "../../src/shared/agentBridgeTypes";

import type {
  AgentBoardEditCommandName,
  ProjectRoomStorageStatus,
} from "../../src/shared/projectRoomProtocol";
import type {
  AGENT_OPEN_PROJECT_CAPABILITY,
  AgentBoardCommandContext,
  AgentBrowserRuntimeState,
  AgentDesktopBridgeMethod,
  AgentErrorCode,
  AgentImageGenerationCapability,
  AgentImageGenerationInput,

  LocalAgentSession,
  AgentRendererCommandName,
  RoomCollectedLinkedFile,
  StableBoardIntegrationStatus,
} from "../../src/shared/agentBridgeTypes";
import { isPresentationAsset } from "../../src/shared/htmlPresentation";
import {
  isSourceId,
  type LinkedDirectorySnapshot,
} from "../../src/shared/linkedDirectories";
import {
  presentationPolicy,
  resolvePresentationAsset,
} from "../project/htmlPresentations";
import type {
  PersistedImageAssetInput,
  ProjectAssetPayload,
  RecentProjectEntry,
} from "../../src/shared/desktopBridgeTypes";
import type {
  ImageAssetRequestRendition,
  ImageRecordMap,
} from "../../src/shared/projectTypes";
import {
  PROJECT_ROOM_CAPABILITY_VERSION,
  PROJECT_ROOM_PROTOCOL_VERSION,
} from "../../src/shared/projectRoomProtocol";
import type { TaskGrantStore } from "./taskGrants";
import {
  parseAgentWriteRequest,
  parseArtifactWriteRequest,
} from "./agentWriteRequest";
import {
  hydrateLocalArtifactBody,
  hydrateLocalImageBatchBody,
} from "../kernel/localArtifactLoader";
import type {
  AgentAvailableProject,
  ProjectBindingQuery,
} from "../kernel/projectDiscovery";
import {
  createMcpHttpEndpoint,
  type McpHttpEndpointHandle,
} from "../kernel/mcpHttpEndpoint";
import type { AgentWriteRequest } from "../room/projectRoomAgentWriter";
import {
  attachProjectRoomWebSocketServer,
  type AuthenticateProjectRoomWebSocketInput,
  type AuthenticatedProjectRoomWebSocket,
  type ProjectRoomWebSocketServerHandle,
} from "../room/projectRoomWebSocketServer";

export interface LocalBridgeCurrentProject {
  projectPath: string;
  name: string;
  agentAccess: {
    token: string;
    enabled: boolean;
  };
  agentRoomId?: string;
  agentActorId?: string;
}

export interface LocalBridgeServerOptions {
  preferredPort?: number;
  allowDynamicPortFallback?: boolean;
  maxRequestBodyBytes?: number;
  agentBoardAssetsDir?: string;
  agentBoardDevServerUrl?: string;
  onRequestError?: (error: LocalBridgeRequestError) => void | Promise<void>;
  isAgentAccessEnabled: () => boolean;
  getCurrentProject: () => LocalBridgeCurrentProject | null;
  getProjectByToken?: (
    token: string,
  ) => Promise<LocalBridgeCurrentProject | null>;
  getBoardUrl?: () => string | null;
  getStableBoardUrl?: (
    project: LocalBridgeCurrentProject,
  ) => Promise<string | null>;
  openProjectCapability?: typeof AGENT_OPEN_PROJECT_CAPABILITY;
  getProjectRoomStatus?: (projectPath: string) => Promise<{
    sceneWriteMode: "room";
    roomId: string;
    sessionEpoch: number;
    roomSequence: number;
    persistedSequence: number;
    lifecycle: string;
    storage?: ProjectRoomStorageStatus;
  } | null>;
  readProjectRoomScene?: (input: {
    project: LocalBridgeCurrentProject;
    command: "scene.board" | "scene.snapshot";
  }) => Promise<unknown>;
  readAgentProjectCommand?: (input: {
    command: AgentRendererCommandName;
    project: LocalBridgeCurrentProject;
    payload?: Record<string, unknown>;
    participant?: {
      threadId: string;
      actorId?: string;

      displayLabel: string;
    } | null;
  }) => Promise<unknown>;
  renderer: {
    request: (
      command: AgentRendererCommandName,
      payload?: unknown,
    ) => Promise<unknown>;
  };
  grants: TaskGrantStore;
  participantIssuerToken?: string;
  issueAgentSession?: (input: {

    displayLabel: string;
    externalConversationId?: string;
  }) => LocalAgentSession | Promise<LocalAgentSession>;
  resolveAgentSession?: (sessionRef: string) => LocalAgentSession;
  isAgentBoardLive?: (actorId: string, roomId: string) => boolean;
  onArtifactDelivered?: (input: {
    project: LocalBridgeCurrentProject;
    sourcePath: string;
  }) => Promise<{ linked?: boolean; directory?: string } | void>;
  listAvailableProjects?: () => Promise<AgentAvailableProject[]>;
  bindAgentProject?: (
    input: ProjectBindingQuery & {
      actorId: string;
      sessionRef: string;
      displayLabel: string;
    },
  ) => Promise<{
    bound: true;
    project: {
      projectId: string;
      name: string;
      projectPath: string;
      stableBoardId: string;
    };
    roomId: string;
    autoDelivery: { active: boolean };
  }>;
  getProjectLinkedDirectories?: (projectPath: string) => Promise<
    Array<{
      id: string;
      name: string;
      path?: string;
      status: string;
      fileCount: number;
    }>
  >;
  enableMcpEndpoint?: boolean;
  resolveAgentProject?: (
    identity:
      | LocalAgentSession
      | {
          threadId: string;
          actorId?: string;

          displayLabel: string;
        },
  ) => Promise<LocalBridgeCurrentProject | null>;
  issueProjectRoomTicket?: (input: {
    project: LocalBridgeCurrentProject;
    threadId: string;
    actorId?: string;

    displayLabel: string;
  }) => Promise<{ launchTicket: string }>;
  claimStableBoardSession?: (input: {
    stableBoardId: string;
    pageNonce: string;
    threadId: string;
    actorId?: string;

    displayLabel: string;
  }) => Promise<void>;
  exchangeStableBoardSession?: (input: {
    stableBoardId: string;
    pageNonce: string;
    actorResumeToken?: string;
  }) => Promise<{
    launchTicket: string;
    actorResumeToken: string;
  }>;
  inspectStableBoardIntegration?: (input: {
    stableBoardId: string;
    pageNonce: string;
  }) => Promise<StableBoardIntegrationStatus>;
  issueBoardProjectSelection?: (input: {
    threadId: string;
    actorId?: string;

    displayLabel: string;
  }) => Promise<{ selectionToken: string }>;
  issueBoardProjectSelectionFromStableBoard?: (input: {
    stableBoardId: string;
    pageNonce: string;
    actorResumeToken: string;
  }) => Promise<{ selectionToken: string }>;
  listBoardProjectCandidates?: (
    selectionToken: string,
  ) => Promise<RecentProjectEntry[]>;
  openBoardProjectCandidate?: (input: {
    selectionToken: string;
    projectPath: string;
  }) => Promise<{
    boardUrl: string;
    returnSelectionToken: string;
    project: { projectPath: string; name: string };
  }>;
  authenticateProjectRoomWebSocket?: (
    input: AuthenticateProjectRoomWebSocketInput,
  ) => Promise<AuthenticatedProjectRoomWebSocket>;
  readProjectRoomAssets?: (input: {
    resumeToken: string;
    fileIds: string[];
    rendition: ImageAssetRequestRendition;
  }) => Promise<ProjectAssetPayload[]>;
  persistProjectRoomAssets?: (input: {
    resumeToken: string;
    files: PersistedImageAssetInput[];
  }) => Promise<ImageRecordMap>;
  resolveProjectRoomPresentation?: (input: {
    resumeToken: string;
    asset: string;
  }) => Promise<{ projectPath: string; asset: string; actorId?: string }>;
  readProjectRoomLinkedDirectories?: (
    resumeToken: string,
  ) => Promise<LinkedDirectorySnapshot>;
  collectProjectRoomLinkedFile?: (input: {
    resumeToken: string;
    sourceId: string;
  }) => Promise<RoomCollectedLinkedFile>;
  withAgentWriterCommand?: (
    input: {
      project: LocalBridgeCurrentProject;
      threadId: string;
      actorId?: string;

      displayLabel: string;
      dryRun?: boolean;
      request?: AgentWriteRequest;
    },
    run: (context: {
      sessionId: string;
      identity: import("../../src/shared/projectRoomProtocol").ProjectRoomIdentity;
      roomSequence: number;
      scene: import("../../src/shared/projectRoomProtocol").ProjectRoomScene;
    }) => Promise<unknown>,
  ) => Promise<unknown>;
  prepareAgentWriterCommand?: (input: {
    command: AgentRendererCommandName;
    project: LocalBridgeCurrentProject;
    payload: Record<string, unknown>;
    context: {
      sessionId: string;
      identity: import("../../src/shared/projectRoomProtocol").ProjectRoomIdentity;
      roomSequence: number;
      scene: import("../../src/shared/projectRoomProtocol").ProjectRoomScene;
    };
  }) => Promise<unknown>;
  getProjectRoomParticipantState?: (input: {
    project: LocalBridgeCurrentProject;
    threadId: string;
    actorId?: string;

  }) => Promise<AgentBrowserRuntimeState | null>;
  getAgentImageGenerationCapability?: (

  ) => Promise<AgentImageGenerationCapability>;
  generateAgentImages?: (
    input: AgentImageGenerationInput & {
      project: LocalBridgeCurrentProject;
      threadId: string;
      actorId?: string;

      displayLabel: string;
    },
  ) => Promise<unknown>;
}

type ResponsePhase =
  | "handler"
  | "serialize"
  | "write"
  | "error-response"
  | "request-stream"
  | "response-stream"
  | "asset-proxy";

interface BridgeErrorSummary {
  name: string;
  code?: string;
  reason?: "circular-json" | "bigint-json";
  stack: string[];
}

export interface LocalBridgeRequestError {
  requestId: string;
  method: string;
  route: string;
  elapsedMs: number;
  phase: ResponsePhase;
  error: BridgeErrorSummary;
  originalError?: BridgeErrorSummary;
  response: {
    headersSent: boolean;
    writableEnded: boolean;
    destroyed: boolean;
    statusCode: number;
  };
}

interface ResponseContext {
  requestId: string;
  method: string;
  route: string;
  startedAt: number;
  phase: ResponsePhase;
  originalError?: BridgeErrorSummary;
  lastError?: unknown;
  onRequestError?: LocalBridgeServerOptions["onRequestError"];
}

const responseContexts = new WeakMap<http.ServerResponse, ResponseContext>();

export interface LocalBridgeServerHandle {
  disconnectAgent(roomId: string, actorId: string): void;
  revokePresentationTickets(projectPath: string): void;
  host: "127.0.0.1";
  port: number;
  baseUrl: string;
  mcpUrl: string;
  close: () => Promise<void>;
}

type JsonBody = Record<string, unknown>;

const RENDERER_STATUS_BY_CODE: Partial<Record<AgentErrorCode, number>> = {
  ACTOR_CLAIM_REQUIRED: 409,
  AGENT_TARGET_REQUIRED: 409,
  AUTH_REQUIRED: 401,
  BAD_REQUEST: 400,
  CAPABILITY_UNAVAILABLE: 409,
  FORBIDDEN: 403,
  IMAGE_GENERATION_DISABLED: 403,
  IMAGE_GENERATION_FAILED: 502,
  IMAGE_MODEL_CAPABILITY_UNSUPPORTED: 409,
  IMAGE_PROVIDER_NOT_CONFIGURED: 409,
  NOT_FOUND: 404,
  PROJECT_MISMATCH: 409,
  PROJECT_OPEN_IN_ANOTHER_APP: 409,
  PROJECT_REQUIRED: 409,
  ROOM_CLOSED: 409,
  ROOM_CLOSING: 409,
  ROOM_MISMATCH: 409,
  SESSION_EPOCH_EXPIRED: 409,
  SESSION_NOT_FOUND: 409,
  TOKEN_EXPIRED: 401,
  PERSISTENCE_FAILED: 500,
  PROJECT_STORAGE_DIVERGED: 409,
  PARTICIPANTS_CHANGED: 409,
  WRITEBACK_CONFLICT: 409,
  UNSUPPORTED_COMMAND: 404,
};

const DEFAULT_MAX_REQUEST_BODY_BYTES = 128 * 1024 * 1024;
const CORS_ALLOW_HEADERS =
  "Authorization, Content-Type, Accept, X-CoreStudio-Agent-Session";
const CORS_ALLOW_METHODS = "GET, POST, OPTIONS";
const stripServerOnlyArtifactFields = (
  body: JsonBody,
): JsonBody => {
  const {
    localArtifact: _localArtifact,
    localSourcePath: _localSourcePath,
    localContentHash: _localContentHash,
    contentHash: _contentHash,
    ...rest
  } = body;
  if (Array.isArray(rest.files)) {
    rest.files = rest.files.map((item) => {
      if (!item || typeof item !== "object" || Array.isArray(item)) {
        return item;
      }
      const {
        localArtifact: _itemLocalArtifact,
        localSourcePath: _itemLocalSourcePath,
        localContentHash: _itemLocalContentHash,
        contentHash: _itemContentHash,
        ...itemRest
      } = item as Record<string, unknown>;
      return itemRest;
    });
  }
  return rest;
};

const isAllowedLoopbackHost = (
  request: http.IncomingMessage,
): boolean => {
  const hostHeader = request.headers.host;
  if (typeof hostHeader !== "string" || !hostHeader.trim()) {
    return false;
  }
  const normalized = hostHeader.trim().toLowerCase();
  const localPort = request.socket?.localPort;
  if (!localPort) {
    return (
      normalized === "127.0.0.1" ||
      normalized.startsWith("127.0.0.1:") ||
      normalized === "localhost" ||
      normalized.startsWith("localhost:") ||
      normalized === "[::1]" ||
      normalized.startsWith("[::1]:")
    );
  }
  return (
    normalized === `127.0.0.1:${localPort}` ||
    normalized === `localhost:${localPort}` ||
    normalized === `[::1]:${localPort}`
  );
};

const isAuthorizedBridgeIssuerRequest = (
  request: http.IncomingMessage,
  options: LocalBridgeServerOptions,
): boolean => {
  if (!options.participantIssuerToken) {
    return true;
  }
  const bearer = getBearerToken(request);
  if (bearer && matchesBridgeToken(bearer, options.participantIssuerToken)) {
    return true;
  }
  const issuerHeader = getSingleHeader(request, PARTICIPANT_ISSUER_HEADER);
  if (
    issuerHeader &&
    matchesBridgeToken(issuerHeader, options.participantIssuerToken)
  ) {
    return true;
  }
  return false;
};

const MAX_ROOM_ASSET_REQUEST_IDS = 64;
const PARTICIPANT_ISSUER_HEADER = "x-corestudio-participant-issuer";
const PARTICIPANT_THREAD_HEADER = "x-corestudio-participant-thread";
const PARTICIPANT_LABEL_HEADER = "x-corestudio-participant-label";
const AGENT_SESSION_HEADER = "x-corestudio-agent-session";
const parseStringArray = (value: unknown, fieldName: string): string[] => {
  if (value === undefined) {
    return [];
  }
  if (
    !Array.isArray(value) ||
    value.some((item) => typeof item !== "string" || !item.trim())
  ) {
    throw Object.assign(
      new Error(`${fieldName} must be an array of non-empty strings.`),
      { code: "BAD_REQUEST" },
    );
  }
  return Array.from(new Set(value.map((item) => item.trim())));
};

const parseAgentImageGenerationInput = (
  body: JsonBody,
  capability: AgentImageGenerationCapability,
): AgentImageGenerationInput => {
  for (const forbiddenField of ["provider", "model", "apiKey", "baseUrl"]) {
    if (body[forbiddenField] !== undefined) {
      throw Object.assign(
        new Error(`${forbiddenField} cannot be overridden by an Agent.`),
        { code: "BAD_REQUEST" },
      );
    }
  }
  const prompt = typeof body.prompt === "string" ? body.prompt.trim() : "";
  if (!prompt) {
    throw Object.assign(new Error("prompt must be a non-empty string."), {
      code: "BAD_REQUEST",
    });
  }
  const count = body.count === undefined ? 1 : body.count;
  if (typeof count !== "number" || !Number.isInteger(count) || count <= 0) {
    throw Object.assign(new Error("count must be a positive integer."), {
      code: "BAD_REQUEST",
    });
  }
  if (
    capability.capabilities &&
    count > capability.capabilities.maxImageCount
  ) {
    throw Object.assign(
      new Error(
        `The current model supports at most ${capability.capabilities.maxImageCount} images per request.`,
      ),
      { code: "IMAGE_MODEL_CAPABILITY_UNSUPPORTED" },
    );
  }
  const referenceFileIds = parseStringArray(
    body.referenceFileIds,
    "referenceFileIds",
  );
  const referenceElementIds = parseStringArray(
    body.referenceElementIds,
    "referenceElementIds",
  );
  if (
    referenceFileIds.length > 0 &&
    capability.capabilities?.supportsReferenceImages === false
  ) {
    throw Object.assign(
      new Error("The current model does not support image references."),
      { code: "IMAGE_MODEL_CAPABILITY_UNSUPPORTED" },
    );
  }
  return {
    prompt,
    count,
    referenceFileIds,
    referenceElementIds,
  };
};
const PUBLIC_DESKTOP_BRIDGE_METHODS = new Set<AgentDesktopBridgeMethod>([
  "loadAppInfo",
]);

class RequestBodyTooLargeError extends Error {
  constructor(public readonly maxBytes: number) {
    super("Request body is too large");
  }
}

const getRequestOrigin = (request: http.IncomingMessage) => {
  const origin = request.headers.origin;
  return Array.isArray(origin) ? origin[0] : origin ?? null;
};

const getAllowedCorsOrigin = (
  requestOrigin: string | null,
  boardUrl: string | null,
) => {
  if (!requestOrigin || !boardUrl) {
    return null;
  }

  try {
    const allowedOrigin = new URL(boardUrl).origin;
    return requestOrigin === allowedOrigin ? requestOrigin : null;
  } catch {
    return null;
  }
};

const applyCorsHeaders = (
  response: http.ServerResponse,
  allowedOrigin: string | null,
) => {
  if (!allowedOrigin || !canWriteResponse(response)) {
    return;
  }

  response.setHeader("Access-Control-Allow-Origin", allowedOrigin);
  response.setHeader("Access-Control-Allow-Headers", CORS_ALLOW_HEADERS);
  response.setHeader("Access-Control-Allow-Methods", CORS_ALLOW_METHODS);
  response.setHeader("Vary", "Origin");
};

const canWriteResponse = (response: http.ServerResponse) => {
  if (
    response.writableEnded ||
    response.destroyed ||
    response.req.aborted ||
    response.socket?.destroyed
  ) {
    return false;
  }
  if (response.headersSent) {
    // This server sends complete responses, never a second body after a partial one.
    response.destroy();
    return false;
  }
  return true;
};

const sendResponse = (
  response: http.ServerResponse,
  statusCode: number,
  headers: http.OutgoingHttpHeaders,
  body?: string | Buffer,
) => {
  if (!canWriteResponse(response)) {
    return;
  }
  const context = responseContexts.get(response)!;
  context.phase = "write";
  response.writeHead(statusCode, headers);
  response.end(body);
  context.phase = "handler";
};

const sendJson = (
  response: http.ServerResponse,
  statusCode: number,
  body: unknown,
) => {
  if (!canWriteResponse(response)) {
    return;
  }
  responseContexts.get(response)!.phase = "serialize";
  // Serialization (including user-defined toJSON) must finish before headers commit.
  const json = JSON.stringify(body);
  sendResponse(
    response,
    statusCode,
    {
      "Content-Type": "application/json; charset=utf-8",
    },
    json,
  );
};

const sendCorsPreflight = (response: http.ServerResponse) => {
  sendResponse(response, 204, {
    "Access-Control-Max-Age": "600",
  });
};

const sendError = (
  response: http.ServerResponse,
  statusCode: number,
  code: AgentErrorCode,
  message: string,
  details?: unknown,
) => {
  sendJson(response, statusCode, createAgentError(code, message, details));
};

const isObjectBody = (body: unknown): body is JsonBody =>
  typeof body === "object" && body !== null && !Array.isArray(body);

const getErrorCode = (error: unknown) =>
  error &&
  typeof error === "object" &&
  "code" in error &&
  isAgentErrorCode(error.code)
    ? error.code
    : null;

const getErrorMessage = (error: unknown) =>
  error instanceof Error ? error.message : String(error);

const getErrorDetails = (error: unknown) =>
  error && typeof error === "object" && "details" in error
    ? error.details
    : undefined;

// Error messages/details may contain prompts, credentials or JSON input excerpts.
// Keep the original type, known code and stack locations, never arbitrary error text.
const summarizeBridgeError = (error: unknown): BridgeErrorSummary => {
  try {
    const candidate = error as Error & { code?: unknown };
    const name = [
      "Error",
      "TypeError",
      "RangeError",
      "SyntaxError",
      "AbortError",
      "URIError",
    ].includes(candidate?.name)
      ? candidate.name
      : "Error";
    const code =
      getErrorCode(error) ??
      (typeof candidate?.code === "string" &&
      [
        "ECONNRESET",
        "EPIPE",
        "ETIMEDOUT",
        "ENOENT",
        "EACCES",
        "ERR_HTTP_HEADERS_SENT",
        "ERR_STREAM_WRITE_AFTER_END",
        "ERR_STREAM_DESTROYED",
      ].includes(candidate.code)
        ? candidate.code
        : undefined);
    const message =
      typeof candidate?.message === "string" ? candidate.message : "";
    const stack = typeof candidate?.stack === "string" ? candidate.stack : "";
    // Remove the whole message first: it may itself contain newlines and fake frames.
    const stackHeader = [candidate?.name, `${candidate?.name} [${code}]`]
      .map((label) => (message ? `${label}: ${message}` : label))
      .find((header) => header && stack.startsWith(`${header}\n`));
    const reason =
      name === "TypeError"
        ? message.startsWith("Converting circular structure to JSON")
          ? "circular-json"
          : message === "Do not know how to serialize a BigInt"
          ? "bigint-json"
          : undefined
        : undefined;
    return {
      name,
      ...(code ? { code } : {}),
      ...(reason ? { reason } : {}),
      stack: stackHeader
        ? stack
            .slice(stackHeader.length)
            .split("\n")
            .filter((line) => /^\s+at .+:\d+:\d+\)?$/.test(line))
            .slice(0, 12)
        : [],
    };
  } catch {
    return { name: "Error", stack: [] };
  }
};

const reportRequestError = (
  response: http.ServerResponse,
  error: unknown,
  phase = responseContexts.get(response)!.phase,
) => {
  const context = responseContexts.get(response)!;
  if (context.originalError && context.lastError === error) {
    return;
  }
  const summary = summarizeBridgeError(error);
  const entry: LocalBridgeRequestError = {
    requestId: context.requestId,
    method: context.method,
    route: context.route,
    elapsedMs: Date.now() - context.startedAt,
    phase,
    error: summary,
    ...(context.originalError ? { originalError: context.originalError } : {}),
    response: {
      headersSent: response.headersSent,
      writableEnded: response.writableEnded,
      destroyed: response.destroyed,
      statusCode: response.statusCode,
    },
  };
  context.originalError ??= summary;
  context.lastError = error;
  const fallback = () => {
    try {
      console.error("[agent:bridge-request-failed]", entry);
    } catch {
      // A closed log stream must not turn a handled HTTP failure into a rejection.
    }
  };
  if (!context.onRequestError) {
    fallback();
    return;
  }
  try {
    void Promise.resolve(context.onRequestError(entry)).catch(fallback);
  } catch {
    fallback();
  }
};

const sendRendererError = (response: http.ServerResponse, error: unknown) => {
  reportRequestError(response, error);
  if (!canWriteResponse(response)) {
    return;
  }
  try {
    if (error instanceof RequestBodyTooLargeError) {
      sendError(response, 413, "BAD_REQUEST", error.message, {
        maxBytes: error.maxBytes,
      });
      return;
    }
    const code = getErrorCode(error);
    if (code) {
      sendError(
        response,
        RENDERER_STATUS_BY_CODE[code] ?? 500,
        code,
        getErrorMessage(error),
        getErrorDetails(error),
      );
    } else {
      sendError(response, 500, "COMMAND_FAILED", "Renderer command failed", {
        message: getErrorMessage(error),
      });
    }
  } catch (responseError) {
    reportRequestError(response, responseError, "error-response");
    try {
      // Fixed payload: it cannot repeat the failed serializer or error getters.
      sendResponse(
        response,
        500,
        {
          "Content-Type": "application/json; charset=utf-8",
        },
        '{"ok":false,"error":{"code":"COMMAND_FAILED","message":"Local Bridge request failed"}}',
      );
    } catch (writeError) {
      reportRequestError(response, writeError, "error-response");
      response.destroy();
    }
  }
};

const initializeResponse = (
  request: http.IncomingMessage,
  response: http.ServerResponse,
  onRequestError: LocalBridgeServerOptions["onRequestError"],
) => {
  let route = "<unknown>";
  try {
    const pathname = new URL(request.url ?? "/", "http://127.0.0.1").pathname;
    route =
      Object.values(AGENT_HTTP_ROUTES).find((value) => value === pathname) ??
      (isAgentBoardRoutePath(pathname) ? "/board/:id" : "<asset-or-unknown>");
  } catch {
    route = "<invalid>";
  }
  responseContexts.set(response, {
    requestId: randomUUID(),
    method: [
      "GET",
      "POST",
      "OPTIONS",
      "HEAD",
      "PUT",
      "PATCH",
      "DELETE",
    ].includes(request.method ?? "")
      ? request.method!
      : "<unknown>",
    route,
    startedAt: Date.now(),
    phase: "handler",
    onRequestError,
  });
  response.on("error", (error) => {
    reportRequestError(response, error, "response-stream");
    response.destroy();
  });
  request.on("error", (error) => {
    if (!request.aborted) {
      reportRequestError(response, error, "request-stream");
    }
    response.destroy();
  });
};

const getBearerToken = (request: http.IncomingMessage) => {
  const authorization = request.headers.authorization;
  if (!authorization?.startsWith("Bearer ")) {
    return null;
  }
  const token = authorization.slice("Bearer ".length).trim();
  return token || null;
};

const getSingleHeader = (request: http.IncomingMessage, name: string) => {
  const value = request.headers[name];
  return Array.isArray(value) ? value[0] : value;
};

const getTrustedParticipantIdentity = (
  request: http.IncomingMessage,
  options: Pick<
    LocalBridgeServerOptions,
    "participantIssuerToken" | "resolveAgentSession"
  >,
) => {
  const sessionRef = getSingleHeader(request, AGENT_SESSION_HEADER)?.trim();
  if (sessionRef) {
    if (!options.resolveAgentSession) {
      throw Object.assign(
        new Error("Local Agent session resolution is unavailable."),
        { code: "AUTH_REQUIRED" },
      );
    }
    const session = options.resolveAgentSession(sessionRef);
    return {
      threadId: session.sessionRef,
      actorId: session.actorId,

      displayLabel: session.displayLabel,
    };
  }
  if (
    !options.participantIssuerToken ||
    !matchesBridgeToken(
      getSingleHeader(request, PARTICIPANT_ISSUER_HEADER),
      options.participantIssuerToken,
    )
  ) {
    return null;
  }
  const threadId = getSingleHeader(request, PARTICIPANT_THREAD_HEADER)?.trim();
  const encodedLabel = getSingleHeader(
    request,
    PARTICIPANT_LABEL_HEADER,
  )?.trim();
  if (!threadId || !encodedLabel) {
    return null;
  }
  try {
    const displayLabel = decodeURIComponent(encodedLabel).trim();
    return displayLabel ? { threadId, displayLabel } : null;
  } catch {
    return null;
  }
};

const resolveProjectByToken = async (
  token: string,
  options: Pick<
    LocalBridgeServerOptions,
    "getCurrentProject" | "getProjectByToken"
  >,
) => {
  const currentProject = options.getCurrentProject();
  if (
    currentProject &&
    matchesBridgeToken(token, currentProject.agentAccess.token)
  ) {
    return currentProject;
  }

  return (await options.getProjectByToken?.(token)) ?? null;
};

const authenticateProjectRequest = async (
  request: http.IncomingMessage,
  response: http.ServerResponse,
  options: Pick<
    LocalBridgeServerOptions,
    | "getCurrentProject"
    | "getProjectByToken"
    | "isAgentAccessEnabled"
    | "resolveAgentProject"
    | "resolveAgentSession"
    | "participantIssuerToken"
  >,
) => {
  if (!options.isAgentAccessEnabled()) {
    sendError(response, 403, "FORBIDDEN", "Agent access is disabled");
    return null;
  }

  const sessionRef = getSingleHeader(request, AGENT_SESSION_HEADER)?.trim();
  if (
    sessionRef &&
    options.resolveAgentSession &&
    options.resolveAgentProject
  ) {
    const session = options.resolveAgentSession(sessionRef);
    const boundProject = await options.resolveAgentProject(session);
    if (boundProject) {
      return boundProject;
    }
    sendError(
      response,
      409,
      "AGENT_TARGET_REQUIRED",
      "The local Agent session has not claimed a target Board.",
    );
    return null;
  }
  if (!sessionRef && options.resolveAgentProject) {
    const participant = getTrustedParticipantIdentity(request, options);
    if (participant) {
      const boundProject = await options.resolveAgentProject(participant);
      if (boundProject) {
        return boundProject;
      }
      sendError(
        response,
        409,
        "AGENT_TARGET_REQUIRED",
        "The local Agent participant has not claimed a target Board.",
      );
      return null;
    }
  }

  const token = getBearerToken(request);
  if (!token) {
    sendError(response, 401, "AUTH_REQUIRED", "Missing or invalid token");
    return null;
  }
  const project = await resolveProjectByToken(token, options);
  if (!project) {
    sendError(response, 401, "AUTH_REQUIRED", "Missing or invalid token");
    return null;
  }

  return project;
};

const resolveOptionalProjectRequest = async (
  request: http.IncomingMessage,
  response: http.ServerResponse,
  options: Pick<
    LocalBridgeServerOptions,
    | "getCurrentProject"
    | "getProjectByToken"
    | "isAgentAccessEnabled"
    | "resolveAgentProject"
    | "resolveAgentSession"
    | "participantIssuerToken"
  >,
) => {
  if (!options.isAgentAccessEnabled()) {
    sendError(response, 403, "FORBIDDEN", "Agent access is disabled");
    return undefined;
  }

  const sessionRef = getSingleHeader(request, AGENT_SESSION_HEADER)?.trim();
  if (
    sessionRef &&
    options.resolveAgentSession &&
    options.resolveAgentProject
  ) {
    const session = options.resolveAgentSession(sessionRef);
    const boundProject = await options.resolveAgentProject(session);
    if (boundProject) {
      return boundProject;
    }
    sendError(
      response,
      409,
      "AGENT_TARGET_REQUIRED",
      "The local Agent session has not claimed a target Board.",
    );
    return undefined;
  }
  if (!sessionRef && options.resolveAgentProject) {
    const participant = getTrustedParticipantIdentity(request, options);
    if (participant) {
      const boundProject = await options.resolveAgentProject(participant);
      if (boundProject) {
        return boundProject;
      }
      sendError(
        response,
        409,
        "AGENT_TARGET_REQUIRED",
        "The local Agent participant has not claimed a target Board.",
      );
      return undefined;
    }
  }

  const token = getBearerToken(request);
  if (!token) {
    return null;
  }
  const project = await resolveProjectByToken(token, options);
  if (!project) {
    sendError(response, 401, "AUTH_REQUIRED", "Missing or invalid token");
    return undefined;
  }

  return project;
};

const buildAgentBoardCommandContext = (
  runtimeState: AgentBrowserRuntimeState & { receivedAt?: string },
): AgentBoardCommandContext => ({
  ...(runtimeState.selection === undefined
    ? {}
    : { selection: runtimeState.selection }),
  ...(runtimeState.scene === undefined ? {} : { scene: runtimeState.scene }),
  browserRuntime: {
    source: runtimeState.source,
    updatedAt: runtimeState.updatedAt,
    receivedAt: runtimeState.receivedAt,
  },
});

const readRequestBody = async (
  request: http.IncomingMessage,
  maxBodyBytes = DEFAULT_MAX_REQUEST_BODY_BYTES,
): Promise<JsonBody> => {
  const contentLengthHeader = request.headers["content-length"];
  const contentLength = Array.isArray(contentLengthHeader)
    ? Number(contentLengthHeader[0])
    : Number(contentLengthHeader);
  if (Number.isFinite(contentLength) && contentLength > maxBodyBytes) {
    throw new RequestBodyTooLargeError(maxBodyBytes);
  }

  const chunks: Buffer[] = [];
  let receivedBytes = 0;
  for await (const chunk of request) {
    const buffer = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
    receivedBytes += buffer.length;
    if (receivedBytes > maxBodyBytes) {
      throw new RequestBodyTooLargeError(maxBodyBytes);
    }
    chunks.push(buffer);
  }

  const rawBody = Buffer.concat(chunks).toString("utf8").trim();
  if (!rawBody) {
    return {};
  }

  try {
    const body: unknown = JSON.parse(rawBody);
    if (!isObjectBody(body)) throw new Error("Expected a JSON object body");
    return body;
  } catch (error) {
    throw Object.assign(new Error("Invalid JSON body"), {
      code: "BAD_REQUEST",
      details: { message: getErrorMessage(error) },
    });
  }
};

const listenLocalBridgeServer = async (
  server: http.Server,
  preferredPort = 0,
  allowDynamicPortFallback = true,
) => {
  const listen = (port: number) =>
    new Promise<void>((resolve, reject) => {
      const handleError = (error: NodeJS.ErrnoException) => {
        server.off("listening", handleListening);
        reject(error);
      };
      const handleListening = () => {
        server.off("error", handleError);
        resolve();
      };
      server.once("error", handleError);
      server.once("listening", handleListening);
      server.listen(port, "127.0.0.1");
    });

  try {
    await listen(preferredPort);
  } catch (error) {
    if (
      preferredPort === 0 ||
      !allowDynamicPortFallback ||
      !(error instanceof Error) ||
      (error as NodeJS.ErrnoException).code !== "EADDRINUSE"
    ) {
      throw error;
    }
    await listen(0);
  }
};

const requireTaskFields = (body: JsonBody) => {
  if (typeof body.taskId !== "string" || typeof body.writeToken !== "string") {
    return null;
  }
  return {
    taskId: body.taskId,
    writeToken: body.writeToken,
  };
};

const createRendererPayload = (
  body: JsonBody,
  projectPath: string,
  dryRun: boolean,
  agentBoardContext?: AgentBoardCommandContext | null,
) => {
  const {
    taskId: _taskId,
    writeToken: _writeToken,
    dryRun: _dryRun,
    projectPath: _projectPath,
    agentBoardContext: _agentBoardContext,
    ...rest
  } = body;
  return {
    ...rest,
    projectPath,
    dryRun,
    ...(agentBoardContext ? { agentBoardContext } : {}),
  };
};

const createDryRunPayload = (body: JsonBody) => {
  const {
    taskId: _taskId,
    writeToken: _writeToken,
    dryRun: _dryRun,
    projectPath: _projectPath,
    agentBoardContext: _agentBoardContext,
    dataBase64,
    files,
    ...rest
  } = body;
  const summarizeImagePayload = (payload: unknown) => {
    if (!isObjectBody(payload)) {
      return payload;
    }
    const { dataBase64: nestedDataBase64, ...nestedRest } = payload;
    return {
      ...nestedRest,
      ...(typeof nestedDataBase64 === "string"
        ? { dataBase64Length: nestedDataBase64.length }
        : {}),
    };
  };

  return {
    ...rest,
    ...(typeof dataBase64 === "string"
      ? { dataBase64Length: dataBase64.length }
      : {}),
    ...(Array.isArray(files)
      ? { files: files.map((file) => summarizeImagePayload(file)) }
      : {}),
  };
};

const createProjectCommandPayload = (body: JsonBody, projectPath: string) => {
  const { projectPath: _projectPath, ...rest } = body;
  return {
    ...rest,
    projectPath,
  };
};

const handleReadCommand = async (
  response: http.ServerResponse,
  renderer: LocalBridgeServerOptions["renderer"],
  command: AgentRendererCommandName,
  projectPath: string,
) => {
  try {
    const result = await renderer.request(command, { projectPath });
    sendJson(response, 200, createAgentOk(result));
  } catch (error) {
    sendRendererError(response, error);
  }
};

const handleDesktopBridgeCommand = async (
  response: http.ServerResponse,
  request: http.IncomingMessage,
  options: LocalBridgeServerOptions,
  renderer: LocalBridgeServerOptions["renderer"],
  body: JsonBody,
) => {
  if (!options.isAgentAccessEnabled()) {
    sendError(response, 403, "FORBIDDEN", "Agent access is disabled");
    return;
  }

  const method = body.method;
  if (!isAgentDesktopBridgeMethod(method)) {
    sendError(
      response,
      400,
      "BAD_REQUEST",
      "Unsupported desktop bridge method",
    );
    return;
  }

  const hasToken = Boolean(getBearerToken(request));
  if (!hasToken && !PUBLIC_DESKTOP_BRIDGE_METHODS.has(method)) {
    sendError(response, 401, "AUTH_REQUIRED", "Missing or invalid token");
    return;
  }

  const authenticatedProject = hasToken
    ? await authenticateProjectRequest(request, response, options)
    : null;
  if (hasToken && !authenticatedProject) {
    return;
  }

  const args = body.args;
  if (args !== undefined && !Array.isArray(args)) {
    sendError(
      response,
      400,
      "BAD_REQUEST",
      "desktop bridge args must be an array",
    );
    return;
  }

  try {
    const result = await renderer.request("desktop.bridge", {
      method,
      args: args ?? [],
      ...(authenticatedProject
        ? { projectPath: authenticatedProject.projectPath }
        : {}),
    });
    sendJson(response, 200, createAgentOk(result));
  } catch (error) {
    sendRendererError(response, error);
  }
};

const isAutoDeliveryActive = (
  options: LocalBridgeServerOptions,
  project: LocalBridgeCurrentProject | null,
) =>
  !!(
    project?.agentActorId &&
    project.agentRoomId &&
    options.isAgentBoardLive?.(project.agentActorId, project.agentRoomId)
  );

const handleWriteCommand = async (
  response: http.ServerResponse,
  request: http.IncomingMessage,
  options: LocalBridgeServerOptions,
  currentProject: LocalBridgeCurrentProject,
  config: WriteRouteConfig,
  body: JsonBody,
  runtimeState?: (AgentBrowserRuntimeState & { receivedAt?: string }) | null,
) => {
  const payload = createRendererPayload(
    body,
    currentProject.projectPath,
    body.dryRun === true,
    runtimeState && config.route !== AGENT_HTTP_ROUTES.sceneDeliverArtifact
      ? buildAgentBoardCommandContext(runtimeState)
      : null,
  );
  const delivering = config.route === AGENT_HTTP_ROUTES.sceneDeliverArtifact;
  if (
    !delivering &&
    body.dryRun === true &&
    config.command !== "scene.addDiagram"
  ) {
    sendJson(
      response,
      200,
      createAgentOk({
        dryRun: true,
        command: config.command,
        projectPath: currentProject.projectPath,
        payload: createDryRunPayload(body),
      }),
    );
    return;
  }

  try {
    if (config.completeGrant) {
      const taskFields = requireTaskFields(body);
      const completedGrant = taskFields
        ? options.grants.completeGrant(taskFields.taskId)
        : null;
      const result = await options.renderer.request(config.command, {
        projectPath: currentProject.projectPath,
        ...(taskFields
          ? {
              taskId: taskFields.taskId,
              completedGrant,
            }
          : {}),
      });
      sendJson(
        response,
        200,
        createAgentOk(
          result ?? {
            completed: true,
            grant: completedGrant,
          },
        ),
      );
      return;
    }

    const trustedParticipant = getTrustedParticipantIdentity(request, options);
    const isRoomWrite =
      config.command === "scene.addImage" ||
      config.command === "scene.addPrompt" ||
      config.command === "scene.addDiagram";
    let result: unknown;
    if (isRoomWrite) {
      if (!trustedParticipant) {
        throw Object.assign(
          new Error(
            "A trusted Agent participant identity is required for project room writes.",
          ),
          { code: "AUTH_REQUIRED" },
        );
      }
      if (!options.withAgentWriterCommand) {
        throw Object.assign(
          new Error("The project room command writer is unavailable."),
          { code: "CAPABILITY_UNAVAILABLE" },
        );
      }
      const assertDeliveryActive = () => {
        if (
          !trustedParticipant.actorId ||
          trustedParticipant.actorId !== currentProject.agentActorId ||
          body.roomId !== currentProject.agentRoomId ||
          !isAutoDeliveryActive(options, currentProject)
        ) {
          throw Object.assign(
            new Error("当前对话没有在线的内嵌画布，自动投递已停止。"),
            { code: "AGENT_TARGET_REQUIRED" },
          );
        }
      };
      const sanitizedBody = stripServerOnlyArtifactFields(body);
      let effectiveBody = sanitizedBody;
      let effectivePayload = createRendererPayload(
        sanitizedBody,
        currentProject.projectPath,
        sanitizedBody.dryRun === true,
        runtimeState ? buildAgentBoardCommandContext(runtimeState) : null,
      );
      if (delivering) {
        // Verify authorization before reading any local sourcePath from disk.
        assertDeliveryActive();
        effectiveBody = await hydrateLocalArtifactBody(sanitizedBody);
        if (effectiveBody !== sanitizedBody) {
          effectivePayload = createRendererPayload(
            effectiveBody,
            currentProject.projectPath,
            false,
            null,
          );
        }
      } else if (
        config.command === "scene.addPrompt" &&
        (sanitizedBody.format === "html" ||
          sanitizedBody.format === "markdown") &&
        typeof sanitizedBody.sourcePath === "string" &&
        sanitizedBody.text === undefined
      ) {
        effectiveBody = await hydrateLocalArtifactBody(sanitizedBody);
        if (effectiveBody !== sanitizedBody) {
          effectivePayload = createRendererPayload(
            effectiveBody,
            currentProject.projectPath,
            sanitizedBody.dryRun === true,
            runtimeState ? buildAgentBoardCommandContext(runtimeState) : null,
          );
        }
      } else if (config.command === "scene.addImage") {
        effectiveBody = await hydrateLocalImageBatchBody(sanitizedBody);
        if (effectiveBody !== sanitizedBody) {
          effectivePayload = createRendererPayload(
            effectiveBody,
            currentProject.projectPath,
            sanitizedBody.dryRun === true,
            runtimeState ? buildAgentBoardCommandContext(runtimeState) : null,
          );
        }
      }
      result = await options.withAgentWriterCommand(
        {
          project: currentProject,
          ...trustedParticipant,
          request: delivering
            ? parseArtifactWriteRequest(
                effectiveBody,
                runtimeState?.scene?.viewport,
                assertDeliveryActive,
              )
            : parseAgentWriteRequest(config.command, effectiveBody),
          ...(effectiveBody.dryRun === true ? { dryRun: true } : {}),
        },
        (context) =>
          options.prepareAgentWriterCommand
            ? options.prepareAgentWriterCommand({
                command: config.command,
                project: currentProject,
                payload: effectivePayload,
                context,
              })
            : options.renderer.request(config.command, {
                ...effectivePayload,
                projectRoomAgentWriter: context,
              }),
      );
      if (
        delivering &&
        typeof effectiveBody.sourcePath === "string" &&
        options.onArtifactDelivered &&
        !(
          result &&
          typeof result === "object" &&
          !Array.isArray(result) &&
          (result as { unchanged?: unknown }).unchanged === true
        )
      ) {
        try {
          const linked = await options.onArtifactDelivered({
            project: currentProject,
            sourcePath: effectiveBody.sourcePath,
          });
          if (
            linked?.directory &&
            result &&
            typeof result === "object" &&
            !Array.isArray(result)
          ) {
            result = {
              ...(result as Record<string, unknown>),
              linkedDirectory: linked.directory,
              directoryLinked: !!linked.linked,
            };
          }
        } catch (linkError) {
          console.warn(
            "[agent-delivery] Failed to auto-link source directory",
            linkError,
          );
        }
      }
    } else {
      result = await options.renderer.request(config.command, payload);
    }
    sendJson(response, 200, createAgentOk(result));
  } catch (error) {
    sendRendererError(response, error);
  }
};

export const createLocalBridgeServer = async (
  options: LocalBridgeServerOptions,
): Promise<LocalBridgeServerHandle> => {
  let projectRoomWebSocket: ProjectRoomWebSocketServerHandle | null = null;
  let bridgeBaseUrl = "";
  const mcpEndpoint: McpHttpEndpointHandle | null =
    options.enableMcpEndpoint === false
      ? null
      : createMcpHttpEndpoint(() => ({
          baseUrl: bridgeBaseUrl,
          // Keep projectToken empty so HTTP MCP sessions always isolate strictly
          // by their own bound sessionRef and never inherit desktop tab focus.
          projectToken: "",
          ...(options.participantIssuerToken
            ? { participantIssuerToken: options.participantIssuerToken }
            : {}),
        }));
  const payloadLimit =
    options.maxRequestBodyBytes ?? DEFAULT_MAX_REQUEST_BODY_BYTES;
  const controlLimit = Math.min(payloadLimit, 1024 * 1024);
  const PRESENTATION_TICKET_TTL_MS = 30 * 60 * 1000;
  const MAX_PRESENTATION_TICKETS = 256;
  const presentationTickets = new Map<
    string,
    { projectPath: string; asset: string; actorId?: string; expiresAt: number }
  >();
  const issuePresentationTicket = (
    projectPath: string,
    asset: string,
    actorId?: string,
  ) => {
    const now = Date.now();
    for (const [key, entry] of presentationTickets) {
      if (entry.expiresAt <= now) {
        presentationTickets.delete(key);
      }
    }
    while (presentationTickets.size >= MAX_PRESENTATION_TICKETS) {
      const oldest = presentationTickets.keys().next().value;
      if (!oldest) break;
      presentationTickets.delete(oldest);
    }
    const ticket = randomUUID();
    presentationTickets.set(ticket, {
      projectPath,
      asset,
      ...(actorId ? { actorId } : {}),
      expiresAt: now + PRESENTATION_TICKET_TTL_MS,
    });
    return ticket;
  };
  const server = http.createServer((request, response) => {
    initializeResponse(request, response, options.onRequestError);
    void (async () => {
      if (!isAllowedLoopbackHost(request)) {
        sendError(response, 403, "FORBIDDEN", "Forbidden host header");
        return;
      }
      const url = new URL(request.url ?? "/", "http://127.0.0.1");
      if (
        request.method === "GET" &&
        url.pathname === AGENT_HTTP_ROUTES.roomPresentationServe
      ) {
        const ticket = url.searchParams.get("ticket")?.trim() ?? "";
        const entry = ticket ? presentationTickets.get(ticket) : undefined;
        if (!entry || entry.expiresAt <= Date.now()) {
          if (ticket) {
            presentationTickets.delete(ticket);
          }
          sendError(
            response,
            403,
            "TOKEN_EXPIRED",
            "Presentation playback ticket is invalid or expired.",
          );
          return;
        }
        try {
          const targetPath = await resolvePresentationAsset(
            entry.projectPath,
            entry.asset,
          );
          const handle = await fs.open(
            targetPath,
            fsConstants.O_RDONLY |
              fsConstants.O_NOFOLLOW |
              fsConstants.O_NONBLOCK,
          );
          let streamOpened = false;
          try {
            const stats = await handle.stat();
            if (!stats.isFile()) {
              throw Object.assign(
                new Error("Presentation asset is not a file."),
                { code: "NOT_FOUND" },
              );
            }
            if (response.destroyed || response.closed) {
              return;
            }
            // HTTP room presentations share the bridge origin with Agent Board;
            // NEVER grant allow-same-origin here so the iframe gets an opaque null origin.
            const opaqueCsp = presentationPolicy({
              local: false,
              network: false,
              wasm: false,
            }).replace(/\ballow-same-origin\b/g, "").replace(/\s+/g, " ").trim();
            response.writeHead(200, {
              "Content-Type": "text/html; charset=utf-8",
              "Content-Length": String(stats.size),
              "Cache-Control": "no-store",
              "Referrer-Policy": "no-referrer",
              "X-Content-Type-Options": "nosniff",
              "Permissions-Policy": "fullscreen=()",
              "Content-Security-Policy": opaqueCsp,
            });
            const stream = handle.createReadStream({ autoClose: true });
            streamOpened = true;
            await pipeline(stream, response).catch((err) => {
              if (!response.destroyed && !response.closed) {
                reportRequestError(response, err, "response-stream");
              }
            });
          } finally {
            if (!streamOpened) {
              await handle.close().catch(() => {});
            }
          }
        } catch (error) {
          sendRendererError(response, error);
        }
        return;
      }
      if (
        request.method === "GET" &&
        ((await serveAgentBoardAsset(
          response,
          url.pathname,
          options.agentBoardAssetsDir,
          sendResponse,
        )) ||
          (await proxyAgentBoardDevAsset(
            request,
            response,
            url,
            options.agentBoardDevServerUrl,
            sendResponse,
            reportRequestError,
          )))
      ) {
        return;
      }

      const requestOrigin = getRequestOrigin(request);
      const allowedCorsOrigin = getAllowedCorsOrigin(
        requestOrigin,
        options.getBoardUrl?.() ?? null,
      );

      if (requestOrigin && !allowedCorsOrigin) {
        sendError(response, 403, "FORBIDDEN", "Origin is not allowed");
        return;
      }

      applyCorsHeaders(response, allowedCorsOrigin);

      if (request.method === "OPTIONS") {
        sendCorsPreflight(response);
        return;
      }

      if (url.pathname === "/mcp" && mcpEndpoint) {
        if (!options.isAgentAccessEnabled()) {
          sendError(response, 403, "FORBIDDEN", "Agent access is disabled");
          return;
        }
        if (requestOrigin) {
          sendError(
            response,
            403,
            "FORBIDDEN",
            "Browser Origin requests are not allowed on /mcp",
          );
          return;
        }
        if (!isAuthorizedBridgeIssuerRequest(request, options)) {
          sendError(
            response,
            401,
            "AUTH_REQUIRED",
            "Valid Authorization Bearer token is required for /mcp.",
          );
          return;
        }
        await mcpEndpoint.handleRequest(request, response);
        return;
      }

      if (
        request.method === "GET" &&
        url.pathname === AGENT_HTTP_ROUTES.agentLinkedDirectories
      ) {
        const currentProject = await authenticateProjectRequest(
          request,
          response,
          options,
        );
        if (!currentProject) {
          return;
        }
        try {
          const directories = options.getProjectLinkedDirectories
            ? await options.getProjectLinkedDirectories(
                currentProject.projectPath,
              )
            : [];
          sendJson(response, 200, createAgentOk({ directories }));
        } catch (error) {
          sendRendererError(response, error);
        }
        return;
      }

      if (
        request.method === "GET" &&
        url.pathname === AGENT_HTTP_ROUTES.agentProjects
      ) {
        if (!options.isAgentAccessEnabled()) {
          sendError(response, 403, "FORBIDDEN", "Agent access is disabled");
          return;
        }
        const authorizedByIssuer = isAuthorizedBridgeIssuerRequest(
          request,
          options,
        );
        const authorizedBySession =
          !authorizedByIssuer &&
          Boolean(getTrustedParticipantIdentity(request, options));
        if (!authorizedByIssuer && !authorizedBySession) {
          sendError(
            response,
            401,
            "AUTH_REQUIRED",
            "Valid agent authentication is required to list projects.",
          );
          return;
        }
        if (!options.listAvailableProjects) {
          sendError(
            response,
            409,
            "CAPABILITY_UNAVAILABLE",
            "Project discovery is unavailable.",
          );
          return;
        }
        try {
          const projects = await options.listAvailableProjects();
          sendJson(response, 200, createAgentOk({ projects }));
        } catch (error) {
          sendRendererError(response, error);
        }
        return;
      }

      if (
        request.method === "POST" &&
        url.pathname === AGENT_HTTP_ROUTES.agentProjectBind
      ) {
        if (!options.isAgentAccessEnabled()) {
          sendError(response, 403, "FORBIDDEN", "Agent access is disabled");
          return;
        }
        const trustedParticipant = getTrustedParticipantIdentity(
          request,
          options,
        );
        if (
          !trustedParticipant ||
          !trustedParticipant.actorId ||
          !options.bindAgentProject
        ) {
          sendError(
            response,
            403,
            "FORBIDDEN",
            "Direct project binding requires an active Agent session.",
          );
          return;
        }
        try {
          const body = await readRequestBody(request, controlLimit);
          const result = await options.bindAgentProject({
            actorId: trustedParticipant.actorId,
            sessionRef: trustedParticipant.threadId,
            displayLabel: trustedParticipant.displayLabel,
            ...(typeof body.project === "string"
              ? { project: body.project }
              : {}),
            ...(typeof body.projectPath === "string"
              ? { projectPath: body.projectPath }
              : {}),
            ...(typeof body.projectId === "string"
              ? { projectId: body.projectId }
              : {}),
            ...(typeof body.stableBoardId === "string"
              ? { stableBoardId: body.stableBoardId }
              : {}),
          });
          sendJson(response, 200, createAgentOk(result));
        } catch (error) {
          sendRendererError(response, error);
        }
        return;
      }

      if (
        request.method === "POST" &&
        url.pathname === AGENT_HTTP_ROUTES.agentSession
      ) {
        if (
          !options.participantIssuerToken ||
          !matchesBridgeToken(
            getSingleHeader(request, PARTICIPANT_ISSUER_HEADER),
            options.participantIssuerToken,
          ) ||
          !options.issueAgentSession
        ) {
          sendError(
            response,
            403,
            "FORBIDDEN",
            "Local Agent session issuer is not authorized.",
          );
          return;
        }
        try {
          const body = await readRequestBody(request, controlLimit);
          if (
            typeof body.displayLabel !== "string" ||
            !body.displayLabel.trim() ||
            (body.externalConversationId !== undefined &&
              (typeof body.externalConversationId !== "string" ||
                !body.externalConversationId.trim()))
          ) {
            throw Object.assign(
              new Error(
                "Local Agent session requires a displayLabel.",
              ),
              { code: "BAD_REQUEST" },
            );
          }
          sendJson(
            response,
            200,
            createAgentOk(
              await options.issueAgentSession({
                displayLabel: body.displayLabel.trim(),
                ...(typeof body.externalConversationId === "string"
                  ? {
                      externalConversationId:
                        body.externalConversationId.trim(),
                    }
                  : {}),
              }),
            ),
          );
        } catch (error) {
          sendRendererError(response, error);
        }
        return;
      }

      if (
        request.method === "POST" &&
        url.pathname === AGENT_HTTP_ROUTES.roomTicket
      ) {
        const currentProject = await authenticateProjectRequest(
          request,
          response,
          options,
        );
        if (!currentProject) {
          return;
        }
        const issuerToken = request.headers[PARTICIPANT_ISSUER_HEADER];
        if (
          !options.participantIssuerToken ||
          !matchesBridgeToken(issuerToken, options.participantIssuerToken) ||
          !options.issueProjectRoomTicket
        ) {
          sendError(
            response,
            403,
            "FORBIDDEN",
            "Project room ticket issuer is not authorized.",
          );
          return;
        }
        const body = await readRequestBody(request, controlLimit);
        if (
          typeof body.threadId !== "string" ||
          !body.threadId.trim() ||
          typeof body.displayLabel !== "string" ||
          !body.displayLabel.trim()
        ) {
          sendError(
            response,
            400,
            "BAD_REQUEST",
            "Project room ticket requires threadId and displayLabel.",
          );
          return;
        }
        const ticket = await options.issueProjectRoomTicket({
          project: currentProject,
          threadId: body.threadId,
          displayLabel: body.displayLabel,
        });
        sendJson(
          response,
          200,
          createAgentOk({
            ...ticket,
            boardUrl: options.getBoardUrl?.() ?? null,
          }),
        );
        return;
      }
      if (
        request.method === "POST" &&
        url.pathname === AGENT_HTTP_ROUTES.boardProjectSelectionSession
      ) {
        const actorResumeToken = getBearerToken(request);
        if (
          !actorResumeToken ||
          !options.issueBoardProjectSelectionFromStableBoard
        ) {
          sendError(
            response,
            401,
            "AUTH_REQUIRED",
            "A valid stable Board actor resume token is required.",
          );
          return;
        }
        const body = await readRequestBody(request, controlLimit);
        if (
          typeof body.stableBoardId !== "string" ||
          !body.stableBoardId.trim() ||
          typeof body.pageNonce !== "string" ||
          !body.pageNonce.trim()
        ) {
          sendError(
            response,
            400,
            "BAD_REQUEST",
            "Stable Board project selection requires stableBoardId and pageNonce.",
          );
          return;
        }
        try {
          sendJson(
            response,
            200,
            createAgentOk({
              ...(await options.issueBoardProjectSelectionFromStableBoard({
                stableBoardId: body.stableBoardId,
                pageNonce: body.pageNonce,
                actorResumeToken,
              })),
              boardUrl: options.getBoardUrl?.() ?? null,
            }),
          );
        } catch (error) {
          sendRendererError(response, error);
        }
        return;
      }

      if (
        request.method === "POST" &&
        url.pathname === AGENT_HTTP_ROUTES.boardSession
      ) {
        if (!options.isAgentAccessEnabled()) {
          sendError(response, 403, "FORBIDDEN", "Agent access is disabled");
          return;
        }
        const trustedParticipant = getTrustedParticipantIdentity(
          request,
          options,
        );
        if (!trustedParticipant) {
          sendError(
            response,
            403,
            "FORBIDDEN",
            "Board session issuer is not authorized.",
          );
          return;
        }
        const body = await readRequestBody(request, controlLimit);
        try {
          if (body.listProjects === true) {
            if (
              !options.issueBoardProjectSelection ||
              !options.listBoardProjectCandidates
            ) {
              throw Object.assign(
                new Error("Board project selection is unavailable."),
                { code: "CAPABILITY_UNAVAILABLE" },
              );
            }
            const selection = await options.issueBoardProjectSelection(
              trustedParticipant,
            );
            sendJson(
              response,
              200,
              createAgentOk({
                projects: await options.listBoardProjectCandidates(
                  selection.selectionToken,
                ),
              }),
            );
            return;
          }
          if (typeof body.projectPath === "string" && body.projectPath.trim()) {
            if (!options.openBoardProjectCandidate) {
              throw Object.assign(
                new Error("Board project selection is unavailable."),
                { code: "CAPABILITY_UNAVAILABLE" },
              );
            }
            const selection = await options.issueBoardProjectSelection?.(
              trustedParticipant,
            );
            if (!selection) {
              throw Object.assign(
                new Error("Board project selection is unavailable."),
                { code: "CAPABILITY_UNAVAILABLE" },
              );
            }
            const ticket = await options.openBoardProjectCandidate({
              selectionToken: selection.selectionToken,
              projectPath: body.projectPath,
            });
            sendJson(response, 200, createAgentOk(ticket));
            return;
          }

          const currentProject = options.getCurrentProject();
          if (currentProject && options.getStableBoardUrl) {
            sendJson(
              response,
              200,
              createAgentOk({
                boardUrl: await options.getStableBoardUrl(currentProject),
              }),
            );
            return;
          }

          if (!options.issueBoardProjectSelection) {
            throw Object.assign(
              new Error("Board project selection is unavailable."),
              { code: "CAPABILITY_UNAVAILABLE" },
            );
          }
          sendJson(
            response,
            200,
            createAgentOk({
              ...(await options.issueBoardProjectSelection(trustedParticipant)),
              boardUrl: options.getBoardUrl?.() ?? null,
            }),
          );
        } catch (error) {
          sendRendererError(response, error);
        }
        return;
      }

      if (
        request.method === "POST" &&
        url.pathname === AGENT_HTTP_ROUTES.stableBoardSessionClaim
      ) {
        const trustedParticipant = getTrustedParticipantIdentity(
          request,
          options,
        );
        if (!trustedParticipant || !options.claimStableBoardSession) {
          sendError(
            response,
            403,
            "FORBIDDEN",
            "Stable Board actor claim issuer is not authorized.",
          );
          return;
        }
        try {
          const body = await readRequestBody(request, controlLimit);
          if (
            typeof body.stableBoardId !== "string" ||
            !body.stableBoardId.trim() ||
            typeof body.pageNonce !== "string" ||
            !body.pageNonce.trim()
          ) {
            throw Object.assign(
              new Error("Stable board id and page nonce are required."),
              { code: "BAD_REQUEST" },
            );
          }
          await options.claimStableBoardSession({
            stableBoardId: body.stableBoardId,
            pageNonce: body.pageNonce,
            ...trustedParticipant,
          });
          sendJson(response, 200, createAgentOk({ claimed: true }));
        } catch (error) {
          sendRendererError(response, error);
        }
        return;
      }

      if (
        request.method === "POST" &&
        url.pathname === AGENT_HTTP_ROUTES.stableBoardSessionExchange
      ) {
        if (!options.exchangeStableBoardSession) {
          sendError(
            response,
            409,
            "CAPABILITY_UNAVAILABLE",
            "Stable Board session exchange is unavailable.",
          );
          return;
        }
        try {
          const body = await readRequestBody(request, controlLimit);
          if (
            typeof body.stableBoardId !== "string" ||
            !body.stableBoardId.trim() ||
            typeof body.pageNonce !== "string" ||
            !body.pageNonce.trim()
          ) {
            throw Object.assign(
              new Error("Stable board id and page nonce are required."),
              { code: "BAD_REQUEST" },
            );
          }
          sendJson(
            response,
            200,
            createAgentOk(
              await options.exchangeStableBoardSession({
                stableBoardId: body.stableBoardId,
                pageNonce: body.pageNonce,
                ...(typeof body.actorResumeToken === "string" &&
                body.actorResumeToken
                  ? { actorResumeToken: body.actorResumeToken }
                  : {}),
              }),
            ),
          );
        } catch (error) {
          sendRendererError(response, error);
        }
        return;
      }

      if (
        request.method === "POST" &&
        url.pathname === AGENT_HTTP_ROUTES.stableBoardIntegrationStatus
      ) {
        if (!options.inspectStableBoardIntegration) {
          sendError(
            response,
            409,
            "CAPABILITY_UNAVAILABLE",
            "Stable Board integration diagnostics are unavailable.",
          );
          return;
        }
        try {
          const body = await readRequestBody(request, controlLimit);
          if (
            typeof body.stableBoardId !== "string" ||
            !body.stableBoardId.trim() ||
            typeof body.pageNonce !== "string" ||
            !body.pageNonce.trim()
          ) {
            throw Object.assign(
              new Error("Stable board id and page nonce are required."),
              { code: "BAD_REQUEST" },
            );
          }
          sendJson(
            response,
            200,
            createAgentOk(
              await options.inspectStableBoardIntegration({
                stableBoardId: body.stableBoardId,
                pageNonce: body.pageNonce,
              }),
            ),
          );
        } catch (error) {
          sendRendererError(response, error);
        }
        return;
      }

      if (
        request.method === "GET" &&
        url.pathname === AGENT_HTTP_ROUTES.boardProjects
      ) {
        const selectionToken = getBearerToken(request);
        if (!selectionToken || !options.listBoardProjectCandidates) {
          sendError(
            response,
            401,
            "AUTH_REQUIRED",
            "A valid project selection token is required.",
          );
          return;
        }
        try {
          sendJson(
            response,
            200,
            createAgentOk(
              await options.listBoardProjectCandidates(selectionToken),
            ),
          );
        } catch (error) {
          sendRendererError(response, error);
        }
        return;
      }

      if (
        request.method === "POST" &&
        url.pathname === AGENT_HTTP_ROUTES.boardProjectOpen
      ) {
        const selectionToken = getBearerToken(request);
        if (!selectionToken || !options.openBoardProjectCandidate) {
          sendError(
            response,
            401,
            "AUTH_REQUIRED",
            "A valid project selection token is required.",
          );
          return;
        }
        const body = await readRequestBody(request, controlLimit);
        if (typeof body.projectPath !== "string" || !body.projectPath.trim()) {
          sendError(
            response,
            400,
            "BAD_REQUEST",
            "Board project selection requires projectPath.",
          );
          return;
        }
        try {
          sendJson(
            response,
            200,
            createAgentOk(
              await options.openBoardProjectCandidate({
                selectionToken,
                projectPath: body.projectPath,
              }),
            ),
          );
        } catch (error) {
          sendRendererError(response, error);
        }
        return;
      }

      if (
        request.method === "POST" &&
        url.pathname === AGENT_HTTP_ROUTES.roomAssets
      ) {
        const resumeToken = getBearerToken(request);
        if (!resumeToken || !options.readProjectRoomAssets) {
          sendError(
            response,
            401,
            "AUTH_REQUIRED",
            "A valid project room resume token is required.",
          );
          return;
        }
        const body = await readRequestBody(request, controlLimit);
        const rendition =
          body.rendition === "preview" || body.rendition === "thumbnail"
            ? body.rendition
            : "original";
        if (
          !Array.isArray(body.fileIds) ||
          body.fileIds.some(
            (fileId) => typeof fileId !== "string" || !fileId.trim(),
          )
        ) {
          sendError(
            response,
            400,
            "BAD_REQUEST",
            "Room asset request requires string fileIds.",
          );
          return;
        }
        const uniqueFileIds = [...new Set(body.fileIds as string[])];
        if (uniqueFileIds.length > MAX_ROOM_ASSET_REQUEST_IDS) {
          sendError(
            response,
            400,
            "BAD_REQUEST",
            `Room asset request cannot exceed ${MAX_ROOM_ASSET_REQUEST_IDS} unique fileIds.`,
          );
          return;
        }
        try {
          const payloads = await options.readProjectRoomAssets({
            resumeToken,
            fileIds: uniqueFileIds,
            rendition,
          });
          sendJson(response, 200, createAgentOk(payloads));
        } catch (error) {
          sendRendererError(response, error);
        }
        return;
      }

      if (
        request.method === "POST" &&
        url.pathname === AGENT_HTTP_ROUTES.roomPersistAssets
      ) {
        const resumeToken = getBearerToken(request);
        if (!resumeToken || !options.persistProjectRoomAssets) {
          sendError(
            response,
            401,
            "AUTH_REQUIRED",
            "A valid project room resume token is required.",
          );
          return;
        }
        const body = await readRequestBody(request, payloadLimit);
        if (
          !Array.isArray(body.files) ||
          body.files.length === 0 ||
          body.files.some(
            (file) =>
              !file ||
              typeof file !== "object" ||
              typeof file.fileId !== "string" ||
              !file.fileId.trim() ||
              typeof file.mimeType !== "string" ||
              typeof file.dataBase64 !== "string" ||
              typeof file.width !== "number" ||
              typeof file.height !== "number" ||
              typeof file.createdAt !== "string" ||
              file.sourceType !== "imported",
          )
        ) {
          sendError(
            response,
            400,
            "BAD_REQUEST",
            "Room asset persistence requires imported image payloads.",
          );
          return;
        }
        try {
          const allowlistedFiles: PersistedImageAssetInput[] = (
            body.files as Array<Record<string, unknown>>
          ).map((file) => ({
            fileId: file.fileId as string,
            mimeType: file.mimeType as string,
            dataBase64: file.dataBase64 as string,
            width: file.width as number,
            height: file.height as number,
            createdAt: file.createdAt as string,
            sourceType: "imported",
            ...(typeof file.sourceFileName === "string" &&
            file.sourceFileName.trim()
              ? { sourceFileName: file.sourceFileName.trim().slice(0, 255) }
              : {}),
          }));
          const imageRecords = await options.persistProjectRoomAssets({
            resumeToken,
            files: allowlistedFiles,
          });
          sendJson(response, 200, createAgentOk(imageRecords));
        } catch (error) {
          sendRendererError(response, error);
        }
        return;
      }

      if (
        request.method === "POST" &&
        url.pathname === AGENT_HTTP_ROUTES.roomPresentationOpen
      ) {
        const resumeToken = getBearerToken(request);
        if (!resumeToken || !options.resolveProjectRoomPresentation) {
          sendError(
            response,
            401,
            "AUTH_REQUIRED",
            "A valid project room resume token is required.",
          );
          return;
        }
        const body = await readRequestBody(request, controlLimit);
        const asset = typeof body.asset === "string" ? body.asset.trim() : "";
        if (!asset || !isPresentationAsset(asset)) {
          sendError(
            response,
            400,
            "BAD_REQUEST",
            "Room presentation playback requires a valid project HTML asset name.",
          );
          return;
        }
        try {
          const resolved = await options.resolveProjectRoomPresentation({
            resumeToken,
            asset,
          });
          const ticket = issuePresentationTicket(
            resolved.projectPath,
            resolved.asset,
            resolved.actorId,
          );
          sendJson(
            response,
            200,
            createAgentOk({
              url: `${AGENT_HTTP_ROUTES.roomPresentationServe}?ticket=${encodeURIComponent(ticket)}`,
            }),
          );
        } catch (error) {
          sendRendererError(response, error);
        }
        return;
      }

      if (
        request.method === "GET" &&
        url.pathname === AGENT_HTTP_ROUTES.roomLinkedDirectories
      ) {
        const resumeToken = getBearerToken(request);
        if (!resumeToken || !options.readProjectRoomLinkedDirectories) {
          sendError(
            response,
            401,
            "AUTH_REQUIRED",
            "A valid project room resume token is required.",
          );
          return;
        }
        try {
          const snapshot =
            await options.readProjectRoomLinkedDirectories(resumeToken);
          sendJson(response, 200, createAgentOk(snapshot));
        } catch (error) {
          sendRendererError(response, error);
        }
        return;
      }

      if (
        request.method === "POST" &&
        url.pathname === AGENT_HTTP_ROUTES.roomLinkedFileCollect
      ) {
        const resumeToken = getBearerToken(request);
        if (!resumeToken || !options.collectProjectRoomLinkedFile) {
          sendError(
            response,
            401,
            "AUTH_REQUIRED",
            "A valid project room resume token is required.",
          );
          return;
        }
        const body = await readRequestBody(request, controlLimit);
        const sourceId =
          typeof body.sourceId === "string" ? body.sourceId.trim() : "";
        if (!isSourceId(sourceId)) {
          sendError(
            response,
            400,
            "BAD_REQUEST",
            "Room linked file placement requires a valid sourceId.",
          );
          return;
        }
        try {
          const collected = await options.collectProjectRoomLinkedFile({
            resumeToken,
            sourceId,
          });
          sendJson(response, 200, createAgentOk(collected));
        } catch (error) {
          sendRendererError(response, error);
        }
        return;
      }

      if (
        request.method === "GET" &&
        url.pathname === AGENT_HTTP_ROUTES.status
      ) {
        const currentProject = await resolveOptionalProjectRequest(
          request,
          response,
          options,
        );
        if (currentProject === undefined) {
          return;
        }
        sendJson(
          response,
          200,
          createAgentOk({
            ready: true,
            localFileTransfer: true,
            autoDelivery: {
              active:
                !!getSingleHeader(request, AGENT_SESSION_HEADER) &&
                isAutoDeliveryActive(options, currentProject),
            },
            currentProject,
            boardUrl: options.getBoardUrl?.() ?? null,
            ...(options.getProjectRoomStatus
              ? {
                  projectRoom: currentProject
                    ? await options.getProjectRoomStatus(
                        currentProject.projectPath,
                      )
                    : null,
                }
              : {}),
          }),
        );
        return;
      }

      if (
        request.method === "GET" &&
        url.pathname === AGENT_HTTP_ROUTES.capabilities
      ) {
        if (!options.isAgentAccessEnabled()) {
          sendError(response, 403, "FORBIDDEN", "Agent access is disabled");
          return;
        }
        getTrustedParticipantIdentity(
          request,
          options,
        );
        const imageGeneration = options.getAgentImageGenerationCapability
          ? await options.getAgentImageGenerationCapability()
          : {
              supported: false,
              authorized: false,
              configured: false,
              currentProvider: null,
              currentModel: null,
              capabilities: null,
            };
        sendJson(
          response,
          200,
          createAgentOk({
            protocolVersion: AGENT_BRIDGE_PROTOCOL_VERSION,
            roomProtocolVersion: PROJECT_ROOM_PROTOCOL_VERSION,
            roomCapabilityVersion: PROJECT_ROOM_CAPABILITY_VERSION,
            roomCapabilities: [
              "scene-operations",
              "room-assets",
              "presence",
              "persistence-confirmation",
            ],
            autoDelivery: { formats: ["image", "markdown", "html"] },
            ...(mcpEndpoint
              ? {
                  mcp: {
                    endpoint: "/mcp",
                    transport: "streamable-http",
                  },
                }
              : {}),
            diagrams: {
              formats: ["mermaid", "skeleton"],
              replace: true,
              previewMaxDimension: 2048,
            },
            routes: AGENT_HTTP_ROUTES,
            permissions: AGENT_PERMISSIONS,
            imageGeneration,
            ...(options.openProjectCapability
              ? { openProject: options.openProjectCapability }
              : {}),
          }),
        );
        return;
      }

      if (
        request.method === "GET" &&
        url.pathname === AGENT_HTTP_ROUTES.sceneSelection
      ) {
        const currentProject = await authenticateProjectRequest(
          request,
          response,
          options,
        );
        if (!currentProject) {
          return;
        }
        const trustedParticipant = getTrustedParticipantIdentity(
          request,
          options,
        );
        const roomRuntimeState =
          trustedParticipant && options.getProjectRoomParticipantState
            ? await options.getProjectRoomParticipantState({
                project: currentProject,
                ...trustedParticipant,
              })
            : null;
        if (roomRuntimeState?.selection !== undefined) {
          sendJson(response, 200, createAgentOk(roomRuntimeState.selection));
          return;
        }
        if (options.readAgentProjectCommand) {
          try {
            sendJson(
              response,
              200,
              createAgentOk(
                await options.readAgentProjectCommand({
                  command: "scene.selection",
                  project: currentProject,
                  participant: trustedParticipant,
                }),
              ),
            );
          } catch (error) {
            sendRendererError(response, error);
          }
          return;
        }
        await handleReadCommand(
          response,
          options.renderer,
          "scene.selection",
          currentProject.projectPath,
        );
        return;
      }

      if (
        request.method === "GET" &&
        url.pathname === AGENT_HTTP_ROUTES.context
      ) {
        const currentProject = await authenticateProjectRequest(
          request,
          response,
          options,
        );
        if (!currentProject) {
          return;
        }
        try {
          const trustedParticipant = getTrustedParticipantIdentity(
            request,
            options,
          );
          const roomRuntimeState =
            trustedParticipant && options.getProjectRoomParticipantState
              ? await options.getProjectRoomParticipantState({
                  project: currentProject,
                  ...trustedParticipant,
                })
              : null;
          const result = options.readAgentProjectCommand
            ? await options.readAgentProjectCommand({
                command: "agent.context",
                project: currentProject,
                payload: createRendererPayload(
                  {},
                  currentProject.projectPath,
                  false,
                  roomRuntimeState
                    ? buildAgentBoardCommandContext(roomRuntimeState)
                    : null,
                ),
                participant: trustedParticipant,
              })
            : await options.renderer.request("agent.context", {
                projectPath: currentProject.projectPath,
              });
          sendJson(response, 200, createAgentOk(result));
        } catch (error) {
          sendRendererError(response, error);
        }
        return;
      }

      const readCommand = readRoutes.get(url.pathname);
      if (request.method === "GET" && readCommand) {
        const currentProject = await authenticateProjectRequest(
          request,
          response,
          options,
        );
        if (!currentProject) {
          return;
        }
        if (
          options.readProjectRoomScene &&
          (readCommand === "scene.board" || readCommand === "scene.snapshot")
        ) {
          try {
            sendJson(
              response,
              200,
              createAgentOk(
                await options.readProjectRoomScene({
                  project: currentProject,
                  command: readCommand,
                }),
              ),
            );
          } catch (error) {
            sendRendererError(response, error);
          }
          return;
        }
        if (options.readAgentProjectCommand) {
          try {
            sendJson(
              response,
              200,
              createAgentOk(
                await options.readAgentProjectCommand({
                  command: readCommand,
                  project: currentProject,
                  participant: getTrustedParticipantIdentity(request, options),
                }),
              ),
            );
          } catch (error) {
            sendRendererError(response, error);
          }
          return;
        }
        await handleReadCommand(
          response,
          options.renderer,
          readCommand,
          currentProject.projectPath,
        );
        return;
      }

      const isDelivery =
        url.pathname === AGENT_HTTP_ROUTES.sceneDeliverArtifact;
      const writeRoute = WRITE_ROUTES.find(
        (config) => config.route === url.pathname,
      );
      const projectCommandRoute = PROJECT_COMMAND_ROUTES.find(
        (config) => config.route === url.pathname,
      );
      const isAuthorizeRoute = url.pathname === AGENT_HTTP_ROUTES.authorize;
      const isPreviewRoute = url.pathname === AGENT_HTTP_ROUTES.scenePreview;
      const isSceneImagePathsRoute =
        url.pathname === AGENT_HTTP_ROUTES.sceneImagePaths;
      const isDesktopBridgeRoute =
        url.pathname === AGENT_HTTP_ROUTES.desktopBridge;
      const isImageGenerationRoute =
        url.pathname === AGENT_HTTP_ROUTES.imageGeneration;
      if (
        request.method === "POST" &&
        !isAuthorizeRoute &&
        !isSceneImagePathsRoute &&
        !isPreviewRoute &&
        !writeRoute &&
        !isDelivery &&
        !projectCommandRoute &&
        !isDesktopBridgeRoute &&
        !isImageGenerationRoute
      ) {
        sendError(
          response,
          404,
          "UNSUPPORTED_COMMAND",
          `Unsupported route: ${request.method} ${url.pathname}`,
        );
        return;
      }

      const body =
        request.method === "POST"
          ? await readRequestBody(
              request,
              isDelivery ||
                writeRoute?.command === "scene.addImage" ||
                writeRoute?.command === "scene.addPrompt" ||
                isDesktopBridgeRoute
                ? payloadLimit
                : controlLimit,
            )
          : null;

      if (request.method === "POST" && isAuthorizeRoute) {
        const currentProject = await authenticateProjectRequest(
          request,
          response,
          options,
        );
        if (!currentProject) {
          return;
        }
        const authorizeBody = body ?? {};
        sendJson(
          response,
          200,
          createAgentOk({
            authorized: true,
            mode: "project-token",
            permissions: Array.isArray(authorizeBody.permissions)
              ? authorizeBody.permissions
              : [],
            ...(typeof authorizeBody.reason === "string"
              ? { reason: authorizeBody.reason }
              : {}),
          }),
        );
        return;
      }

      if (request.method === "POST" && isImageGenerationRoute && body) {
        const currentProject = await authenticateProjectRequest(
          request,
          response,
          options,
        );
        if (!currentProject) {
          return;
        }
        const trustedParticipant = getTrustedParticipantIdentity(
          request,
          options,
        );
        if (!trustedParticipant) {
          sendError(
            response,
            401,
            "AUTH_REQUIRED",
            "A trusted Agent participant identity is required for image generation.",
          );
          return;
        }
        const capability = options.getAgentImageGenerationCapability
          ? await options.getAgentImageGenerationCapability()
          : null;
        if (!capability?.supported || !options.generateAgentImages) {
          sendError(
            response,
            409,
            "CAPABILITY_UNAVAILABLE",
            "CoreStudio Agent image generation is unavailable.",
          );
          return;
        }
        if (!capability.authorized) {
          sendError(
            response,
            403,
            "IMAGE_GENERATION_DISABLED",
            "This Agent is not allowed to use CoreStudio image generation.",
          );
          return;
        }
        if (!capability.configured) {
          sendError(
            response,
            409,
            "IMAGE_PROVIDER_NOT_CONFIGURED",
            "The current CoreStudio image provider and model are not configured.",
          );
          return;
        }
        try {
          const input = parseAgentImageGenerationInput(body, capability);
          const result = await options.generateAgentImages({
            project: currentProject,
            ...trustedParticipant,
            ...input,
          });
          sendJson(response, 200, createAgentOk(result));
        } catch (error) {
          sendRendererError(response, error);
        }
        return;
      }

      if (
        request.method === "POST" &&
        (isSceneImagePathsRoute || isPreviewRoute) &&
        body
      ) {
        const currentProject = await authenticateProjectRequest(
          request,
          response,
          options,
        );
        if (!currentProject) {
          return;
        }
        try {
          const trustedParticipant = getTrustedParticipantIdentity(
            request,
            options,
          );
          const roomRuntimeState =
            trustedParticipant && options.getProjectRoomParticipantState
              ? await options.getProjectRoomParticipantState({
                  project: currentProject,
                  ...trustedParticipant,
                })
              : null;
          const payload = createRendererPayload(
            body,
            currentProject.projectPath,
            false,
            roomRuntimeState
              ? buildAgentBoardCommandContext(roomRuntimeState)
              : null,
          );
          const command = isPreviewRoute ? "scene.preview" : "scene.imagePaths";
          if (isPreviewRoute && !options.readAgentProjectCommand)
            throw Object.assign(new Error("Preview unavailable."), {
              code: "CAPABILITY_UNAVAILABLE",
            });
          const result = options.readAgentProjectCommand
            ? await options.readAgentProjectCommand({
                command,
                project: currentProject,
                payload,
                participant: trustedParticipant,
              })
            : await options.renderer.request("scene.imagePaths", payload);
          sendJson(response, 200, createAgentOk(result));
        } catch (error) {
          sendRendererError(response, error);
        }
        return;
      }

      if (request.method === "POST" && isDesktopBridgeRoute && body) {
        await handleDesktopBridgeCommand(
          response,
          request,
          options,
          options.renderer,
          body,
        );
        return;
      }

      if (request.method === "POST" && projectCommandRoute && body) {
        const currentProject = await authenticateProjectRequest(
          request,
          response,
          options,
        );
        if (!currentProject) {
          return;
        }
        try {
          const payload = createProjectCommandPayload(
            body,
            currentProject.projectPath,
          );
          let result: unknown;
          if (
            currentProject.agentRoomId &&
            currentProject.agentActorId &&
            projectRoomWebSocket
          ) {
            try {
              result = await projectRoomWebSocket.requestAgentBoardCommand({
                roomId: currentProject.agentRoomId,
                actorId: currentProject.agentActorId,
                command: projectCommandRoute.command,
                payload,
              });
            } catch (wsError) {
              if (getErrorCode(wsError) !== "CAPABILITY_UNAVAILABLE") {
                throw wsError;
              }
              // Fall back to the desktop renderer when an agent used bind_project
              // directly without an open browser Agent Board tab.
              result = await options.renderer.request(
                projectCommandRoute.command,
                payload,
              );
            }
          } else {
            result = await options.renderer.request(
              projectCommandRoute.command,
              payload,
            );
          }
          sendJson(response, 200, createAgentOk(result));
        } catch (error) {
          sendRendererError(response, error);
        }
        return;
      }

      if (request.method === "POST" && (writeRoute || isDelivery) && body) {
        const currentProject = await authenticateProjectRequest(
          request,
          response,
          options,
        );
        if (!currentProject) {
          return;
        }
        const trustedParticipant = getTrustedParticipantIdentity(
          request,
          options,
        );
        const roomRuntimeState =
          trustedParticipant && options.getProjectRoomParticipantState
            ? await options.getProjectRoomParticipantState({
                project: currentProject,
                ...trustedParticipant,
              })
            : null;
        await handleWriteCommand(
          response,
          request,
          options,
          currentProject,
          writeRoute ?? {
            route: AGENT_HTTP_ROUTES.sceneDeliverArtifact,
            command:
              body.format === "image" ? "scene.addImage" : "scene.addPrompt",
          },
          body,
          roomRuntimeState,
        );
        return;
      }

      sendError(
        response,
        404,
        "UNSUPPORTED_COMMAND",
        `Unsupported route: ${request.method ?? "GET"} ${url.pathname}`,
      );
    })().catch((error) => sendRendererError(response, error));
  });

  projectRoomWebSocket = options.authenticateProjectRoomWebSocket
    ? attachProjectRoomWebSocketServer({
        server,
        authenticate: options.authenticateProjectRoomWebSocket,
        allowOrigin: (origin) =>
          getAllowedCorsOrigin(origin, options.getBoardUrl?.() ?? null) !==
          null,
      })
    : null;

  await listenLocalBridgeServer(
    server,
    options.preferredPort ?? 0,
    options.allowDynamicPortFallback,
  );

  const address = server.address();
  if (!address || typeof address === "string") {
    await new Promise<void>((resolve) => server.close(() => resolve()));
    throw new Error("Local bridge server did not receive a TCP port");
  }
  bridgeBaseUrl = `http://127.0.0.1:${address.port}`;

  let closePromise: Promise<void> | null = null;

  return {
    disconnectAgent: (roomId, actorId) => {
      for (const [ticket, entry] of presentationTickets) {
        if (entry.actorId === actorId) {
          presentationTickets.delete(ticket);
        }
      }
      return projectRoomWebSocket?.disconnectActor(roomId, actorId);
    },
    revokePresentationTickets: (projectPath) => {
      for (const [ticket, entry] of presentationTickets) {
        if (entry.projectPath === projectPath) {
          presentationTickets.delete(ticket);
        }
      }
    },
    host: "127.0.0.1",
    port: address.port,
    baseUrl: bridgeBaseUrl,
    mcpUrl: `${bridgeBaseUrl}/mcp`,
    close: () => {
      if (!closePromise) {
        closePromise = (async () => {
          await mcpEndpoint?.close();
          await projectRoomWebSocket?.close();
          await new Promise<void>((resolve, reject) => {
            if (!server.listening) {
              resolve();
              return;
            }
            server.close((error) => {
              if (error) {
                reject(error);
                return;
              }
              resolve();
            });
          });
        })();
      }
      return closePromise;
    },
  };
};
