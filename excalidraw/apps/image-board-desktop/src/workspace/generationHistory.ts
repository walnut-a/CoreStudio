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
  return Object.values(records)
    .filter(record => record.sourceType === "generated")
    .sort((a, b) => timestamp(b) - timestamp(a))
    .map(record => {
      const item = byFile.get(record.fileId);
      const date = timestamp(record);
      return {
        id: `generation:${record.fileId}`,
        // Project assets may have no surviving element on the board.
        elementId: item?.elementId ?? "",
        kind: "image",
        sourceType: "generated",
        fileId: record.fileId,
        revision: item?.revision ?? record.contentHash,
        aspectRatio: record.height ? record.width / record.height : 1,
        title: record.prompt?.trim().replace(/\s+/g, " ") || item?.title || record.fileName || "AI 生成图片",
        meta: [date ? new Date(date).toLocaleString("zh-CN", { dateStyle: "short", timeStyle: "short" }) : "", record.model, !item && "未在画布中"].filter(Boolean).join(" · "),
      };
    });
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
