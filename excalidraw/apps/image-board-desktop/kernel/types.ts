export type AssetRendition = "thumb" | "preview" | "original";

export interface ImageCrop {
  x: number; y: number; width: number; height: number;
  naturalWidth: number; naturalHeight: number;
}

export interface ImageRecord {
  fileId: string;
  assetPath: string;
  mimeType: string;
  width: number;
  height: number;
  createdAt: string;
  fileName?: string;
  contentHash?: string;
  sourceType?: string;
  prompt?: string;
  negativePrompt?: string;
  model?: string;
  provider?: string;
  seed?: number | null;
  parentFileId?: string | null;
  referenceFileIds?: string[];
  referenceCrops?: Record<string, ImageCrop>;
  generationOrigin?: string;
  generationJobId?: string;
  aspectRatio?: string;
  resolution?: string;
  [extra: string]: unknown;
}

export type ImageRecordMap = Record<string, ImageRecord>;

export interface ProjectMeta {
  formatVersion: number;
  appVersion: string;
  projectId: string;
  stableBoardId: string;
  name: string;
  createdAt: string;
  updatedAt: string;
  sceneFile: string;
  imageRecordsFile: string;
  assetsDir: string;
  exportsDir: string;
  agentAccess?: {
    enabled: boolean;
    token?: string;
  };
  layout?: Record<string, unknown>;
  [extra: string]: unknown;
}

export interface SceneElement {
  id: string;
  type: string;
  x: number;
  y: number;
  width: number;
  height: number;
  isDeleted?: boolean;
  version?: number;
  versionNonce?: number;
  index?: string | null;
  fileId?: string | null;
  crop?: ImageCrop | null;
  link?: string | null;
  frameId?: string | null;
  customData?: Record<string, unknown>;
  [extra: string]: unknown;
}

export interface DiagramSource {
  elements?: Record<string, unknown>[];
  mermaid?: string;
}

export interface PreviewRequest {
  projectId: string;
  elements: SceneElement[];
  maxDimension: number;
}

export interface SceneDocument {
  type: "excalidraw";
  version: number;
  source: string;
  elements: SceneElement[];
  appState: Record<string, unknown>;
  files: Record<string, unknown>;
  [extra: string]: unknown;
}

export interface LoadedProject {
  readOnlyReason?: string;
  projectPath: string;
  meta: ProjectMeta;
  scene: SceneDocument;
  imageRecords: ImageRecordMap;
}

export interface ProjectSummary {
  projectId: string;
  name: string;
  projectPath: string;
  stableBoardId: string;
  isOpen: boolean;
  updatedAt?: string;
}

export interface RecentProjectEntry {
  workspaceId?: string;
  projectId: string;
  name: string;
  projectPath: string;
  lastOpenedAt: string;
}

export type LinkedFileKind = "image" | "html" | "markdown" | "text" | "other";

export interface LinkedRoot {
  id: string;
  name: string;
  /** Only populated for local Desktop / MCP; stripped for browser clients. */
  path?: string;
  status: "ready" | "missing" | "unbound";
  linked: boolean;
  paused?: boolean;
  fileCount: number;
  /** Only limits actually encountered in the current scan. */
  scanLimits?: { depth?: number; files?: number; unreadable?: boolean };
}

export interface LinkedFileEntry {
  id: string;
  rootId: string;
  relative: string;
  name: string;
  kind: LinkedFileKind;
  mimeType: string;
  size: number;
  modifiedAt: number;
  revision: string;
  listed: boolean;
  status: "ready" | "missing";
}

export interface LinkedMetadata {
  id: string;
  revision: string;
  title?: string;
  width?: number;
  height?: number;
}

export interface LinkedDirectorySnapshot {
  roots: LinkedRoot[];
  files: LinkedFileEntry[];
}

export interface ClientViewportState {
  scrollX: number;
  scrollY: number;
  zoom: number;
  width: number;
  height: number;
  selectedElementIds: string[];
}

export type RoomEvent =
  | { type: "agent.access"; projectId: string; enabled: boolean }
  | { type: "room.ready"; projectId: string; roomId: string; seq: number; assetCount: number; agentEnabled?: boolean }
  | {
      type: "scene.updated";
      projectId: string;
      seq: number;
      origin: string;
      patch: import("./scenePatch").ScenePatch;
    }
  | {
      type: "assets.updated";
      projectId: string;
      imageRecords: ImageRecordMap;
    }
  | {
      type: "library.updated";
      projectId: string;
    }
  | {
      type: "linked.updated";
      projectId: string;
    }
  | {
      type: "delivery.notice";
      projectId: string;
      elementIds: string[];
      task?: string;
      linkedDirectory?: string;
    }
  | {
      type: "viewport.locate";
      clientId?: string;
      projectId: string;
      elementId?: string;
      fileId?: string;
    }
  | {
      type: "generation.updated";
      projectId: string;
      job: Record<string, unknown>;
    }
  | {
      type: "room.closed";
      projectId: string;
      reason: string;
    };

export interface KernelError extends Error {
  code:
    | "BAD_REQUEST"
    | "UNAUTHORIZED"
    | "FORBIDDEN"
    | "NOT_FOUND"
    | "CONFLICT"
    | "PAYLOAD_TOO_LARGE"
    | "INTERNAL_ERROR";
  statusCode: number;
  details?: Record<string, unknown>;
}

export function kernelError(
  code: KernelError["code"],
  message: string,
  details?: Record<string, unknown>,
): KernelError {
  const statusMap: Record<KernelError["code"], number> = {
    BAD_REQUEST: 400,
    UNAUTHORIZED: 401,
    FORBIDDEN: 403,
    NOT_FOUND: 404,
    CONFLICT: 409,
    PAYLOAD_TOO_LARGE: 413,
    INTERNAL_ERROR: 500,
  };
  return Object.assign(new Error(message), {
    code,
    statusCode: statusMap[code],
    ...(details ? { details } : {}),
  });
}
