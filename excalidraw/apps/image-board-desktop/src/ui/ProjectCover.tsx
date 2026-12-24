import React, { useEffect, useState } from "react";
import type { AssetThumbProps } from "../workspace/AssetThumb";

type Cover = { blobs: Blob[]; signature: string; pinned: boolean; time: number };
type Input = Pick<AssetThumbProps, "client" | "projectId">;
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
const pending = new Map<string, symbol>();
export const coverKey = (path: string, id: string) => JSON.stringify([path, id]);
async function read(key: string): Promise<Cover | undefined> {
  return result((await store()).transaction("covers").objectStore("covers").get(key));
}
export async function forgetCover(key: string) {
  pending.delete(key);
  await result((await store()).transaction("covers", "readwrite").objectStore("covers").delete(key));
  updates.dispatchEvent(new Event(key));
}
export async function saveCover(key: string, input: Input, files: { fileId: string; revision?: string }[], pinned = false) {
  const signature = JSON.stringify(files);
  const cached = await read(key);
  if (!pinned && (cached?.pinned || cached?.signature === signature)) return;
  const token = Symbol();
  pending.set(key, token);
  try {
    const blobs = await Promise.all(files.map(async file => {
      const { blob, actualRendition } = await input.client.fetchAssetBlob(input.projectId, file.fileId, "thumb");
      if (actualRendition !== "thumb" || blob.size > 1024 * 1024) throw new Error("无法读取封面缩略图");
      return blob;
    }));
    const db = await store();
    if (pending.get(key) !== token) return;
    const records = db.transaction("covers", "readwrite").objectStore("covers");
    const done = new Promise<void>((resolve, reject) => {
      records.transaction.oncomplete = () => resolve();
      records.transaction.onabort = () => reject(records.transaction.error);
    });
    if (files.length) records.put({ blobs, signature, pinned, time: Date.now() }, key);
    else records.delete(key);
    const keys = records.index("time").getAllKeys();
    keys.onsuccess = () => keys.result.slice(0, -64).forEach(old => records.delete(old));
    await done;
    updates.dispatchEvent(new Event(key));
  } finally {
    if (pending.get(key) === token) pending.delete(key);
  }
}

export function ProjectCover({ cacheKey, fallback, compact }: { cacheKey: string; fallback: React.ReactNode; compact?: boolean }) {
  const [urls, setUrls] = useState<string[]>([]);
  useEffect(() => {
    let version = 0;
    let active: string[] = [];
    const release = () => active.forEach(url => URL.revokeObjectURL(url));
    const refresh = () => {
      const ticket = ++version;
      void read(cacheKey).then(record => {
        if (ticket !== version) return;
        release();
        active = record?.blobs.slice(0, compact ? 2 : 3).map(blob => URL.createObjectURL(blob)) ?? [];
        setUrls(active);
      }).catch(() => {});
    };
    refresh();
    updates.addEventListener(cacheKey, refresh);
    return () => { version++; release(); updates.removeEventListener(cacheKey, refresh); };
  }, [cacheKey, compact]);
  if (compact && urls[0]) return (
    <span className="project-nav__cover" aria-hidden="true">
      {urls[1] && <img src={urls[1]} alt="" draggable={false} />}
      <img src={urls[0]} alt="" draggable={false} />
    </span>
  );
  return urls.length ? <span className="welcome-project-cover" aria-hidden="true">
    {urls.map(url => <span key={url} className="v2-thumb"><img src={url} loading="lazy" alt="" /></span>)}
  </span> : <>{fallback}</>;
}
