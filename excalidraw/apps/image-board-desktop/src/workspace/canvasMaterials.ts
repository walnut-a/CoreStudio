import { copy } from "../ui/copy";
import type { SceneItem } from "../../kernel/sceneModel";
import type { ImageRecordMap } from "../client/types";
import type { CanvasMaterialItem } from "./MaterialsBrowser";

export interface MaterialList {
  records: ImageRecordMap;
  items: CanvasMaterialItem[];
}

// Canvas elements can mutate in place. Compare their material fields with the
// committed rows, not with old element objects or the scene revision number.
export function collectCanvasMaterials(
  elements: readonly SceneItem[], records: ImageRecordMap, previous?: MaterialList,
): MaterialList {
  const items: CanvasMaterialItem[] = [];
  const seen = new Set<string>();
  for (const el of elements) {
    const old = previous?.items[items.length];
    if (el.kind === "image") {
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
        : `${copy.workbench.image} ${id.slice(0, 6)}`);
      items.push({
        id: `img:${id}`, elementId: el.id, fileId: id, kind: "image", title,
        sourceType: rec?.sourceType === "generated" ? "generated" : "imported",
        meta: rec ? `${Math.round(rec.width)} × ${Math.round(rec.height)} px` : "Image",
        revision: rec?.contentHash ?? rec?.assetPath, aspectRatio,
      });
    } else {
      const card = el;
      const row = {
        kind: card.kind, title: card.title, assetRef: card.assetRef,
        markdown: card.markdown, documentBundle: card.documentBundle, attachment: card.attachment,
        id: `${card.kind}:${el.id}`, elementId: el.id,
        meta: card.kind === "html" ? copy.workbench.presentation : card.attachment ? copy.assetLibrary.attachment : copy.workspace.document,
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
