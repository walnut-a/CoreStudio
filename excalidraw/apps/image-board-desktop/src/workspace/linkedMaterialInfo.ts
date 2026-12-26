import { useCallback, useEffect, useMemo, useReducer, useState, type RefObject } from "react";
import type { LinkedFileEntry, LinkedMetadata, LinkedRoot } from "../../kernel/types";
import type { KernelHttpClient } from "../client/kernelClient";
import { copy, DESKTOP_LANG_CODE, formatFileSize } from "../ui/copy";

// Browsing only reads visible rows. A search also reads document headings in
// the current scope, in cancellable batches, without opening a web page.
export function useLinkedMetadata(
  client: KernelHttpClient, projectId: string, scroll: RefObject<HTMLDivElement | null>,
  documents: LinkedFileEntry[] | null,
) {
  const cache = useMemo(() => new Map<string, LinkedMetadata>(), [client, projectId]);
  const [version, refresh] = useReducer(n => n + 1, 0);
  const [search, setSearch] = useState<"loading" | "failed" | null>(null);
  const capacity = 512 + (documents?.length ?? 0);
  const load = useCallback((files: LinkedFileEntry[], titles = false) => {
    const win = scroll.current?.ownerDocument.defaultView;
    if (!win) return;
    const pending = files.filter(file => file.kind !== "text" && cache.get(file.id)?.revision !== file.revision);
    if (!pending.length) return;
    if (titles) setSearch("loading");
    let cancelled = false;
    const read = async () => {
      for (let i = 0; i < pending.length; i += 48) {
        const batch = pending.slice(i, i + 48);
        const result = await client.getLinkedMetadata(projectId, batch.map(file => file.id));
        if (cancelled) return;
        for (const item of result) {
          cache.delete(item.id);
          cache.set(item.id, item);
          if (cache.size > capacity) cache.delete(cache.keys().next().value!);
        }
        if (result.length) refresh();
      }
      if (titles) setSearch(null);
    };
    const timer = win.setTimeout(() => {
      void read().catch(() => { if (!cancelled && titles) setSearch("failed"); });
    }, 45);
    return () => { cancelled = true; win.clearTimeout(timer); };
  }, [client, projectId, cache, scroll, capacity]);

  useEffect(() => {
    setSearch(null);
    // While searching keep all matches, even across many virtual windows.
    if (documents) return load(documents, true);
    while (cache.size > capacity) cache.delete(cache.keys().next().value!);
  }, [documents, load, cache, capacity]);

  const loadVisible = useCallback((files: LinkedFileEntry[]) =>
    load(documents ? files.filter(file => file.kind === "image") : files), [load, documents]);
  const metadataFor = useMemo(() => (file: LinkedFileEntry) => {
    const item = cache.get(file.id);
    return item?.revision === file.revision ? item : undefined;
  }, [cache, version]);
  return { loadVisible, metadataFor, search };
}

export function linkedScanHint(roots: LinkedRoot[]) {
  const depth = roots.find(r => r.scanLimits?.depth)?.scanLimits?.depth;
  const files = roots.find(r => r.scanLimits?.files)?.scanLimits?.files;
  const limits = [
    depth && copy.assetLibrary.scanDepth(depth),
    files && copy.assetLibrary.scanFiles(files.toLocaleString(DESKTOP_LANG_CODE)),
  ].filter((limit): limit is string => typeof limit === "string");
  if (limits.length) return copy.assetLibrary.scanHint(limits);
  if (roots.some(r => r.scanLimits?.unreadable)) return copy.assetLibrary.unreadable;
  return "";
}

export function linkedUnavailable(roots: LinkedRoot[]) {
  if (!roots.length || roots.some(r => !r.paused && r.status === "ready")) return "";
  if (roots.some(r => r.status === "missing")) return copy.assetLibrary.missingFolder;
  if (roots.some(r => r.status === "unbound")) return copy.assetLibrary.unboundFolder;
  return copy.assetLibrary.pausedFolder;
}

const dateFormats = new Map<string, Intl.DateTimeFormat>();
export function modifiedLabel(value: number, full = false) {
  const date = new Date(value);
  const now = new Date();
  const mode = full ? "full" : date.toDateString() === now.toDateString() ? "today"
    : date.getFullYear() === now.getFullYear() ? "month" : "year";
  const key = DESKTOP_LANG_CODE + mode;
  let format = dateFormats.get(key);
  if (!format) {
    format = new Intl.DateTimeFormat(DESKTOP_LANG_CODE, mode === "full"
      ? { dateStyle: "medium", timeStyle: "medium" }
      : mode === "today" ? { timeStyle: "short" }
      : { year: mode === "year" ? "numeric" : undefined, month: "short", day: "numeric" });
    dateFormats.set(key, format);
  }
  return format.format(date);
}

export function linkedMaterialInfo(
  file: LinkedFileEntry, info: LinkedMetadata | undefined, root: LinkedRoot | undefined, showFolder: boolean,
) {
  const folder = [root?.name, ...file.relative.split(/[\\/]/).slice(0, -1)].filter(Boolean).join("/");
  const path = [root?.path || root?.name, file.relative].filter(Boolean).join("/");
  const size = formatFileSize(file.size);
  const dimensions = info?.width && info.height ? `${info.width} × ${info.height}` : undefined;
  const summary = showFolder && folder ? folder : dimensions ?? modifiedLabel(file.modifiedAt);
  const detail = [info?.title, path, [dimensions, size, modifiedLabel(file.modifiedAt, true)].filter(Boolean).join(" · ")]
    .filter(Boolean).join("\n");
  return { name: info?.title || file.name, meta: `${summary} · ${size}`, detail };
}
