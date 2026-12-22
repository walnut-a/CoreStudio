import { nativeImage } from "electron";
import type { RenditionGenerator } from "../kernel/assetPipeline";

/**
 * Lightweight Electron thumbnail/preview generator plugged into CoreStudioKernel.
 * Generates bounded JPEG/PNG renditions so large 4K+ canvases render instantaneously.
 */
export const createElectronRenditionGenerator = (): RenditionGenerator => {
  return async ({ sourcePath, mimeType, maxDimension }) => {
    if (mimeType === "image/svg+xml" || mimeType === "image/gif") {
      return null;
    }
    const img = nativeImage.createFromPath(sourcePath);
    if (img.isEmpty()) {
      return null;
    }
    const { width, height } = img.getSize();
    if (width <= 0 || height <= 0) {
      return null;
    }
    const longest = Math.max(width, height);
    if (longest <= maxDimension) {
      return null;
    }
    const scale = maxDimension / longest;
    const targetW = Math.max(1, Math.round(width * scale));
    const targetH = Math.max(1, Math.round(height * scale));
    const resized = img.resize({
      width: targetW,
      height: targetH,
      quality: maxDimension <= 320 ? "good" : "better",
    });
    const isPngAlpha = mimeType === "image/png" || mimeType === "image/webp";
    const buffer = isPngAlpha ? resized.toPNG() : resized.toJPEG(85);
    return {
      buffer,
      mimeType: isPngAlpha ? "image/png" : "image/jpeg",
      width: targetW,
      height: targetH,
    };
  };
};
