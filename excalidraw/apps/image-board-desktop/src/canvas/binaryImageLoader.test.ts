import { afterEach, describe, expect, it, vi } from "vitest";
import type { ExcalidrawImperativeAPI } from "@excalidraw/excalidraw/types";
import { BinaryImageLoader } from "./binaryImageLoader";
import type { KernelHttpClient } from "../client/kernelClient";
import type { AssetRendition, ImageRecordMap } from "../client/types";

describe("BinaryImageLoader (Excalidraw file-replacement & binary stream contract)", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("streams binary thumb -> preview -> original via replaceFiles and revokes ObjectURLs on dispose", async () => {
    const createUrl = vi
      .spyOn(URL, "createObjectURL")
      .mockImplementation(() => `blob:mock-${Math.random().toString(36).slice(2, 8)}`);
    const revokeUrl = vi.spyOn(URL, "revokeObjectURL").mockImplementation(() => {});

    const fetchAssetBlob = vi.fn(
      async (_projectId: string, _fileId: string, rendition: AssetRendition) => ({
        blob: new Blob([new Uint8Array([137, 80, 78, 71])], { type: "image/png" }),
        mimeType: "image/png",
        actualRendition: rendition,
      }),
    );
    const client = { fetchAssetBlob } as unknown as KernelHttpClient;

    let zoom = 0.5;
    const files: Record<string, { id: string; dataURL: string; mimeType: string }> = {};
    const replaceFiles = vi.fn(
      (list: Array<{ id: string; dataURL: string; mimeType: string }>) => {
        for (const f of list) files[f.id] = f;
      },
    );
    const api = {
      getSceneElements: () => [
        {
          id: "el-1",
          type: "image",
          fileId: "file-1",
          x: 0,
          y: 0,
          width: 400,
          height: 300,
          isDeleted: false,
        },
      ],
      getAppState: () => ({
        scrollX: 0,
        scrollY: 0,
        zoom: { value: zoom },
        width: 1280,
        height: 800,
      }),
      getFiles: () => files,
      replaceFiles,
    } as any;

    const records: ImageRecordMap = {
      "file-1": {
        fileId: "file-1",
        fileName: "kettle.png",
        mimeType: "image/png",
        width: 2000,
        height: 1500,
        assetPath: "assets/kettle.png",
        createdAt: new Date().toISOString(),
      },
    };

    const loader = new BinaryImageLoader(client, "proj-1", () => api, () => records);

    // Low zoom: 400 * 0.5 = 200px <= 320 -> thumb
    await loader.sync();
    expect(fetchAssetBlob).toHaveBeenCalledWith(
      "proj-1",
      "file-1",
      "thumb",
      expect.any(AbortSignal),
    );
    expect(replaceFiles).toHaveBeenCalledTimes(1);
    expect(files["file-1"].dataURL).toMatch(/^blob:mock-/);

    // High zoom: 400 * 4 = 1600px > 1280 -> original
    zoom = 4;
    await loader.sync();
    expect(fetchAssetBlob).toHaveBeenCalledWith(
      "proj-1",
      "file-1",
      "original",
      expect.any(AbortSignal),
    );
    expect(replaceFiles).toHaveBeenCalledTimes(2);
    expect(createUrl).toHaveBeenCalledTimes(2);

    zoom = 0.5;
    await loader.sync();
    expect(fetchAssetBlob.mock.calls.map(call => call[2])).toEqual(["thumb", "original", "thumb"]);
    await loader.sync();
    expect(replaceFiles).toHaveBeenCalledTimes(3);

    // Dispose revokes the active ObjectURL cleanly
    loader.dispose();
    expect(revokeUrl).toHaveBeenCalledTimes(1);
  });
  it("consumes the startup timer when the restored viewport arrives first", async () => {
    vi.useFakeTimers();
    const getSceneElements = vi.fn(() => []);
    const api = { getSceneElements, getAppState: () => ({}) };
    const loader = new BinaryImageLoader({} as KernelHttpClient, "p", () => api as unknown as ExcalidrawImperativeAPI, () => ({}));
    try {
      loader.schedule(20);
      await loader.sync();
      vi.advanceTimersByTime(50);
      expect(getSceneElements).toHaveBeenCalledTimes(1);
      loader.schedule(40);
      vi.advanceTimersByTime(40);
      expect(getSceneElements).toHaveBeenCalledTimes(2);
    } finally {
      loader.dispose();
      vi.useRealTimers();
    }
  });

  it.each(["partial", "offline", "pan", "dispose", "rejected"])("bounds thumbnail batches and handles %s", async scenario => {
    vi.spyOn(URL, "createObjectURL").mockImplementation(() => "blob:test");
    vi.spyOn(URL, "revokeObjectURL").mockImplementation(() => {});
    const elements = Array.from({ length: 120 }, (_, i) => ({
      fileId: String(119 - i), type: "image", x: 0, y: 0, width: 100, height: 100,
    }));
    const records: ImageRecordMap = Object.fromEntries(elements.map(({ fileId }) => [fileId, {
      fileId, assetPath: fileId, width: 800, height: 500, mimeType: "image/jpeg", createdAt: "",
    }]));
    const applied: string[] = [];
    const api = { getSceneElements: () => elements, getAppState: () => ({}),
      replaceFiles: (items: { id: string }[]) => applied.push(...items.map(f => f.id)) } as any;
    const thumb = { blob: new Blob(), mimeType: "image/jpeg", actualRendition: "thumb" };
    let active = 0, peak = 0;
    const fetchThumbnails = vi.fn(async (_p: string, _room: string, keys: [string, null][], _signal: AbortSignal) => {
      peak = Math.max(peak, active += 3);
      await Promise.resolve();
      active -= 3;
      if (scenario === "offline") throw Error("old kernel");
      if (scenario === "rejected") throw Object.assign(Error("stale room"), { name: "ThumbnailAccessError" });
      return keys.map(([id]) => id === "10" ? null : thumb);
    });
    const fetchAssetBlob = vi.fn(async (_p: string, _id: string) => {
      peak = Math.max(peak, ++active);
      await Promise.resolve();
      active--;
      return thumb;
    });
    const loader = new BinaryImageLoader({ fetchThumbnails, fetchAssetBlob } as unknown as KernelHttpClient,
      "project", () => api, () => records, "room");
    const work = loader.sync();
    if (scenario === "pan") {
      elements.forEach(el => { el.x = 50000; });
      await loader.sync();
    }
    if (scenario === "dispose") loader.dispose();
    await work;
    expect(peak).toBeLessThanOrEqual(6);
    expect(fetchThumbnails.mock.calls[0][1]).toBe("room");
    expect(fetchThumbnails.mock.calls[0][2].map(([id]) => id)).toEqual(Object.keys(records).sort().slice(0, 24));
    if (scenario === "partial" || scenario === "offline") {
      expect(applied.sort()).toEqual(Object.keys(records).sort());
      expect(fetchAssetBlob).toHaveBeenCalledTimes(scenario === "partial" ? 1 : 120);
      if (scenario === "partial") expect(fetchAssetBlob.mock.calls[0][1]).toBe("10");
    } else {
      expect(applied).toEqual([]);
      expect(fetchAssetBlob).not.toHaveBeenCalled();
    }
    loader.dispose();
    expect(fetchThumbnails.mock.calls[0][3].aborted).toBe(true);
  });

  it("skips distant images, coalesces overlapping passes and ignores stale fetches after a pan", async () => {
    vi.spyOn(URL, "createObjectURL").mockImplementation(() => "blob:test");
    vi.spyOn(URL, "revokeObjectURL").mockImplementation(() => {});
    const elements = Array.from({ length: 40 }, (_, i) => ({
      id: String(i), type: "image", fileId: String(i), x: i < 20 ? 0 : 5000, y: 0,
      width: 200, height: 200,
    }));
    const records: ImageRecordMap = Object.fromEntries(elements.map(el => [
      el.id, { fileId: el.id, width: 1600, height: 1600, assetPath: el.id, mimeType: "image/png", createdAt: "" },
    ]));
    let left = 0, running = 0, peak = 0;
    const applied: string[] = [];
    const api = {
      getSceneElements: () => elements,
      getAppState: () => ({ scrollX: -left, scrollY: 0, zoom: { value: 1 }, width: 1000, height: 720 }),
      replaceFiles: vi.fn((items: { id: string }[]) => applied.push(...items.map(item => item.id))),
    } as any;
    const fetchAssetBlob = vi.fn(async (_p: string, _id: string) => {
      peak = Math.max(++running, peak);
      await Promise.resolve();
      running--;
      return { blob: new Blob(), mimeType: "image/png", actualRendition: "thumb" };
    });
    const loader = new BinaryImageLoader({ fetchAssetBlob } as unknown as KernelHttpClient, "p", () => api, () => records);
    const first = loader.sync();
    const same = loader.sync();
    left = 5000;
    await Promise.all([first, same, loader.sync()]);
    expect(peak).toBeLessThanOrEqual(6);
    expect(applied).toHaveLength(20);
    expect(api.replaceFiles).toHaveBeenCalledTimes(1);
    expect(applied.every(id => Number(id) >= 20)).toBe(true);
    const requested = fetchAssetBlob.mock.calls.map(call => call[1]);
    expect(new Set(requested).size).toBe(requested.length);
    expect(requested.length).toBeLessThanOrEqual(26);
    loader.dispose();
  });
});
