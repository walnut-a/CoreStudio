import { expect, it } from "vitest";
import { baseElement, htmlCard, noteCard } from "./cards";
import { readItems, applyLayout } from "./sceneModel";
import { createEmptyScene, diffScene } from "./sceneCodec";

const html = () => htmlCard({ name: "页面", assetRef: "a.html", sha256: "abc", size: 123 });

it("only patches specified placements, preserving unknown data, order and tombstones", () => {
  const page = { ...html(), extension: { future: 1 }, index: "a1" };
  const other = baseElement("future", 0, 0, 1, 1);
  const removed = { ...noteCard("gone"), isDeleted: true };
  const original = [other, page, removed];
  const items = readItems(original);
  expect(items).toHaveLength(1);
  expect(items[0]).toMatchObject({ kind: "html", size: 123, title: "页面", assetRef: "a.html" });
  const moved = applyLayout(original, [{ ...items[0], x: 50, height: 100 }]);
  expect(moved[0]).toBe(other);
  expect(moved[2]).toBe(removed);
  expect(moved[1]).toMatchObject({
    id: page.id,
    x: 50,
    height: 100,
    version: 2,
    extension: page.extension,
    index: "a1",
    customData: page.customData,
  });
  expect(page.x).toBe(0);
  expect(applyLayout(original, items)).toBe(original);
  const doc = createEmptyScene();
  expect(diffScene({ ...doc, elements: original }, { ...doc, elements: moved })).toEqual({
    upsert: [moved[1]],
    remove: [],
  });
  expect(() => applyLayout(moved, items)).toThrow();
});

it("rejects invalid, stale, locked or connected edits atomically", () => {
  const a = html(),
    b = html();
  const [first, second] = readItems([a, b]);
  const move = { ...first, x: 45 };
  for (const invalid of [{ id: "unknown" }, { x: NaN }, { height: 0 }, { revision: "stale" }, { id: a.id }]) {
    expect(() => applyLayout([a, b], [move, { ...second, ...invalid }])).toThrow();
  }
  for (const flags of [
    { locked: true },
    { isDeleted: true },
    { groupIds: ["g"] },
    { frameId: "f" },
    { angle: 1 },
    { boundElements: [{ id: "a" }] },
    { containerId: "a" },
    { type: "rectangle" },
  ]) {
    const changed = { ...b, ...flags };
    expect(() => applyLayout([a, changed], [move, { ...second, y: 2 }])).toThrow();
  }
  expect(a.x).toBe(0);
});
