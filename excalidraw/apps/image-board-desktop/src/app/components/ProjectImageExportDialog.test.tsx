import { Blob as NodeBlob } from "node:buffer";
import { describe, expect, it, vi } from "vitest";
import { Excalidraw } from "@excalidraw/excalidraw/index";
import { act, render } from "@excalidraw/excalidraw/tests/test-utils";
import { API } from "@excalidraw/excalidraw/tests/helpers/api";
import { ImageExportDialog } from "@excalidraw/excalidraw/components/ImageExportDialog";
import type { ExportedElements } from "@excalidraw/excalidraw/data";
import { exportScene } from "@excalidraw/excalidraw/scene/export";
import ProjectImageExportDialog from "./ProjectImageExportDialog";

vi.mock("@excalidraw/excalidraw/components/ImageExportDialog", () => ({
  ImageExportDialog: vi.fn(() => null),
}));
vi.mock("@excalidraw/excalidraw/scene/export", async (original) => ({
  ...(await original<typeof import("@excalidraw/excalidraw/scene/export")>()),
  exportScene: vi.fn(),
}));
vi.mock("@excalidraw/excalidraw/clipboard", async (original) => ({
  ...(await original<typeof import("@excalidraw/excalidraw/clipboard")>()),
  copyBlobToClipboardAsPng: vi.fn(async (blob) => {
    await blob;
  }),
}));

describe("桌面图片导出", () => {
  it.each(["frame", "untitled", "selection", "clipboard"] as const)(
    "按目标取名并沿用 Frame 裁切策略（%s）",
    async (target) => {
      const save = vi.fn();
      const onError = vi.fn();
      await render(
        <Excalidraw
          name="项目"
          UIOptions={{ canvasActions: { saveAsImage: false } }}
        >
          <ProjectImageExportDialog
            prepareFiles={async (_, files) => files}
            save={save}
            onError={onError}
          />
        </Excalidraw>,
      );
      act(() =>
        window.h.app.api.updateScene({
          appState: { openDialog: { name: "imageExport" } },
        }),
      );
      const dialog = vi.mocked(ImageExportDialog).mock.lastCall![0];
      const frame = {
        ...API.createElement({ type: "frame" }),
        name: target === "untitled" ? "" : "装配图",
      };
      const selected = [
        API.createElement({ type: "rectangle" }),
      ] as unknown as ExportedElements;
      const exportingFrame = target === "selection" ? null : frame;
      const type = target === "clipboard" ? "clipboard" : "png";
      const png = new NodeBlob(["png"]) as Blob;
      const canvas = window.h.app.ownerDocument.createElement("canvas");
      canvas.toBlob = (callback) => callback(png);
      vi.mocked(exportScene).mockResolvedValue(type === "png" ? png : canvas);
      await dialog.onExportImage(type, selected, { exportingFrame });
      expect(onError).not.toHaveBeenCalled();
      expect(exportScene).toHaveBeenLastCalledWith(
        expect.objectContaining({
          config: expect.objectContaining({
            exportingFrame,
            frames: expect.objectContaining({
              name: false,
              outline: false,
              clip: true,
            }),
          }),
        }),
      );
      if (target === "clipboard") expect(save).not.toHaveBeenCalled();
      else
        expect(save).toHaveBeenCalledWith(
          expect.objectContaining({
            name: target === "frame" ? "装配图" : "项目",
          }),
        );
    },
  );
});
