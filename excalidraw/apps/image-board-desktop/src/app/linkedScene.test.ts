import { it, expect } from "vitest";
import { newElementWith } from "@excalidraw/element";
import {
  defaultDirectoryRules,
  sourceIdFromLink,
  sourceKind,
  type LinkedFile,
  type LinkedDirectorySnapshot,
} from "../shared/linkedDirectories";
import {
  buildLinkedBatch,
  placeLinkedBatch,
  replaceLinkedElements,
  linkedPlacements,
} from "./linkedScene";
import { documentAssetFromLink } from "../shared/projectDocumentAsset";
const rootId = crypto.randomUUID();
const sample = (relative: string): LinkedFile => ({
  id: crypto.randomUUID(),
  relative,
  rootId,
  size: 10,
  kind: sourceKind(relative),
  modifiedAt: 123,
  revision: "r1",
  listed: true,
  pinned: true,
  status: "ready",
});
const folder = { rootId, relative: "" };
const doc = sample("方案.md");
const source: LinkedDirectorySnapshot = {
  roots: [
    {
      id: rootId,
      name: "接粉环",
      path: "/private/not-in-scene",
      rules: defaultDirectoryRules,
      linked: true,
      paused: false,
      status: "ready",
    },
  ],
  files: [
    doc,
    sample("结构/方案.html"),
    sample("结构/细节/俯视.svg"),
    sample("实拍/试装.png"),
    sample("实拍/正视.png"),
  ],
  folders: ["结构", "结构/细节", "实拍"].map((relative) => ({
    relative,
    rootId,
  })),
};
it("snapshots a folder drop once and lays out native folder frames with independent non-overlapping children", () => {
  const batch = buildLinkedBatch(
    source,
    [doc.id],
    [folder, { rootId, relative: "结构" }],
  );
  const added = placeLinkedBatch([], batch, { x: 200, y: 100 });
  const cards = added.filter((e) => e.type === "embeddable");
  const frames = added.filter((e) => e.type === "frame");
  expect(cards).toHaveLength(5);
  expect(frames.map((f) => f.name).sort()).toEqual(
    ["接粉环", "结构", "细节", "实拍"].sort(),
  );
  expect(
    frames.find((f) => f.name === "细节")?.customData?.sourceParentFrameId,
  ).toEqual(frames.find((f) => f.name === "结构")?.id);
  expect(JSON.stringify(added)).not.toContain("private");
  for (const list of [frames, cards]) {
    for (const [i, el] of list.entries()) {
      for (const b of list.slice(i + 1))
        expect(
          el.x + el.width <= b.x ||
            b.x + b.width <= el.x ||
            el.y + el.height <= b.y ||
            b.y + b.height <= el.y,
        ).toBe(true);
    }
  }
  for (const card of cards) {
    const frame = frames.find((f) => f.id === card.frameId)!;
    expect(card.x).toBeGreaterThan(frame.x);
    expect(card.y + card.height).toBeLessThan(frame.y + frame.height);
    expect(card.index! < frame.index!).toBe(true);
  }
  expect(added.map((e) => e.index)).toEqual(added.map((e) => e.index).sort());
});
it("adds multiple placements, then converts only a chosen live element without changing layout or annotations", () => {
  const batch = buildLinkedBatch(source, [doc.id], []);
  const first = placeLinkedBatch([], batch, { x: 0, y: 0 });
  const all = placeLinkedBatch(first, batch, { x: 0, y: 0 });
  const a = all[0],
    b = all[1];
  expect(a.id).not.toEqual(b.id);
  expect(a.x !== b.x || a.y !== b.y).toBe(true);
  expect(linkedPlacements(all).get(doc.id)).toEqual([a.id, b.id]);
  const asset = "files/" + crypto.randomUUID() + "/方案.md";
  const updated = replaceLinkedElements(
    all,
    new Map([
      [a.id, { sourceId: doc.id, result: { kind: "document", asset } }],
    ]),
  );
  expect(updated[0]).toMatchObject({
    id: a.id,
    x: a.x,
    y: a.y,
    width: a.width,
    height: a.height,
  });
  expect(documentAssetFromLink(updated[0].link)).toBe(asset);
  expect(updated[1]).toBe(b);
  expect(sourceIdFromLink(updated[1].link)).toBe(doc.id);
  const locked = newElementWith(b, { locked: true });
  expect(
    replaceLinkedElements(
      [locked],
      new Map([
        [b.id, { sourceId: doc.id, result: { kind: "document", asset } }],
      ]),
    )[0],
  ).toBe(locked);
});
it("converts a referenced image to a project image with the same id, frame and index", () => {
  const pic = source.files[3];
  const all = placeLinkedBatch([], buildLinkedBatch(source, [], [folder]), {
    x: 0,
    y: 0,
  });
  const el = all.find((e) => sourceIdFromLink(e.link) === pic.id)!;
  const next = replaceLinkedElements(
    all,
    new Map([
      [el.id, { sourceId: pic.id, result: { kind: "image", fileId: "new" } }],
    ]),
  );
  expect(next.find((e) => e.id === el.id)).toMatchObject({
    id: el.id,
    type: "image",
    link: null,
    fileId: "new",
    frameId: el.frameId,
    index: el.index,
    width: el.width,
    height: el.height,
  });
  const changed = newElementWith(el, { link: "https://other.invalid/" });
  expect(
    replaceLinkedElements(
      [changed],
      new Map([
        [el.id, { sourceId: pic.id, result: { kind: "image", fileId: "new" } }],
      ]),
    )[0],
  ).toBe(changed);
});

it("keeps a readable frame for a parent that contains only child folders", () => {
  const batch = buildLinkedBatch(
    { ...source, files: source.files.slice(1) },
    [],
    [folder],
  );
  const frames = placeLinkedBatch([], batch, { x: 0, y: 0 }).filter(
    (e) => e.type === "frame",
  );
  const parent = frames.find((f) => f.name === "接粉环")!;
  expect(parent.width).toBeGreaterThan(160);
  expect(parent.height).toBeGreaterThan(90);
});

it("preserves original image aspect ratio when placing collected copies", () => {
  const pic = source.files[0];
  const batch = buildLinkedBatch(source, [pic.id], []);
  const placed = placeLinkedBatch(
    [],
    batch,
    { x: 100, y: 100 },
    undefined,
    true,
    new Map([[pic.id, { kind: "image", fileId: "portrait", width: 1080, height: 1920 }]]),
  );
  expect(placed).toHaveLength(1);
  expect(placed[0]).toMatchObject({
    type: "image",
    fileId: "portrait",
    width: 203,
    height: 360,
  });
});
