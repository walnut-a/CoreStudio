import type { coverScene } from "../../kernel/workspace";
import { COVER_IMAGE_LIMITS, type KernelHttpClient } from "../client/kernelClient";

export type Cover = { blob: Blob; signature: string; pinned: boolean; time: number };
type Input = { client: KernelHttpClient; projectId: string };

let database: Promise<IDBDatabase> | undefined;
function store() {
  return database ??= new Promise<IDBDatabase>((resolve, reject) => {
    const request = indexedDB.open("corestudio-local-covers", 1);
    request.onupgradeneeded = () => request.result.createObjectStore("covers").createIndex("time", "time");
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}
function result<T>(request: IDBRequest<T>) {
  return new Promise<T>((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}
const updates = new EventTarget();
type Intent = "automatic" | "closing" | "manual";
const pending = new Map<string, { controller: AbortController; intent: Intent }>();

async function read(key: string): Promise<Cover | undefined> {
  const record = await result((await store()).transaction("covers").objectStore("covers").get(key));
  // Retain explicitly selected images from the previous cache, never its automatic mosaics.
  if (record?.pinned && record.blobs?.[0]) {
    let fileId = record.signature;
    try { fileId = JSON.parse(record.signature)[0]?.fileId ?? fileId; } catch { /* Already an ID. */ }
    return { blob: record.blobs[0], signature: fileId, pinned: true, time: record.time };
  }
  return record?.blob ? record : undefined;
}

async function update(
  key: string,
  intent: Intent,
  produce: (signal: AbortSignal) => Promise<(Cover & { fromKey?: string }) | null | undefined>,
) {
  const previous = pending.get(key);
  if (intent !== "manual" && previous && previous.intent !== "automatic") return;
  previous?.controller.abort();
  const controller = new AbortController();
  pending.set(key, { controller, intent });
  try {
    const cover = await produce(controller.signal);
    if (cover === undefined || controller.signal.aborted) return;
    const db = await store();
    if (controller.signal.aborted) return;
    const records = db.transaction("covers", "readwrite").objectStore("covers");
    const done = new Promise<void>((resolve, reject) => {
      records.transaction.oncomplete = () => resolve();
      records.transaction.onabort = () => reject(records.transaction.error);
    });
    if (cover) {
      const { fromKey, ...record } = cover;
      records.put(record, key);
      if (fromKey) records.delete(fromKey);
    } else records.delete(key);
    const keys = records.index("time").getAllKeys();
    keys.onsuccess = () => keys.result.slice(0, -64).forEach(old => records.delete(old));
    await done;
    updates.dispatchEvent(new Event(key));
  } finally {
    if (pending.get(key)?.controller === controller) pending.delete(key);
  }
}

export function forgetCover(key: string) {
  return update(key, "manual", async () => null);
}

export function pinCover(key: string, { client, projectId }: Input, fileId: string) {
  return update(key, "manual", async signal => {
    const { blob } = await client.fetchAssetBlob(projectId, fileId, "preview", signal, {
      maxBytes: 2 * 1024 * 1024, maxOriginalEdge: 1280,
    }).catch(error => {
      if (signal.aborted) throw error;
      return client.fetchAssetBlob(projectId, fileId, "thumb", signal, COVER_IMAGE_LIMITS);
    });
    return { blob, signature: fileId, pinned: true, time: Date.now() };
  });
}

export function refreshCover(
  key: string, input: Input, document: Document,
  { previousKey, reset, closing }: { previousKey?: string; reset?: boolean; closing?: boolean } = {},
) {
  const task = update(key, reset ? "manual" : closing ? "closing" : "automatic", async signal => {
    const cached = await read(key);
    if ((cached?.pinned && !reset) || signal.aborted) return;
    // Older desktop builds saved manual covers under a board key.
    if (!cached && previousKey && previousKey !== key) {
      const previous = await read(previousKey);
      if (previous?.pinned) return { ...previous, fromKey: previousKey, time: Date.now() };
    }
    const source = await input.client.workspace<ReturnType<typeof coverScene>>({
      action: "cover", projectId: input.projectId, token: reset ? undefined : cached?.signature,
    }, signal);
    if (!source) return cached ? null : undefined;
    if (!source.elements || signal.aborted) return;
    const { renderProjectCover } = await import("../canvas/projectCover");
    const blob = await renderProjectCover(source, input, document, signal);
    return { blob, signature: source.signature, pinned: false, time: Date.now() };
  });
  const view = document.defaultView;
  if (!closing || !view) return task;
  const active = pending.get(key);
  let timer: number;
  const deadline = new Promise<void>(resolve => {
    timer = view.setTimeout(() => {
      if (active?.intent === "closing" && pending.get(key) === active) {
        active.controller.abort();
        pending.delete(key);
      }
      resolve();
    }, 400);
  });
  return Promise.race([task, deadline]).finally(() => view.clearTimeout(timer));
}

export function watchCover(key: string, onChange: (cover?: Cover) => void) {
  let version = 0;
  const refresh = () => {
    const ticket = ++version;
    void read(key).then(record => {
      if (ticket === version) onChange(record);
    }).catch(() => {});
  };
  refresh();
  updates.addEventListener(key, refresh);
  return () => { version++; updates.removeEventListener(key, refresh); };
}
