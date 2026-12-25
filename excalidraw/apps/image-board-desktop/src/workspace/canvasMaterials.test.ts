import { readItems } from "../../kernel/sceneModel";
import { expect, it } from "vitest";
import { NOTE_LINK } from "../../kernel/cards";
import type { ImageRecordMap, SceneElement } from "../client/types";
import { collectCanvasMaterials as collect, type MaterialList } from "./canvasMaterials";

const collectCanvasMaterials = (elements: SceneElement[], records: ImageRecordMap, previous?: MaterialList) =>
  collect(readItems(elements), records, previous);

const image = (id: string, fileId = id): SceneElement => ({
  type: "image", id, fileId, x: 0, y: 0, width: 40, height: 20,
});
const records: ImageRecordMap = {
  a: { fileId: "a", width: 200, height: 200, mimeType: "image/png", assetPath: "assets/a.png",
    createdAt: "", sourceType: "generated", prompt: "  白色\n  台灯 " },
};

it("reuses the list on movement, but updates the first live instance and file order", () => {
  const a = image("a"), copy = image("copy", "a"), b = image("b");
  const first = collectCanvasMaterials([a, copy, b], records);
  expect(first.items.map(item => item.elementId)).toEqual(["a", "b"]);
  expect(first.items[0]).toMatchObject({ title: "白色 台灯", aspectRatio: 1, sourceType: "generated" });
  a.x = 50;
  a.width = 100;
  const moved = collectCanvasMaterials([a, copy, b], records, first);
  expect(moved.items).toBe(first.items);
  a.isDeleted = true;
  const next = collectCanvasMaterials([a, copy, b], records, moved);
  expect(next.items.map(item => item.elementId)).toEqual(["copy", "b"]);
  expect(next.items[1]).toBe(first.items[1]);
  expect(collectCanvasMaterials([b, copy], records, next).items.map(item => item.fileId)).toEqual(["b", "a"]);
});

it("invalidates fallback dimensions, record updates and edited note content", () => {
  const a = image("a"), b = image("b");
  const note = { ...image("note"), type: "embeddable", link: NOTE_LINK, customData: { markdown: "# A" } };
  const els = [a, b, note];
  const first = collectCanvasMaterials(els, records);
  note.y = 120;
  expect(collectCanvasMaterials(els, records, first).items).toBe(first.items);
  note.customData.markdown = "# A\nnew text";
  b.height = 10;
  const updated = collectCanvasMaterials(els, { a: { ...records.a, fileName: "a.png", contentHash: "rev" } }, first);
  expect(updated.items).toMatchObject([
    { title: "a.png", revision: "rev" }, { aspectRatio: 4 }, { title: "A", markdown: "# A\nnew text" },
  ]);
  expect(collectCanvasMaterials([], {}, updated).items).toEqual([]);
});
