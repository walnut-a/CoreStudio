import { copy, DESKTOP_LANG_CODE } from "../ui/copy";
import type { ImageRecord, ImageRecordMap } from "../client/types";
import type { CanvasMaterialItem } from "./MaterialsBrowser";

export function referenceIds(record: ImageRecord) {
  const refs = new Set(record.referenceFileIds);
  if (record.parentFileId) refs.add(record.parentFileId);
  refs.delete(record.fileId);
  return [...refs];
}

function timestamp(record: ImageRecord) {
  return Date.parse(record.createdAt) || 0;
}

export function generationHistory(records: ImageRecordMap, items: CanvasMaterialItem[]): CanvasMaterialItem[] {
  const byFile = new Map(items.filter(item => item.fileId).map(item => [item.fileId, item]));
  const batches = new Map<string, ImageRecord[]>();
  const sorted = Object.values(records).filter(record => record.sourceType === "generated")
    .sort((a, b) => timestamp(b) - timestamp(a));
  for (const record of sorted) {
    const key = record.generationJobId ? `job:${record.generationJobId}` : `file:${record.fileId}`;
    const batch = batches.get(key) ?? [];
    batch.push(record);
    batches.set(key, batch);
  }
  if (!batches.size) return [];
  // Share formatters across rows, but use the current day and time zone for each build.
  const dayFormat = new Intl.DateTimeFormat(DESKTOP_LANG_CODE);
  const timeFormat = new Intl.DateTimeFormat(DESKTOP_LANG_CODE, { timeStyle: "short" });
  const now = new Date();
  const today = now.toDateString();
  now.setDate(now.getDate() - 1);
  const yesterday = now.toDateString();
  return Array.from(batches.values()).flatMap(batch => batch.map((record, index): CanvasMaterialItem => {
      const item = byFile.get(record.fileId);
      const created = timestamp(record);
      const date = new Date(created);
      const localDay = date.toDateString();
      const day = localDay === today ? copy.assetLibrary.today : localDay === yesterday ? copy.assetLibrary.yesterday : dayFormat.format(date);
      return {
        id: `generation:${record.fileId}`,
        // Project assets may have no surviving element on the board.
        elementId: item?.elementId ?? "",
        kind: "image",
        sourceType: "generated",
        fileId: record.fileId,
        revision: item?.revision ?? record.contentHash,
        aspectRatio: record.height ? record.width / record.height : 1,
        title: record.prompt?.trim().replace(/\s+/g, " ") || item?.title || record.fileName || copy.workspace.generatedImages,
        meta: [batch.length > 1 && `${index + 1}/${batch.length}`, created && `${day} ${timeFormat.format(date)}`, record.model, !item && copy.assetLibrary.notOnCanvas].filter(Boolean).join(" · "),
      };
    }));
}

// Traverse in both directions independently; following siblings would include
// unrelated experiments that merely share a reference image.
export function generationLineage(records: ImageRecordMap, current: ImageRecord) {
  const children = new Map<string, string[]>();
  for (const record of Object.values(records)) {
    for (const id of referenceIds(record)) {
      const list = children.get(id) ?? [];
      list.push(record.fileId);
      children.set(id, list);
    }
  }
  function walk(next: (record: ImageRecord) => string[]) {
    const seen = new Set([current.fileId]);
    const queue = [{ record: current, depth: 0 }];
    for (let i = 0; i < queue.length; i++) {
      const { record, depth } = queue[i]!;
      for (const id of next(record)) {
        if (seen.has(id) || !Object.hasOwn(records, id)) continue;
        seen.add(id);
        queue.push({ record: records[id]!, depth: depth + 1 });
      }
    }
    return queue.slice(1);
  }
  const ancestors = walk(referenceIds).sort((a, b) => b.depth - a.depth || timestamp(a.record) - timestamp(b.record));
  const descendants = walk(record => children.get(record.fileId) ?? [])
    .sort((a, b) => a.depth - b.depth || timestamp(a.record) - timestamp(b.record));
  return { ancestors, descendants };
}
