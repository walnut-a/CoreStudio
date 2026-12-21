import { expect, it } from "vitest";
import type { ExcalidrawElement } from "@excalidraw/element/types";
import type { AppState, BinaryFiles } from "@excalidraw/excalidraw/types";
import type { ImageRecordMap } from "../shared/projectTypes";
import {
  planImageRenditions,
  takeImageRenditionBatch,
} from "./imageRenditionPolicy";

const image = (id: string, width = 800, x = 0) =>
  ({
    id,
    type: "image",
    fileId: id,
    x,
    y: 0,
    width,
    height: width,
    angle: 0,
    isDeleted: false,
  } as ExcalidrawElement);
const records = (ids: string[]) =>
  Object.fromEntries(
    ids.map((fileId) => [
      fileId,
      {
        fileId,
        width: 4000,
        height: 3000,
        assetPath: `${fileId}.jpg`,
        mimeType: "image/jpeg",
      },
    ]),
  ) as ImageRecordMap;
const state = (zoom = 1) =>
  ({
    width: 1000,
    height: 800,
    scrollX: 0,
    scrollY: 0,
    zoom: { value: zoom },
    selectedElementIds: {},
  } as AppState);
const plan = (elements: ExcalidrawElement[], overrides = {}) =>
  planImageRenditions({
    elements,
    appState: state(),
    imageRecords: records(elements.map((e: any) => e.fileId)),
    loadedPreviewFileIds: new Set<string>(),
    loadedOriginalFileIds: new Set<string>(),
    devicePixelRatio: 1,
    ...overrides,
  });

it("reserves an affordable original for the zoomed focus despite retained undo pixels", () => {
  const result = plan(
    [image("focus"), { ...image("history"), isDeleted: true }],
    {
      appState: state(2.35),
      loadedOriginalFileIds: new Set(["history"]),
      memoryBudgetBytes: 80 * 1024 * 1024,
    },
  );
  expect(result.desired.get("focus")).toBe("original");
  expect(result.estimatedBytes).toBeGreaterThan(80 * 1024 * 1024);
});

it("schedules thumbnails for missing live files at overview zoom while skipping missing deleted files", () => {
  const result = plan(
    [
      image("loaded", 400, 0),
      image("missing-visible", 400, 100),
      image("missing-offscreen", 400, 12_000),
      { ...image("missing-deleted", 400, 100), isDeleted: true },
    ],
    {
      appState: state(0.2),
      files: {
        loaded: {
          id: "loaded",
          mimeType: "image/jpeg",
          dataURL: "data:image/jpeg;base64,ok",
          created: 1,
        },
      } as unknown as BinaryFiles,
    },
  );
  expect(result.requests).toEqual([
    { fileId: "missing-visible", rendition: "thumbnail" },
    { fileId: "missing-offscreen", rendition: "thumbnail" },
  ]);
  expect(result.desired.has("missing-deleted")).toBe(false);
});

it("batches up to 20 thumbnail loads together while keeping preview/original batches at 2", () => {
  const ids = Array.from({ length: 25 }, (_, index) => `img-${index}`);
  const recs = records(ids);
  const thumbBatch = takeImageRenditionBatch(
    ids.map((fileId) => ({ fileId, rendition: "thumbnail" as const })),
    recs,
  );
  expect(thumbBatch).toHaveLength(20);
  const previewBatch = takeImageRenditionBatch(
    ids.map((fileId) => ({ fileId, rendition: "preview" as const })),
    recs,
  );
  expect(previewBatch).toHaveLength(2);
});

it("requests original for a missing cropped image whose record stored stale display dimensions", () => {
  const cropped = {
    ...image("legacy-crop", 160, 0),
    crop: {
      x: 100,
      y: 100,
      width: 300,
      height: 300,
      naturalWidth: 1440,
      naturalHeight: 1440,
    },
  } as ExcalidrawElement;
  const result = planImageRenditions({
    elements: [cropped],
    appState: state(0.2),
    files: {} as BinaryFiles,
    imageRecords: {
      "legacy-crop": {
        fileId: "legacy-crop",
        width: 771,
        height: 771,
        assetPath: "assets/legacy-crop.png",
        mimeType: "image/png",
        sourceType: "imported",
        createdAt: "2026-01-01T00:00:00.000Z",
      },
    } as ImageRecordMap,
    loadedPreviewFileIds: new Set(),
    loadedOriginalFileIds: new Set(),
    devicePixelRatio: 1,
  });
  expect(result.desired.get("legacy-crop")).toBe("original");
  expect(result.requests).toEqual([
    { fileId: "legacy-crop", rendition: "original" },
  ]);
});

it("does not let 700 far-offscreen images starve visible previews or eagerly hydrate far-offscreen thumbnails", () => {
  const elements: ExcalidrawElement[] = [image("visible-hero", 400, 100)];
  for (let i = 0; i < 700; i++) {
    elements.push(image(`far-${i}`, 300, 50_000 + i * 400));
  }
  const result = plan(elements, {
    appState: state(1),
    files: {} as BinaryFiles,
    memoryBudgetBytes: 192 * 1024 * 1024,
  });
  expect(result.desired.get("visible-hero")).toBe("preview");
  expect(result.requests).toEqual([
    { fileId: "visible-hero", rendition: "preview" },
  ]);
});
