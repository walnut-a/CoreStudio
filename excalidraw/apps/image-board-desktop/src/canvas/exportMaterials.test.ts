import { expect, it } from "vitest";
import { getNonDeletedElements, newElement } from "@excalidraw/element";
import type { ExcalidrawElement } from "@excalidraw/element/types";
import { prepareElementsForExport } from "@excalidraw/excalidraw/data";
import { htmlCard, noteCard } from "../../kernel/cards";
import { exportMaterials } from "./exportMaterials";

it("网页和文档在静态导出中仅保留原尺寸和标题，选区与源文件都不变", () => {
  const page = htmlCard({ name: "支架.html", size: 123, sha256: "a", assetRef: "internal.html" });
  const note = noteCard("不要导出正文", "评审记录");
  const shape = newElement({ type: "rectangle", x: 300, y: 0, width: 100, height: 50 });
  const scene = getNonDeletedElements([page, note, shape] as unknown as ExcalidrawElement[]);
  const original = JSON.stringify(scene);
  const projected = exportMaterials(scene);
  expect(projected).toHaveLength(5);
  expect(projected.at(-1)).toBe(shape);
  expect(projected[0]).toMatchObject({ id: page.id, type: "rectangle", width: 720, height: 480, link: null });
  const { exportedElements } = prepareElementsForExport(
    projected,
    { selectedElementIds: { [page.id]: true } },
    true,
  );
  expect(exportedElements).toHaveLength(2);
  expect(exportedElements[1]).toMatchObject({
    type: "text",
    containerId: page.id,
    text: expect.stringContaining("支架.html"),
  });
  expect(projected[3]).toMatchObject({
    type: "text",
    containerId: note.id,
    text: expect.stringContaining("评审记录"),
  });
  expect(JSON.stringify(projected)).not.toMatch(/internal.html|corestudio-|不要导出正文/);
  expect(JSON.stringify(scene)).toBe(original);
  expect(exportMaterials([shape])).toEqual([shape]);
});

it("不把旧网页缺省的内部素材键当成标题", () => {
  const page = htmlCard({ name: "", assetRef: "7".repeat(64) + ".html", size: 12, sha256: "a" });
  const scene = getNonDeletedElements([page] as unknown as ExcalidrawElement[]);
  const projected = exportMaterials(scene);
  expect(JSON.stringify(projected)).not.toContain("7".repeat(64));
  expect(projected[1]).toMatchObject({ type: "text", text: expect.stringContaining("HTML") });
});
