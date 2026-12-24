import { useEffect, useMemo, useReducer, type RefObject } from "react";
import type { LinkedFileEntry, LinkedMetadata, LinkedRoot } from "../../kernel/types";
import type { KernelHttpClient } from "../client/kernelClient";
import { DESKTOP_LANG_CODE, formatFileSize } from "../ui/copy";

// Keep the cache local to this browser and project. Rows can be recycled while a batch is in flight.
export function useLinkedMetadata(
  client: KernelHttpClient, projectId: string, files: LinkedFileEntry[], scroll: RefObject<HTMLDivElement | null>,
) {
  const cache = useMemo(() => new Map<string, LinkedMetadata>(), [client, projectId]);
  const [, refresh] = useReducer(n => n + 1, 0);
  useEffect(() => {
    const win = scroll.current?.ownerDocument.defaultView;
    if (!win) return;
    const pending = files.filter(file => file.kind !== "text" && cache.get(file.id)?.revision !== file.revision);
    if (!pending.length) return;
    let cancelled = false;
    const load = async () => {
      for (let i = 0; !cancelled && i < pending.length; i += 48) {
        const batch = pending.slice(i, i + 48);
        const result = await client.getLinkedMetadata(projectId, batch.map(file => file.id));
        if (cancelled) return;
        for (const item of result) {
          cache.delete(item.id);
          cache.set(item.id, item);
          if (cache.size > 512) cache.delete(cache.keys().next().value!);
        }
        refresh();
      }
    };
    const timer = win.setTimeout(() => {
      // Metadata is optional. Keep the original filenames if the kernel is unavailable.
      void load().catch(() => {});
    }, 45);
    return () => { cancelled = true; win.clearTimeout(timer); };
  }, [client, projectId, files, cache, scroll]);

  return (file: LinkedFileEntry) => {
    const item = cache.get(file.id);
    return item?.revision === file.revision ? item : undefined;
  };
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
