import type { ExcalidrawElement } from "@excalidraw/element/types";
import type { BinaryFiles, DataURL } from "@excalidraw/excalidraw/types";
import type { KernelHttpClient } from "../client/kernelClient";
import type { ImageRecordMap } from "../client/types";

async function blobToDataUrl(blob: Blob): Promise<DataURL> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result as DataURL);
    reader.onerror = () => reject(reader.error ?? new Error("Failed to read blob"));
    reader.readAsDataURL(blob);
  });
}

export async function originalFiles(
  client: KernelHttpClient,
  projectId: string,
  elements: readonly ExcalidrawElement[],
  existingFiles: BinaryFiles = {},
  records: ImageRecordMap = {},
): Promise<BinaryFiles> {
  const next: BinaryFiles = {};
  for (const el of elements) {
    if (el.isDeleted || el.type !== "image" || !el.fileId || next[el.fileId]) continue;
    const id = el.fileId;
    if (!records[id] && existingFiles[id]?.dataURL.startsWith("data:image/")) {
      next[id] = existingFiles[id];
      continue;
    }
    const { blob, mimeType } = await client.fetchAssetBlob(projectId, id, "original");
    next[id] = {
      id,
      mimeType: mimeType as BinaryFiles[string]["mimeType"],
      dataURL: await blobToDataUrl(blob),
      created: Date.now(),
    };
  }
  return next;
}
