import type { FavoriteDirectory, FavoriteChange } from "../../kernel/favoriteDirectories";
import type { ActivityTarget, ActivityUpdate } from "../../kernel/roomActivity";
import type { LinkedMetadata } from "../../kernel/types";
import { DOCUMENT_PATCH, encodeDocumentPatch } from "../../sceneDocuments";
import type {
  GenerationJob,
  StartGenerationInput,
} from "../../kernel/generation/engine";
import type { ProviderConfigSnapshot } from "../../kernel/generation/settingsStore";
import type {
  CustomProviderModel,
  ProviderId,
} from "../../kernel/generation/providerTypes";
import type {
  AssetRendition,
  ClientViewportState,
  ImageRecord,
  LinkedDirectorySnapshot,
  ProjectSnapshotPayload,
  ProjectSummary,
  SceneElement,
  RoomEvent,
} from "./types";
import type { ScenePatch } from "../../kernel/scenePatch";
import { MAX_THUMBS, MAX_THUMB_BYTES, THUMB_BATCH_TYPE, THUMB_TYPES, type ThumbKey } from "../../thumbnailBatch";

export const isProjectInUse = (error: unknown): error is Error =>
  error instanceof Error && "reason" in error && error.reason === "PROJECT_IN_USE";

export const COVER_IMAGE_LIMITS = { maxBytes: 1024 * 1024, maxOriginalEdge: 320 };

export class KernelHttpClient {
  constructor(
    public readonly baseUrl: string,
    public readonly token: string,
  ) {}

  private authHeaders(extra: Record<string, string> = {}): Record<string, string> {
    return {
      Authorization: `Bearer ${this.token}`,
      ...extra,
    };
  }

  public workspace<T>(body: Record<string, unknown>, signal?: AbortSignal) {
    return this.requestJson<T>("POST", "/api/workspaces", body, signal);
  }

  private async requestJson<T>(
    method: string,
    path: string,
    body?: unknown,
    signal?: AbortSignal,
  ): Promise<T> {
    const payload = body instanceof ArrayBuffer ? body : body === undefined ? undefined : JSON.stringify(body);
    const res = await fetch(`${this.baseUrl}${path}`, {
      method,
      headers: this.authHeaders(
        body !== undefined ? { "Content-Type": body instanceof ArrayBuffer ? DOCUMENT_PATCH : "application/json" } : {},
      ),
      body: payload,
      signal,
      keepalive: path.endsWith("/scene") && typeof payload === "string" && payload.length <= 20000,
    });
    const json = (await res.json()) as {
      ok: boolean;
      data?: T;
      error?: { code?: string; message?: string; details?: { seq?: number; reason?: string } };
    };
    if (!res.ok || !json.ok) {
      throw Object.assign(new Error(json.error?.message || `请求失败（${res.status}）`), {
        reason: json.error?.details?.reason,
        status: res.status, stale: res.status === 409 && json.error?.details?.seq !== undefined,
      });
    }
    return json.data as T;
  }

  public listProjects(): Promise<{ projects: ProjectSummary[]; recent?: import("../../kernel/types").RecentProjectEntry[] }> {
    return this.requestJson("GET", "/api/projects?recent=1");
  }

  public forgetProject(projectPath: string): Promise<void> {
    return this.requestJson("POST", "/api/projects/forget", { projectPath });
  }

  public openProject(projectPath: string, attempt?: string): Promise<ProjectSnapshotPayload> {
    return this.requestJson("POST", "/api/projects/open", { projectPath, attempt });
  }

  public createProject(
    projectPath: string,
    name?: string, attempt?: string,
  ): Promise<ProjectSnapshotPayload> {
    return this.requestJson("POST", "/api/projects/create", { projectPath, name, attempt });
  }

  public closeProject(projectId: string, clientId: string, roomId: string, attempt?: string, reload = false): Promise<{ closed: boolean }> {
    return this.requestJson(
      "POST",
      `/api/projects/${encodeURIComponent(projectId)}/close?clientId=${encodeURIComponent(clientId)}&roomId=${encodeURIComponent(roomId)}${reload ? "&reload=1" : ""}${attempt ? `&attempt=${encodeURIComponent(attempt)}` : ""}`,
    );
  }

  public getSnapshot(projectId: string): Promise<ProjectSnapshotPayload> {
    return this.requestJson(
      "GET",
      `/api/projects/${encodeURIComponent(projectId)}/snapshot`,
    );
  }

  public updateScene(
    projectId: string,
    input: ScenePatch & { roomId: string; baseSeq: number; origin: string },
  ): Promise<{ seq: number }> {
    const chars = input.upsert.reduce((sum, el) => sum +
      (typeof el.customData?.markdown === "string" ? el.customData.markdown.length : 0), 0);
    return this.requestJson(
      "PUT",
      `/api/projects/${encodeURIComponent(projectId)}/scene`,
      chars > 1024 * 1024 ? encodeDocumentPatch(input).buffer : input,
    );
  }

  public locate(
    projectId: string,
    target: { elementId?: string; fileId?: string },
  ): Promise<{ located: boolean }> {
    return this.requestJson(
      "POST",
      `/api/projects/${encodeURIComponent(projectId)}/locate`,
      target,
    );
  }

  public favoriteDirectories(change?: FavoriteChange) {
    return this.requestJson<FavoriteDirectory[]>(change ? "POST" : "GET", "/api/favorite-directories", change);
  }

  public getLinkedDirectories(
    projectId: string,
  ): Promise<LinkedDirectorySnapshot> {
    return this.requestJson(
      "GET",
      `/api/projects/${encodeURIComponent(projectId)}/linked`,
    );
  }

  public getLinkedMetadata(projectId: string, ids: string[]): Promise<LinkedMetadata[]> {
    return this.requestJson("POST", `/api/projects/${encodeURIComponent(projectId)}/linked/metadata`, { ids });
  }

  public linkDirectory(
    projectId: string,
    dirPath: string,
  ): Promise<{ root: LinkedDirectorySnapshot["roots"][number]; added: boolean }> {
    return this.requestJson(
      "POST",
      `/api/projects/${encodeURIComponent(projectId)}/linked`,
      { dirPath },
    );
  }

  public pauseDirectory(projectId: string, rootId: string, paused: boolean): Promise<void> {
    return this.requestJson("POST", `/api/projects/${encodeURIComponent(projectId)}/linked/${encodeURIComponent(rootId)}`, { paused });
  }

  public unlinkDirectory(
    projectId: string,
    rootId: string,
  ): Promise<{ removed: boolean }> {
    return this.requestJson(
      "DELETE",
      `/api/projects/${encodeURIComponent(projectId)}/linked/${encodeURIComponent(
        rootId,
      )}`,
    );
  }

  public prepareDocumentFolder(projectId: string, roomId: string, folder: string): Promise<{ element: SceneElement }> {
    return this.requestJson("POST", `/api/projects/${encodeURIComponent(projectId)}/document-folder/prepare`, { folder, roomId });
  }

  public prepareLinkedFile(
    projectId: string,
    fileId: string,
  ): Promise<{ element: SceneElement; record?: ImageRecord }> {
    return this.requestJson(
      "POST",
      `/api/projects/${encodeURIComponent(projectId)}/linked/${encodeURIComponent(
        fileId,
      )}/prepare`,
    );
  }

  public getGenerationProviders(
    scopedProjectId?: string,
  ): Promise<ProviderConfigSnapshot> {
    const query = scopedProjectId
      ? `?projectId=${encodeURIComponent(scopedProjectId)}`
      : "";
    return this.requestJson("GET", `/api/generation/providers${query}`);
  }

  public saveGenerationProvider(
    provider: ProviderId,
    input: {
      apiKey?: string;
      displayName?: string;
      baseUrl?: string;
      model?: string;
      customModels?: CustomProviderModel[];
      setAsDefault?: boolean;
    },
  ): Promise<ProviderConfigSnapshot> {
    return this.requestJson(
      "PUT",
      `/api/generation/providers/${encodeURIComponent(provider)}`,
      input,
    );
  }

  public deleteGenerationProvider(
    provider: ProviderId,
  ): Promise<ProviderConfigSnapshot> {
    return this.requestJson(
      "DELETE",
      `/api/generation/providers/${encodeURIComponent(provider)}`,
    );
  }

  public testGenerationProvider(
    provider: ProviderId,
    draft?: { apiKey?: string; baseUrl?: string },
  ): Promise<import("../../kernel/generation/providerProbe").ProbeResult> {
    return this.requestJson(
      "POST",
      `/api/generation/providers/${encodeURIComponent(provider)}/test`,
      draft ?? {},
    );
  }

  public async uploadHtmlPresentation(
    projectId: string,
    htmlSource: string,
    fileName = "presentation.html",
  ): Promise<{ assetRef: string; name: string; size: number; sha256: string }> {
    const res = await fetch(
      `${this.baseUrl}/api/projects/${encodeURIComponent(projectId)}/presentations/upload`,
      {
        method: "POST",
        headers: this.authHeaders({
          "Content-Type": "text/html; charset=utf-8",
          "X-File-Name": encodeURIComponent(fileName),
        }),
        body: htmlSource,
      },
    );
    const json = (await res.json()) as {
      ok: boolean;
      data?: { assetRef: string; name: string; size: number; sha256: string };
      error?: { message?: string };
    };
    if (!res.ok || !json.ok || !json.data) {
      throw new Error(json.error?.message || `HTML upload failed (${res.status})`);
    }
    return json.data;
  }

  public listGenerationJobs(projectId: string): Promise<{ jobs: GenerationJob[] }> {
    return this.requestJson(
      "GET",
      `/api/projects/${encodeURIComponent(projectId)}/generation/jobs`,
    );
  }

  public startGenerationJob(
    projectId: string,
    input: StartGenerationInput,
  ): Promise<{ job: GenerationJob }> {
    return this.requestJson(
      "POST",
      `/api/projects/${encodeURIComponent(projectId)}/generation/jobs`,
      input,
    );
  }

  public cancelGenerationJob(
    projectId: string,
    jobId: string,
  ): Promise<{ job: GenerationJob | null }> {
    return this.requestJson(
      "POST",
      `/api/projects/${encodeURIComponent(projectId)}/generation/jobs/${encodeURIComponent(
        jobId,
      )}/cancel`,
    );
  }

  public retryGenerationJob(
    projectId: string,
    jobId: string,
  ): Promise<{ job: GenerationJob }> {
    return this.requestJson(
      "POST",
      `/api/projects/${encodeURIComponent(projectId)}/generation/jobs/${encodeURIComponent(
        jobId,
      )}/retry`,
    );
  }

  public async uploadImageBlob(
    projectId: string,
    blob: Blob,
    fileName?: string,
  ): Promise<ImageRecord> {
    const res = await fetch(
      `${this.baseUrl}/api/projects/${encodeURIComponent(projectId)}/assets/upload`,
      {
        method: "POST",
        headers: this.authHeaders({
          "Content-Type": blob.type || "image/png",
          ...(fileName ? { "X-File-Name": encodeURIComponent(fileName) } : {}),
        }),
        body: blob,
      },
    );
    const json = (await res.json()) as {
      ok: boolean;
      data?: { record: ImageRecord };
      error?: { message?: string };
    };
    if (!res.ok || !json.ok || !json.data) {
      throw new Error(json.error?.message || `Upload failed (${res.status})`);
    }
    return json.data.record;
  }

  /** Positional nulls are individual misses; never substitute an original inside a batch. */
  public async fetchThumbnails(projectId: string, roomId: string, keys: ThumbKey[], signal?: AbortSignal) {
    if (!keys.length || keys.length > MAX_THUMBS) throw new Error("Invalid thumbnail count");
    const query = new URLSearchParams({ room: roomId, items: JSON.stringify(keys) });
    const response = await fetch(`${this.baseUrl}/api/projects/${encodeURIComponent(projectId)}/thumbnails?${query}`, {
      headers: this.authHeaders(), signal,
    });
    // Never retry a rejected room identity through the legacy unscoped file route.
    if ([401, 403, 409].includes(response.status)) {
      throw Object.assign(new Error(`Thumbnail request rejected (${response.status})`), { name: "ThumbnailAccessError" });
    }
    const size = Number(response.headers.get("content-length"));
    if (!response.ok || response.headers.get("content-type") !== THUMB_BATCH_TYPE ||
        !Number.isInteger(size) || size < keys.length * 4 || size > keys.length * (4 + MAX_THUMB_BYTES)) {
      throw new Error(`Invalid thumbnail response (${response.status})`);
    }
    const data = await response.arrayBuffer();
    const header = new DataView(data);
    let offset = keys.length * 4;
    const images = keys.map((_, i) => {
      const entry = header.getUint32(4 * i);
      if (!entry) return null;
      const mimeType = THUMB_TYPES[entry >>> 24];
      const length = entry & 0xffffff;
      if (!mimeType || !length || length > MAX_THUMB_BYTES || offset + length > data.byteLength) {
        throw new Error("Malformed thumbnail entry");
      }
      const blob = new Blob([new Uint8Array(data, offset, length)], { type: mimeType });
      offset += length;
      return { blob, mimeType, actualRendition: "thumb" as const };
    });
    if (offset !== size || data.byteLength !== size) throw new Error("Malformed thumbnail batch");
    return images;
  }

  public async fetchAssetBlob(
    projectId: string,
    fileId: string,
    rendition: AssetRendition,
    signal?: AbortSignal,
    limits?: { maxBytes: number; maxOriginalEdge: number },
  ): Promise<{
    blob: Blob;
    mimeType: string;
    actualRendition: AssetRendition;
  }> {
    const res = await fetch(
      `${this.baseUrl}/api/projects/${encodeURIComponent(projectId)}/assets/${encodeURIComponent(
        fileId,
      )}?r=${rendition}`,
      { headers: this.authHeaders(), signal },
    );
    if (!res.ok) {
      throw new Error(`Asset fetch failed (${res.status})`);
    }
    const rawR = res.headers.get("x-corestudio-rendition");
    if (limits) {
      // A thumbnail request may fall back to a full-size file when decoding fails.
      const size = Number(res.headers.get("content-length"));
      const width = Number(res.headers.get("x-corestudio-width"));
      const height = Number(res.headers.get("x-corestudio-height"));
      const small = rawR === "original" && width > 0 && height > 0 &&
        Math.max(width, height) <= limits.maxOriginalEdge;
      if (!(size > 0 && size <= limits.maxBytes && (rawR === rendition || small))) {
        await res.body?.cancel();
        throw new Error("无法读取封面缩略图");
      }
    }
    const blob = await res.blob();
    const actualRendition: AssetRendition =
      rawR === "thumb" || rawR === "preview" || rawR === "original"
        ? rawR
        : rendition;
    return {
      blob,
      mimeType: res.headers.get("content-type") || blob.type || "image/png",
      actualRendition,
    };
  }

  public setAgentAccess(projectId: string, roomId: string, enabled: boolean) {
    return this.requestJson("POST", `/api/projects/${encodeURIComponent(projectId)}/agent-access`, { enabled, roomId });
  }

  public async presentationUrl(projectId: string, ref: string, instance?: string, signal?: AbortSignal): Promise<string> {
    const path = ref.startsWith("linked_")
      ? `linked/${encodeURIComponent(ref.slice(7))}/raw`
      : `presentations/${encodeURIComponent(ref)}`;
    const query = instance ? "frame=isolated&instance=" + encodeURIComponent(instance) : "frame=1";
    const result = await this.requestJson<{ url: string }>("GET",
      `/api/projects/${encodeURIComponent(projectId)}/${path}?${query}`, undefined, signal);
    return result.url;
  }

  public async fetchLinkedImage(projectId: string, fileId: string, thumb = false, signal?: AbortSignal) {
    const path = `/api/projects/${encodeURIComponent(projectId)}/linked/${encodeURIComponent(fileId)}/raw`;
    const res = await fetch(this.baseUrl + path + (thumb ? "?r=thumb" : ""), {
      headers: this.authHeaders(), signal,
    });
    if (!res.ok) throw new Error(`Failed to read image (${res.status})`);
    return res.blob();
  }

  public copyBundle(projectId: string, roomId: string, bundle: string) {
    return this.requestJson<string>("POST", `/api/projects/${encodeURIComponent(projectId)}/bundles/copy`, { roomId, bundle });
  }

  public pasteBundle(projectId: string, roomId: string, bundle: string, token: string) {
    return this.requestJson<void>("POST", `/api/projects/${encodeURIComponent(projectId)}/bundles/paste`, { roomId, bundle, token });
  }

  public async fetchDocumentImage(projectId: string, ref: string, src: string, signal: AbortSignal, bundled = false) {
    const id = encodeURIComponent(bundled ? ref : ref.replace(/^linked_/, ""));
    const route = `/api/projects/${encodeURIComponent(projectId)}/${bundled ? "bundles" : "linked"}/${id}/images/${encodeURIComponent(src)}`;
    const response = await fetch(this.baseUrl + route, { headers: this.authHeaders(), signal });
    if (!response.ok || !response.headers.get("content-type")?.startsWith("image/")) {
      throw new Error("Document image unavailable");
    }
    return response.blob();
  }

  public async fetchDocumentText(projectId: string, ref: string, signal?: AbortSignal): Promise<string> {
    const route = ref.startsWith("files/")
      ? `documents/${encodeURIComponent(ref)}`
      : `linked/${encodeURIComponent(ref.replace(/^linked_/, ""))}/raw`;
    const res = await fetch(`${this.baseUrl}/api/projects/${encodeURIComponent(projectId)}/${route}`, {
      headers: this.authHeaders(),
      signal,
    });
    if (!res.ok) throw new Error(`Failed to read document (${res.status})`);
    return res.text();
  }

  public connectActivity(onUpdate: (update: ActivityUpdate) => void) {
    const url = this.baseUrl.replace(/^http/, "ws") + "/ws/activity?token=" + encodeURIComponent(this.token);
    let socket: WebSocket;
    let retry: ReturnType<typeof setTimeout> | undefined;
    let stopped = false;
    let subscription = "[]";
    const connect = () => {
      socket = new WebSocket(url);
      socket.onopen = () => { if (!stopped) socket.send(subscription); };
      socket.onmessage = (event) => {
        if (stopped) return;
        let update: ActivityUpdate;
        try { update = JSON.parse(String(event.data)); } catch { return; }
        onUpdate(update);
      };
      socket.onclose = () => { if (!stopped) retry = setTimeout(connect, 1500); };
    };
    connect();
    return {
      watch(tabs: ActivityTarget[]) {
        const next = JSON.stringify(tabs.map(({projectId,roomId}) => ({projectId,roomId})));
        if (subscription === next) return;
        subscription = next;
        if (socket.readyState === WebSocket.OPEN) socket.send(subscription);
      },
      close() {
        stopped = true;
        clearTimeout(retry);
        socket.close();
      },
    };
  }

  /** Opens a live WebSocket subscription to a project room with automatic viewport reporting. */
  public connectRoomWs(
    projectId: string,
    clientId: string,
    onEvent: (event: RoomEvent) => void,
  ): {
    sendViewport: (viewport: ClientViewportState) => void;
    close: () => void;
  } {
    const wsUrl =
      this.baseUrl.replace(/^http/, "ws") +
      `/ws?projectId=${encodeURIComponent(projectId)}&token=${encodeURIComponent(
        this.token,
      )}&clientId=${encodeURIComponent(clientId)}`;
    let ws: WebSocket | null = null;
    let closed = false;
    let reconnectTimer: ReturnType<typeof setTimeout> | null = null;

    let latestViewport: ClientViewportState | null = null;
    const sendViewport = (viewport: ClientViewportState) => {
      latestViewport = viewport;
      if (ws?.readyState === WebSocket.OPEN) {
        ws.send(JSON.stringify({ type: "viewport.update", viewport }));
      }
    };
    const connect = () => {
      if (closed) return;
      ws = new WebSocket(wsUrl);
      ws.onopen = () => { if (latestViewport) sendViewport(latestViewport); };
      ws.onmessage = (ev) => {
        if (closed) return;
        try {
          const event = JSON.parse(String(ev.data)) as RoomEvent;
          // A closed room cannot be resumed, even if the same project reopens.
          if (event.type === "room.closed") closed = true;
          onEvent(event);
        } catch {
          // Ignore malformed frames.
        }
      };
      ws.onclose = () => {
        if (!closed) {
          reconnectTimer = setTimeout(connect, 1500);
        }
      };
    };
    connect();

    return {
      sendViewport,
      close: () => {
        closed = true;
        if (reconnectTimer) clearTimeout(reconnectTimer);
        ws?.close();
        ws = null;
      },
    };
  }
}
