import { afterEach, expect, it, vi } from "vitest";
import { baseElement, htmlCard, noteCard } from "../../kernel/cards";
import type { KernelHttpClient } from "../client/kernelClient";
import { renderProjectCover } from "./projectCover";

const draw = vi.hoisted(() => vi.fn());
vi.mock("@excalidraw/excalidraw", () => ({ exportScene: draw }));

afterEach(() => {
  vi.unstubAllGlobals();
  vi.resetAllMocks();
});

it("封面按整张画布等比居中，保留绘图、裁切与图文位置，网页和笔记只导出标题", async () => {
  const page = htmlCard({ name: "效果.html", assetRef: "internal.html", size: 123, sha256: "a" });
  const note = noteCard("不要导出正文", "小结");
  const shape = baseElement("rectangle", -90, 60, 120, 100);
  const crop = { x: 0, y: 20, width: 200, height: 80, naturalWidth: 200, naturalHeight: 100 };
  const image = baseElement("image", 210, 320, 200, 80, { fileId: "same", crop });
  const elements = [page, note, shape, image, { ...image, id: "extra", x: 480 },
    { ...image, isDeleted: true, fileId: "deleted" }];
  const original = JSON.stringify(elements);
  const fetchAssetBlob = vi.fn().mockResolvedValue({ blob: new Blob(), mimeType: "image/png" });
  const client = { fetchAssetBlob } as unknown as KernelHttpClient;
  vi.stubGlobal("URL", class extends URL {
    static createObjectURL = vi.fn(() => "blob:test");
    static revokeObjectURL = vi.fn();
  });
  const output = new Blob();
  draw.mockResolvedValue(output);
  const input = { client, projectId: "open" };
  expect(await renderProjectCover({ elements, background: "#abc123" }, input, document, new AbortController().signal))
    .toBe(output);
  expect(fetchAssetBlob).toHaveBeenCalledTimes(1);
  expect(fetchAssetBlob.mock.calls[0].slice(0, 3)).toEqual(["open", "same", "thumb"]);
  const { type, data, config } = draw.mock.calls[0][0];
  expect(type).toBe("png");
  expect(config).toMatchObject({
    fit: "contain", position: "center", width: 640, height: 346, canvasBackgroundColor: "#abc123", embedScene: false,
  });
  expect(data.elements).toContainEqual(shape);
  expect(data.elements).toContainEqual(image);
  expect(data.files.same.dataURL).toEqual("blob:test");
  expect(JSON.stringify(data.elements)).toContain("效果.html");
  expect(data.elements.find((el: { type: string }) => el.type === "text").fontSize).toBeGreaterThan(48);
  expect(JSON.stringify(data.elements)).not.toMatch(/internal.html|不要导出正文|corestudio-|deleted/);
  expect(URL.revokeObjectURL).toHaveBeenCalledWith("blob:test");
  expect(JSON.stringify(elements)).toBe(original);
});

it("图片很多时优先用大图的缩略图，保留小图和读取失败的图片位置", async () => {
  const elements = Array.from({ length: 55 }, (_, i) => baseElement("image", i * 20, 10, 20, 10 + i, {
    fileId: "id" + i,
  }));
  const fetchAssetBlob = vi.fn().mockRejectedValue(new Error("文件不可用"));
  const client = { fetchAssetBlob } as unknown as KernelHttpClient;
  await renderProjectCover({ elements, background: "white" }, { client, projectId: "p" }, document, new AbortController().signal);
  expect(fetchAssetBlob).toHaveBeenCalledTimes(48);
  expect(fetchAssetBlob.mock.calls[0][1]).toBe("id54");
  const rendered = draw.mock.calls[0][0].data.elements;
  expect(rendered).toHaveLength(55);
  expect(rendered[0]).toMatchObject({ type: "rectangle", x: 0, y: 10, height: 10 });
  expect(rendered[54]).toMatchObject({ type: "rectangle", x: 1080, y: 10, height: 64 });
});
