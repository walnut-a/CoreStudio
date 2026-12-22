import { MIME_TYPES } from "@excalidraw/common";
import {
  isInitializedImageElement,
  loadHTMLImageElement,
  normalizeSVG,
} from "@excalidraw/element";
import { ShapeCache } from "@excalidraw/element";

import type { FileId } from "@excalidraw/element/types";
import type { ExcalidrawElement } from "@excalidraw/element/types";

import { dataURLToString, getDataURL_sync } from "../data/blob";

import type { BinaryFileData, BinaryFiles } from "../types";

export const normalizeReplacedBinaryFile = (
  rawFileData: BinaryFileData,
): BinaryFileData => {
  if (rawFileData.mimeType !== MIME_TYPES.svg) {
    return rawFileData;
  }
  try {
    const restoredDataURL = getDataURL_sync(
      normalizeSVG(dataURLToString(rawFileData.dataURL)),
      MIME_TYPES.svg,
    );
    if (rawFileData.dataURL !== restoredDataURL) {
      return { ...rawFileData, dataURL: restoredDataURL };
    }
  } catch {
    // Keep original dataURL if SVG normalization fails.
  }
  return rawFileData;
};

export interface AtomicImageReplacementHost {
  isUnmounted: () => boolean;
  getFiles: () => BinaryFiles;
  setFiles: (files: BinaryFiles) => void;
  setImageCacheEntry: (
    fileId: FileId,
    entry: {
      image: HTMLImageElement;
      mimeType: Exclude<BinaryFileData["mimeType"], typeof MIME_TYPES.binary>;
    },
  ) => void;
  createImage: () => HTMLImageElement;
  getNonDeletedElements: () => readonly ExcalidrawElement[];
  triggerSceneUpdate: () => void;
}

/** Decodes replacement bitmaps off-screen while keeping the previous
 *  HTMLImageElement painted, then swaps imageCache atomically with zero flash. */
export const replaceCachedImagesAtomically = async (
  host: AtomicImageReplacementHost,
  replacedFiles: BinaryFiles,
  previousFiles: BinaryFiles,
): Promise<void> => {
  const entries = Object.values(replacedFiles);
  const swappedFileIds = new Set<FileId>();

  await Promise.all(
    entries.map(async (fileData) => {
      if (fileData.mimeType === MIME_TYPES.binary) {
        return;
      }
      try {
        const image = await loadHTMLImageElement(fileData.dataURL, () =>
          host.createImage(),
        );
        if (typeof image.decode === "function") {
          await image.decode().catch(() => undefined);
        }
        if (host.isUnmounted() || host.getFiles()[fileData.id] !== fileData) {
          return;
        }
        host.setImageCacheEntry(fileData.id, {
          image,
          mimeType: fileData.mimeType,
        });
        swappedFileIds.add(fileData.id);
      } catch {
        // Revert this.files to keep metadata synchronized with the preserved bitmap.
        const currentFiles = host.getFiles();
        if (
          !host.isUnmounted() &&
          currentFiles[fileData.id] === fileData &&
          previousFiles[fileData.id]
        ) {
          host.setFiles({
            ...currentFiles,
            [fileData.id]: previousFiles[fileData.id],
          });
        }
      }
    }),
  );

  if (host.isUnmounted() || swappedFileIds.size === 0) {
    return;
  }

  host.getNonDeletedElements().forEach((element) => {
    if (
      isInitializedImageElement(element) &&
      swappedFileIds.has(element.fileId)
    ) {
      ShapeCache.delete(element);
    }
  });
  host.triggerSceneUpdate();
};
