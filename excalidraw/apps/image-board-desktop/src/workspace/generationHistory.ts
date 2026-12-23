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
  const today = new Date();
  const yesterday = new Date(today);
  yesterday.setDate(today.getDate() - 1);
  return Array.from(batches.values()).flatMap(batch => batch.map((record, index): CanvasMaterialItem => {
      const item = byFile.get(record.fileId);
      const date = new Date(timestamp(record));
      const day = date.toDateString() === today.toDateString() ? "今天" : date.toDateString() === yesterday.toDateString() ? "昨天" : date.toLocaleDateString("zh-CN");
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
        meta: [batch.length > 1 && `${index + 1}/${batch.length}`, timestamp(record) && `${day} ${date.toLocaleTimeString("zh-CN", { timeStyle: "short" })}`, record.model, !item && "未在画布中"].filter(Boolean).join(" · "),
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
