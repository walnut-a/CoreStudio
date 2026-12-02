import { expect, it, vi } from "vitest";
import type { ExcalidrawElement } from "@excalidraw/element/types";
import type { BinaryFiles } from "@excalidraw/excalidraw/types";
import type { DesktopProjectBundle } from "../shared/desktopBridgeTypes";
import { createProjectClipboardRendererActions } from "./projectClipboardController";

it("仅为实际导出元素读取去重的原图，保留编辑器缩略图", async () => {
  const project = { imageRecords: {} } as DesktopProjectBundle;
  const readProjectAssets = vi
    .fn()
    .mockResolvedValue([
      { fileId: "used", mimeType: "image/png", dataBase64: "T1JJRw==" },
    ]);
  const actions = createProjectClipboardRendererActions({
    getProject: () => project,
    readProjectAssets,
    getFallbackCreatedAt: () => 0,
  });
  const files = {
    used: { dataURL: "thumbnail" },
    other: { dataURL: "unused" },
  } as unknown as BinaryFiles;
  const elements = [
    { type: "image", fileId: "used" },
    { type: "image", fileId: "used" },
    { type: "image", fileId: "other", isDeleted: true },
  ] as unknown as ExcalidrawElement[];
  const result = await actions.prepareImageExportFiles(elements, files);
  expect(readProjectAssets).toHaveBeenCalledWith(project, ["used"], "original");
  expect(result.used.dataURL).toBe("data:image/png;base64,T1JJRw==");
  expect(files.used.dataURL).toBe("thumbnail");
  readProjectAssets.mockResolvedValue([]);
  await expect(
    actions.prepareImageExportFiles(elements, files),
  ).rejects.toThrow("used");
});
