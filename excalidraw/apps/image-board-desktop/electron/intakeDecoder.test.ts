import { expect, it, vi } from "vitest";
import { nativeImage } from "electron";
import { createElectronRenditionGenerator } from "./intakeDecoder";

vi.mock("electron", () => ({ nativeImage: { createFromPath: vi.fn() } }));

it("scales a thumbnail crop inwards, even when the original is below the resize threshold", async () => {
  const region = {
    getSize: () => ({ width: 149, height: 90 }),
    resize: () => ({ toPNG: () => Buffer.from("visible") }),
  };
  const image = {
    isEmpty: () => false,
    getSize: () => ({ width: 960, height: 600 }),
    crop: vi.fn(() => region),
  };
  vi.mocked(nativeImage.createFromPath).mockReturnValue(image as unknown as Electron.NativeImage);
  const render = createElectronRenditionGenerator();
  const input = { sourcePath: "image.png", mimeType: "image/png", maxDimension: 2048 };
  const crop = { x: 1.5, y: 4, width: 50, height: 30, naturalWidth: 320, naturalHeight: 200 };
  expect(await render({ ...input, crop })).toMatchObject({ buffer: Buffer.from("visible") });
  expect(image.crop).toHaveBeenCalledWith({ x: 5, y: 12, width: 149, height: 90 });
  expect(await render({ ...input, crop: { ...crop, x: 319 } })).toBeNull();
  expect(image.crop).toHaveBeenCalledTimes(1);
});
