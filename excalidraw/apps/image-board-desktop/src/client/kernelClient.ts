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
  RoomEvent,
  SceneElement,
} from "./types";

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

  private async requestJson<T>(
    method: string,
    path: string,
    body?: unknown,
  ): Promise<T> {
    const res = await fetch(`${this.baseUrl}${path}`, {
      method,
      headers: this.authHeaders(
        body !== undefined ? { "Content-Type": "application/json" } : {},
      ),
      ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
    });
    const json = (await res.json()) as {
      ok: boolean;
      data?: T;
      error?: { code?: string; message?: string };
    };
    if (!res.ok || !json.ok) {
      throw new Error(json.error?.message || `Request failed (${res.status})`);
    }
    return json.data as T;
  }

  public listProjects(): Promise<{ projects: ProjectSummary[] }> {
    return this.requestJson("GET", "/api/projects");
  }

  public openProject(projectPath: string): Promise<ProjectSnapshotPayload> {
    return this.requestJson("POST", "/api/projects/open", { projectPath });
  }

  public createProject(
    projectPath: string,
    name?: string,
  ): Promise<ProjectSnapshotPayload> {
    return this.requestJson("POST", "/api/projects/create", { projectPath, name });
  }

  public closeProject(projectId: string): Promise<{ closed: boolean }> {
    return this.requestJson(
      "POST",
      `/api/projects/${encodeURIComponent(projectId)}/close`,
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
    input: {
      elements: SceneElement[];
      appState?: Record<string, unknown>;
      origin?: string;
    },
  ): Promise<{ seq: number }> {
    return this.requestJson(
      "PUT",
      `/api/projects/${encodeURIComponent(projectId)}/scene`,
      input,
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

  public getLinkedDirectories(
    projectId: string,
  ): Promise<LinkedDirectorySnapshot> {
    return this.requestJson(
      "GET",
      `/api/projects/${encodeURIComponent(projectId)}/linked`,
    );
  }

  public linkDirectory(
    projectId: string,
    dirPath: string,
  ): Promise<{ root: unknown; added: boolean }> {
    return this.requestJson(
      "POST",
      `/api/projects/${encodeURIComponent(projectId)}/linked`,
      { dirPath },
    );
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

  public placeLinkedFile(
    projectId: string,
    fileId: string,
  ): Promise<{ elementId: string; fileId?: string; name: string }> {
    return this.requestJson(
      "POST",
      `/api/projects/${encodeURIComponent(projectId)}/linked/${encodeURIComponent(
        fileId,
      )}/place`,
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
  ): Promise<{ reachable: boolean; status?: number; message: string }> {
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

  /** Fetches raw binary image stream (no Base64 JSON!) with actual rendition header. */
  public async fetchAssetBlob(
    projectId: string,
    fileId: string,
    rendition: AssetRendition,
    signal?: AbortSignal,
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
    const blob = await res.blob();
    const rawR = res.headers.get("x-corestudio-rendition");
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

  /** Builds a direct sandboxed HTML presentation iframe URL (token passed in query for iframe src). */
  public presentationUrl(projectId: string, assetRef: string): string {
    return `${this.baseUrl}/api/projects/${encodeURIComponent(
      projectId,
    )}/presentations/${encodeURIComponent(assetRef)}?token=${encodeURIComponent(
      this.token,
    )}`;
  }

  /** Builds a direct URL for previewing a linked file (HTML sandboxed, images/markdown raw). */
  public linkedFileRawUrl(projectId: string, fileId: string): string {
    return `${this.baseUrl}/api/projects/${encodeURIComponent(
      projectId,
    )}/linked/${encodeURIComponent(fileId)}/raw?token=${encodeURIComponent(
      this.token,
    )}`;
  }

  public async fetchLinkedText(projectId: string, fileId: string): Promise<string> {
    const res = await fetch(
      `${this.baseUrl}/api/projects/${encodeURIComponent(
        projectId,
      )}/linked/${encodeURIComponent(fileId)}/raw`,
      { headers: this.authHeaders() },
    );
    if (!res.ok) throw new Error(`Failed to read linked file (${res.status})`);
    return res.text();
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

    const connect = () => {
      if (closed) return;
      ws = new WebSocket(wsUrl);
      ws.onmessage = (ev) => {
        try {
          onEvent(JSON.parse(String(ev.data)) as RoomEvent);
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
      sendViewport: (viewport) => {
        if (ws && ws.readyState === WebSocket.OPEN) {
          ws.send(JSON.stringify({ type: "viewport.update", viewport }));
        }
      },
      close: () => {
        closed = true;
        if (reconnectTimer) clearTimeout(reconnectTimer);
        ws?.close();
        ws = null;
      },
    };
  }
}
