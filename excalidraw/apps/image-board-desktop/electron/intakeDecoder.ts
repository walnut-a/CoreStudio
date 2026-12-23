import { nativeImage } from "electron";
import type { RenditionGenerator } from "../kernel/assetPipeline";

/**
 * Lightweight Electron thumbnail/preview generator plugged into CoreStudioKernel.
 * Generates bounded JPEG/PNG renditions so large 4K+ canvases render instantaneously.
 */
export const createElectronRenditionGenerator = (): RenditionGenerator => {
  return async ({ sourcePath, mimeType, maxDimension, crop }) => {
    if (mimeType === "image/svg+xml" || mimeType === "image/gif") {
      return null;
    }
    let img = nativeImage.createFromPath(sourcePath);
    if (img.isEmpty()) {
      return null;
    }
    if (crop) {
      const { width, height } = img.getSize();
      const sx = width / crop.naturalWidth;
      const sy = height / crop.naturalHeight;
      const x = Math.ceil(crop.x * sx);
      const y = Math.ceil(crop.y * sy);
      const right = Math.floor((crop.x + crop.width) * sx);
      const bottom = Math.floor((crop.y + crop.height) * sy);
      if (![x, y, right, bottom].every(Number.isFinite) || x < 0 || y < 0 ||
          right > width || bottom > height || right <= x || bottom <= y) return null;
      img = img.crop({ x, y, width: right - x, height: bottom - y });
    }
    const { width, height } = img.getSize();
    if (width <= 0 || height <= 0) {
      return null;
    }
    const longest = Math.max(width, height);
    if (!crop && longest <= maxDimension) {
      return null;
    }
    const scale = Math.min(1, maxDimension / longest);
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
