import { expect, it } from "vitest";
import { htmlCard } from "../../kernel/cards";
import { arrangeMaterials, layoutBatch, labelBounds } from "./materialLayout";

const viewport = { width: 922, height: 812 };
const cards = (n: number) =>
  Array.from({ length: n }, (_, i) => ({
    ...htmlCard({ name: "page", assetRef: "page.html", size: 12, sha256: "a" }),
    id: "p" + i,
    x: 100 + 752 * i,
    y: 80,
    width: 720,
    height: 480,
  }));

it.each([1, 2, 3, 12, 60])("按画布比例放置 %i 份演示，不改原件", (n) => {
  const pages = cards(n);
  const result = layoutBatch(pages, viewport);
  expect(pages).toEqual(
    expect.arrayContaining(
      pages.map((page, i) => expect.objectContaining({ id: page.id, x: 100 + 752 * i, y: 80 })),
    ),
  );
  expect(result[0]).toEqual({ x: 0, y: 0 });
  const rows = new Set(result.map((p) => p.y));
  if (n <= 3) expect(rows.size).toBe(1);
  if (n === 12) expect(rows.size).toBe(3);
  if (n === 60) expect(rows.size).toBeGreaterThanOrEqual(5);
  const w = Math.max(...result.map((p) => p.x)) + 720;
  const h = Math.max(...result.map((p) => p.y)) + 480;
  const zoom = Math.min((viewport.width - 48) / w, (viewport.height - 160) / h, 1);
  if (n === 12) expect(zoom * 720).toBeGreaterThan(200);
  if (n === 60) expect(zoom * 720).toBeGreaterThan(80);
  result.forEach((p, i) => {
    if (i) expect(p.y > result[i - 1].y || p.x > result[i - 1].x).toBe(true);
    for (const q of result.slice(0, i)) {
      expect(p.x >= q.x + 720 + 32 || (p.y - q.y - 480) * zoom >= 27).toBe(true);
    }
  });
});

it("高低不一的文档不重叠，窄画布换行更早", () => {
  const items = cards(12).map((e, i) => ({ ...e, width: i % 2 ? 640 : 300, height: i % 3 ? 400 : 900 }));
  const placements = layoutBatch(items, { width: 440, height: 920 });
  placements.forEach((p, i) => {
    for (const [j, q] of placements.slice(0, i).entries()) {
      expect(p.x >= q.x + items[j].width + 32 || p.y >= q.y + items[j].height + 32).toBe(true);
    }
  });
  const grid = (width: number) => new Set(layoutBatch(cards(12), { width, height: 820 }).map((p) => p.y)).size;
  expect(grid(430)).toBeGreaterThan(grid(1260));
});

it("只整理选中的独立素材，保持内容、层序与未选中的对象", () => {
  const original = cards(13);
  const ids = original.slice(0, 12).map((p) => p.id);
  const sorted = arrangeMaterials(original, ids, viewport, "grid");
  expect(sorted.map((p) => p.id)).toEqual(original.map((p) => p.id));
  expect(sorted[0]).toBe(original[0]);
  expect(sorted[12]).toBe(original[12]);
  expect(sorted[5]).toMatchObject({ x: 852, link: original[5].link, customData: original[5].customData });
  expect(sorted[5].y).toBeGreaterThan(80);
  expect(original[5].y).toBe(80);
  expect(arrangeMaterials(sorted, ids, viewport, "grid")).toBe(sorted);
  const vertical = arrangeMaterials(original, ids, viewport, "column");
  expect(vertical[1].x).toBe(100);
  expect(arrangeMaterials(vertical, ids, viewport, "row")[11].x).toBe(original[11].x);
  for (const constraint of [{ locked: true }, { groupIds: ["g"] }, { frameId: "f" }, { isDeleted: true }]) {
    expect(() =>
      arrangeMaterials([{ ...original[0], ...constraint }, ...original.slice(1)], ids, viewport, "grid"),
    ).toThrow();
  }
});

it("标题限制在当前网页的可见宽度内，缩到极小时让出点击区域", () => {
  expect(labelBounds(216, 15, 922)).toBeNull();
  expect(labelBounds(884, 200, 922)).toBeNull();
  expect(labelBounds(270, 74, 922)).toMatchObject({ left: 270, maxWidth: 74 });
  expect(labelBounds(-50, 160, 922)?.maxWidth).toBeLessThanOrEqual(102);
  expect(labelBounds(100, 790, 922)).toEqual({ left: 100, maxWidth: 280 });
});
