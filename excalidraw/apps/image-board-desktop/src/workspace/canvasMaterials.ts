import { cardOf } from "../../kernel/cards";
import type { ImageRecordMap, SceneElement } from "../client/types";
import type { CanvasMaterialItem } from "./MaterialsBrowser";

export interface MaterialList {
  records: ImageRecordMap;
  items: CanvasMaterialItem[];
}

// Canvas elements can mutate in place. Compare their material fields with the
// committed rows, not with old element objects or the scene revision number.
export function collectCanvasMaterials(
  elements: readonly SceneElement[], records: ImageRecordMap, previous?: MaterialList,
): MaterialList {
  const items: CanvasMaterialItem[] = [];
  const seen = new Set<string>();
  for (const el of elements) {
    if (el.isDeleted) continue;
    const old = previous?.items[items.length];
    if (el.type === "image" && typeof el.fileId === "string") {
      const id = el.fileId;
      if (seen.has(id)) continue;
      seen.add(id);
      const rec = records[id];
      const aspectRatio = rec && rec.width > 0 && rec.height > 0
        ? rec.width / rec.height
        : el.width > 0 && el.height > 0 ? el.width / el.height : undefined;
      // Record updates replace the map entry; a move only changes the scene.
      if (old?.kind === "image" && old.elementId === el.id && old.fileId === id &&
          old.aspectRatio === aspectRatio && previous?.records[id] === rec) {
        items.push(old);
        continue;
      }
      const prompt = rec?.prompt?.trim().replace(/\s+/g, " ");
      const title = rec?.fileName?.trim() || (prompt
        ? prompt.length > 32 ? `${prompt.slice(0, 32)}…` : prompt
        : `图片 ${id.slice(0, 6)}`);
      items.push({
        id: `img:${id}`, elementId: el.id, fileId: id, kind: "image", title,
        sourceType: rec?.sourceType === "generated" ? "generated" : "imported",
        meta: rec ? `${Math.round(rec.width)} × ${Math.round(rec.height)} px` : "Image",
        revision: rec?.contentHash ?? rec?.assetPath, aspectRatio,
      });
    } else if (el.type === "embeddable") {
      const card = cardOf(el);
      if (!card) continue;
      const row = {
        ...card, id: `${card.kind}:${el.id}`, elementId: el.id,
        meta: card.kind === "html" ? "HTML 演示" : card.attachment ? "项目附件" : "文档",
      };
      items.push(old?.id === row.id && old.title === row.title && old.meta === row.meta &&
        old.assetRef === row.assetRef && old.markdown === row.markdown &&
        old.documentBundle === row.documentBundle ? old : row);
    }
  }
  const unchanged = previous && items.length === previous.items.length &&
    items.every((item, i) => item === previous.items[i]);
  return { records, items: unchanged ? previous.items : items };
}
