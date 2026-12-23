import type { FileId } from "@excalidraw/element/types";
import type {
  BinaryFileData,
  DataURL,
  ExcalidrawImperativeAPI,
} from "@excalidraw/excalidraw/types";
import type { KernelHttpClient } from "../client/kernelClient";
import { MAX_THUMBS } from "../../thumbnailBatch";
import type {
  AssetRendition,
  ImageRecord,
  ImageRecordMap,
  SceneElement,
} from "../client/types";

const RANK: Record<AssetRendition, number> = {
  thumb: 0,
  preview: 1,
  original: 2,
};

const CONCURRENCY = 6;

function recordRevision(rec: ImageRecord): string {
  return `${rec.assetPath}|${rec.contentHash ?? ""}|${rec.width}x${rec.height}|${rec.mimeType}`;
}

function desiredRenditionForElement(
  el: SceneElement,
  zoom: number,
  dpr: number,
  inViewport: boolean,
): AssetRendition {
  const crop = el.crop as { naturalWidth?: number; naturalHeight?: number } | null | undefined;
  if (crop && crop.naturalWidth && crop.naturalHeight) {
    const cropMax = Math.max(crop.naturalWidth, crop.naturalHeight);
    if (cropMax === 320) return "thumb";
    if (cropMax === 1280) return "preview";
    return "original";
  }
  if (!inViewport) return "thumb";
  const screenEdge = Math.max(el.width || 0, el.height || 0) * zoom * dpr;
  if (screenEdge <= 320) return "thumb";
  if (screenEdge <= 1280) return "preview";
  return "original";
}

interface Request {
  fileId: string;
  rendition: AssetRendition;
  revision: string;
  priority: number;
  key: string;
  hash: string | null;
  single: boolean;
}

interface LoadedEntry {
  requested: AssetRendition;
  rendition: AssetRendition;
  revision: string;
  objectUrl: string | null;
}

/**
 * Pure binary 3-tier adaptive image loader (zero Base64 IPC bloat).
 * Streams raw image Blobs from Kernel HTTP (`/api/projects/:id/assets/:fileId?r=...`),
 * wraps raster images in Object URLs (revoked cleanly on replace/dispose),
 * and upgrades zoomed viewport images atomically via `api.replaceFiles`.
 */
export class BinaryImageLoader {
  private readonly loaded = new Map<string, LoadedEntry>();
  private readonly failedUntil = new Map<string, number>();
  private readonly inflight = new Set<string>();
  private queue: Request[] = [];
  private pending = new Map<string, BinaryFileData>();
  private batchTimer?: ReturnType<typeof setTimeout>;
  private wanted = new Map<string, { rendition: AssetRendition; priority: number }>();
  private running?: Promise<void>;
  private abortController = new AbortController();
  private disposed = false;
  private batchUnavailable = false;
  private scheduleTimer: ReturnType<typeof setTimeout> | null = null;

  constructor(
    private readonly client: KernelHttpClient,
    private readonly projectId: string,
    private readonly getApi: () => ExcalidrawImperativeAPI | null,
    private readonly getRecords: () => ImageRecordMap,
    private readonly roomId?: string,
  ) {}

  public schedule(delayMs = 40): void {
    if (this.disposed) return;
    if (this.scheduleTimer) return;
    this.scheduleTimer = setTimeout(() => {
      this.scheduleTimer = null;
      void this.sync();
    }, delayMs);
  }

  public async sync(): Promise<void> {
    if (this.disposed) return;
    const api = this.getApi();
    if (!api) return;
    // A direct sync already measures the latest viewport and records.
    if (this.scheduleTimer !== null) {
      clearTimeout(this.scheduleTimer);
      this.scheduleTimer = null;
    }
    const records = this.getRecords();
    const elements = api.getSceneElements() as readonly SceneElement[];
    const appState = api.getAppState();
    const zoom = appState.zoom?.value || 1;
    const dpr = Math.max(1, Math.min(2, window.devicePixelRatio || 1));

    const viewLeft = -(appState.scrollX || 0);
    const viewTop = -(appState.scrollY || 0);
    const viewRight = viewLeft + (appState.width || 1280) / zoom;
    const viewBottom = viewTop + (appState.height || 800) / zoom;
    const padX = (viewRight - viewLeft) * 0.5;
    const padY = (viewBottom - viewTop) * 0.5;

    const desiredByFileId = new Map<
      string,
      { rendition: AssetRendition; priority: number }
    >();

    for (const el of elements) {
      if (el.isDeleted || el.type !== "image" || typeof el.fileId !== "string") {
        continue;
      }
      const rec = records[el.fileId];
      if (!rec) continue;

      const elRight = (el.x || 0) + (el.width || 0);
      const elBottom = (el.y || 0) + (el.height || 0);
      const inViewport =
        elRight >= viewLeft &&
        (el.x || 0) <= viewRight &&
        elBottom >= viewTop &&
        (el.y || 0) <= viewBottom;
      const inBuffer =
        !inViewport &&
        elRight >= viewLeft - padX &&
        (el.x || 0) <= viewRight + padX &&
        elBottom >= viewTop - padY &&
        (el.y || 0) <= viewBottom + padY;

      // Do not fetch distant files. Only revisit them to release a large rendition.
      const loaded = this.loaded.get(el.fileId);
      if (!inViewport && !inBuffer && (!loaded || loaded.requested === "thumb")) continue;
      const target = desiredRenditionForElement(el, zoom, dpr, inViewport);
      const priority = inViewport ? 0 : inBuffer ? 1 : 2;
      const prev = desiredByFileId.get(el.fileId);
      if (
        !prev ||
        RANK[target] > RANK[prev.rendition] ||
        priority < prev.priority
      ) {
        desiredByFileId.set(el.fileId, {
          rendition:
            prev && RANK[prev.rendition] > RANK[target]
              ? prev.rendition
              : target,
          priority: prev ? Math.min(prev.priority, priority) : priority,
        });
      }
    }

    const now = Date.now();
    this.wanted = desiredByFileId;
    const queue: Request[] = [];

    for (const [fileId, { rendition, priority }] of desiredByFileId.entries()) {
      const rec = records[fileId];
      if (!rec) continue;
      const rev = recordRevision(rec);
      const cur = this.loaded.get(fileId);
      if (cur && cur.revision === rev &&
          (cur.requested === rendition ||
           (RANK[cur.requested] < RANK[rendition] && RANK[cur.rendition] >= RANK[rendition]))) {
        continue;
      }
      const key = `${fileId}:${rendition}:${rev}`;
      if (this.inflight.has(key)) continue;
      const retryAt = this.failedUntil.get(key);
      if (retryAt && retryAt > now) continue;
      const single = rendition !== "thumb" || !this.roomId || this.batchUnavailable ||
        rec.mimeType === "image/svg+xml" || Math.max(rec.width, rec.height) <= 320 ||
        !/^[a-zA-Z0-9_-]{1,128}$/.test(fileId) || (!!rec.contentHash && !/^[a-f\d]{64}$/i.test(rec.contentHash));
      queue.push({ fileId, rendition, revision: rev, priority, key, hash: rec.contentHash ?? null, single });
    }

    // Sort: viewport first, then buffer, then offscreen; thumbnails before high-res upgrades
    const dense = queue.length > MAX_THUMBS * 4;
    queue.sort((a, b) => {
      if (a.priority !== b.priority) return a.priority - b.priority;
      const rank = RANK[a.rendition] - RANK[b.rendition];
      if (rank) return rank;
      if (a.single !== b.single) return a.single ? 1 : -1;
      // Canonicalize dense reads within each priority, never across the viewport boundary.
      return dense && !a.single ? (a.fileId < b.fileId ? -1 : 1) : 0;
    });

    // Replace stale queued work rather than starting another pool on every scroll.
    this.queue = queue.reverse();
    if (this.running) return this.running;
    if (!queue.length) return;
    const batched = this.batchSize() > 0;
    this.running = Promise.all(Array.from({ length: batched ? 2 : CONCURRENCY }, () => this.drain(batched)))
      .finally(() => { this.running = undefined; this.publish(); }).then(() => {});
    return this.running;
  }

  // replaceFiles copies the file map and re-renders the scene once per call.
  private publish() {
    clearTimeout(this.batchTimer);
    this.batchTimer = undefined;
    if (this.pending.size && !this.disposed) this.getApi()?.replaceFiles([...this.pending.values()]);
    this.pending.clear();
  }

  private batchSize() {
    if (this.batchUnavailable || this.queue.length <= CONCURRENCY) return 0;
    const end = this.queue.length - 1;
    let n = 0;
    while (n <= end && n < MAX_THUMBS && !this.queue[end - n].single &&
      this.queue[end - n].priority === this.queue[end].priority) n++;
    return n > CONCURRENCY ? n : 0;
  }

  private async drain(batched: boolean) {
    const signal = this.abortController.signal;
    while (this.queue.length && !this.disposed) {
      const size = batched ? this.batchSize() : 0;
      const slots = batched ? 3 : 1;
      const items = this.queue.splice(-(size || slots)).reverse();
      for (const item of items) this.inflight.add(item.key);
      try {
        if (!size) {
          await Promise.all(items.map(item => this.load(item)));
          continue;
        }
        let results;
        try {
          results = await this.client.fetchThumbnails(this.projectId, this.roomId!,
            items.map(item => [item.fileId, item.hash]), signal);
        } catch (error) {
          if (signal.aborted) return;
          if (error instanceof Error && error.name === "ThumbnailAccessError") {
            this.queue = [];
            return;
          }
          // Older kernels do not expose the endpoint. Don't probe again in this room.
          this.batchUnavailable = true;
        }
        if (signal.aborted) return;
        const firstBatch = !this.loaded.size;
        const retry: Request[] = [];
        for (const [i, item] of items.entries()) {
          const result = results?.[i];
          if (result) await this.load(item, result);
          else retry.push(item);
        }
        // An entire batch is already coalesced. Don't delay the first visible
        // files by another frame; later batches still share the 16 ms timer.
        if (firstBatch && this.pending.size) this.publish();
        // Keep partial retries bounded without splitting the next batch.
        for (let i = 0; i < retry.length && !signal.aborted; i += slots) {
          await Promise.all(retry.slice(i, i + slots).filter(item => this.isCurrent(item)).map(item => this.load(item)));
        }
      } finally {
        for (const item of items) this.inflight.delete(item.key);
      }
    }
  }

  private isCurrent(item: Request) {
    const record = this.getRecords()[item.fileId];
    return !this.disposed && record && recordRevision(record) === item.revision &&
      this.wanted.get(item.fileId)?.rendition === item.rendition;
  }

  private async load(item: Request, ready?: Awaited<ReturnType<KernelHttpClient["fetchAssetBlob"]>>) {
      const signal = this.abortController.signal;
      try {
        const { blob, mimeType, actualRendition } = ready ??
          await this.client.fetchAssetBlob(
            this.projectId,
            item.fileId,
            item.rendition,
            signal,
          );
        if (this.disposed || signal.aborted) return;

        let dataURL: DataURL;
        let objectUrl: string | null = null;
        if (mimeType === "image/svg+xml") {
          const svgText = await blob.text();
          dataURL = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(
            svgText,
          )}` as DataURL;
        } else {
          objectUrl = URL.createObjectURL(blob);
          dataURL = objectUrl as DataURL;
        }

        if (!this.getApi() || !this.isCurrent(item)) {
          if (objectUrl) URL.revokeObjectURL(objectUrl);
          return;
        }

        const prevEntry = this.loaded.get(item.fileId);
        this.loaded.set(item.fileId, {
          requested: item.rendition,
          rendition: actualRendition,
          revision: item.revision,
          objectUrl,
        });

        const fileData: BinaryFileData = {
          id: item.fileId as FileId,
          mimeType: mimeType as BinaryFileData["mimeType"],
          dataURL,
          created: Date.now(),
        };
        this.pending.set(item.fileId, fileData);
        this.batchTimer ??= setTimeout(() => this.publish(), 16);

        // Revoke previous Object URL after swap settles
        if (prevEntry?.objectUrl && prevEntry.objectUrl !== objectUrl) {
          const oldUrl = prevEntry.objectUrl;
          setTimeout(() => URL.revokeObjectURL(oldUrl), 3000);
        }
      } catch {
        if (!this.disposed && !signal.aborted) {
          this.failedUntil.set(item.key, Date.now() + 8000);
        }
      }
  }

  public dispose(): void {
    this.disposed = true;
    if (this.scheduleTimer) {
      clearTimeout(this.scheduleTimer);
      this.scheduleTimer = null;
    }
    this.abortController.abort();
    clearTimeout(this.batchTimer);
    this.pending.clear();
    for (const entry of this.loaded.values()) {
      if (entry.objectUrl) {
        URL.revokeObjectURL(entry.objectUrl);
      }
    }
    this.loaded.clear();
    this.queue = [];
    this.wanted.clear();
    this.inflight.clear();
    this.failedUntil.clear();
  }
}
