import type {
  AssetRendition,
  ClientViewportState,
  ImageCrop,
  ImageRecord,
  ImageRecordMap,
  LinkedDirectorySnapshot,
  LinkedFileEntry,
  ProjectMeta,
  ProjectSummary,
  RoomEvent,
  SceneDocument,
  SceneElement,
} from "../../kernel/types";
import type {
  CoreStudioNativeHost,
  DesktopHostBootstrap,
} from "../../electron/preload";

export type {
  AssetRendition,
  ClientViewportState,
  ImageCrop,
  ImageRecord,
  ImageRecordMap,
  LinkedDirectorySnapshot,
  LinkedFileEntry,
  ProjectMeta,
  ProjectSummary,
  RoomEvent,
  SceneDocument,
  SceneElement,
};

declare global {
  interface Window {
    corestudioHost?: CoreStudioNativeHost;
  }
}

export interface ProjectSnapshotPayload {
  roomId: string;
  readOnlyReason?: string;
  projectId: string;
  projectPath?: string;
  workspacePath?: string;
  workspaceName?: string;
  activity?: import("../../kernel/roomActivity").ActivitySnapshot;
  meta: ProjectMeta;
  scene: SceneDocument;
  imageRecords: ImageRecordMap;
  seq: number;
  boardUrl: string;
}

export interface HostContext {
  mode: "desktop" | "embedded";
  kernelBaseUrl: string;
  token: string;
  initialProjectId?: string;
  runtimeLabel: string;
  buildId: string;
  appVersion: string;
  platform: string;
  updates?: CoreStudioNativeHost["updates"];
  updateSession?: DesktopHostBootstrap["updateSession"];
  native: CoreStudioNativeHost | null;
}

export async function resolveHostContext(): Promise<HostContext> {
  // 1) Desktop Electron host
  if (window.corestudioHost) {
    const boot: DesktopHostBootstrap = await window.corestudioHost.getBootstrap();
    return {
      mode: "desktop",
      kernelBaseUrl: boot.kernelBaseUrl,
      token: boot.kernelToken,
      runtimeLabel: boot.runtimeLabel,
      buildId: boot.buildId,
      appVersion: boot.appVersion,
      platform: boot.platform,
      updates: boot.updatesEnabled ? window.corestudioHost.updates : undefined,
      updateSession: boot.updateSession,
      native: window.corestudioHost,
    };
  }

  // 2) Embedded Agent Board web page (`/board/:projectId?token=...&kernel=...`)
  const url = new URL(window.location.href);
  const match = url.pathname.match(/^\/board\/([^/]+)/);
  const initialProjectId = match ? decodeURIComponent(match[1]) : undefined;
  const token = url.searchParams.get("token") ?? "";
  const kernelBaseUrl = url.searchParams.get("kernel") || url.origin;
  return {
    mode: "embedded",
    kernelBaseUrl,
    token,
    initialProjectId,
    runtimeLabel: "",
    buildId: "web",
    appVersion: "2.0.0",
    platform: "web",
    native: null,
  };
}
