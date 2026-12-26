import { getNonDeletedElements } from "@excalidraw/element";
import type { ExcalidrawElement, FileId, NonDeletedExcalidrawElement } from "@excalidraw/element/types";
import { exportScene } from "@excalidraw/excalidraw";
import type { BinaryFiles, DataURL } from "@excalidraw/excalidraw/types";
import { COVER_IMAGE_LIMITS, type KernelHttpClient } from "../client/kernelClient";
import type { SceneElement } from "../client/types";
import { exportMaterials } from "./exportMaterials";

// Limit the decoded image working set. Small or unavailable images still occupy
// their original space so the rest of the board never shifts or changes scale.
const MAX_IMAGES = 48;
function thumbnails(elements: readonly NonDeletedExcalidrawElement[]) {
  const sizes = new Map<FileId, number>();
  for (const el of elements) {
    if (el.type === "image" && el.fileId) {
      sizes.set(el.fileId, Math.max(sizes.get(el.fileId) ?? 0, el.width * el.height));
    }
  }
  return [...sizes].sort((a, b) => b[1] - a[1]).slice(0, MAX_IMAGES).map(([id]) => id);
}

export async function renderProjectCover(
  scene: { elements: SceneElement[]; background: string },
  { client, projectId }: { client: KernelHttpClient; projectId: string },
  document: Document,
  signal: AbortSignal,
) {
  const view = document.defaultView!;
  const environment = {
    document,
    createCanvas: () => document.createElement("canvas"),
    createImage: () => document.createElement("img"),
    createPath: (path: string) => new view.Path2D(path),
  };
  const live = getNonDeletedElements(scene.elements as unknown as ExcalidrawElement[]);
  const ids = thumbnails(live);
  const files: BinaryFiles = Object.create(null);
  const load = async () => {
    while (!signal.aborted && ids.length) {
      const id = ids.shift()!;
      const image = await client.fetchAssetBlob(projectId, id, "thumb", signal, COVER_IMAGE_LIMITS)
        .catch(() => null);
      if (!image || signal.aborted) continue;
      files[id] = {
        id, created: Date.now(), mimeType: image.mimeType as BinaryFiles[string]["mimeType"],
        dataURL: view.URL.createObjectURL(image.blob) as DataURL,
      };
    }
  };
  try {
    await Promise.all(Array.from({ length: 4 }, load));
    signal.throwIfAborted();
    const elements = exportMaterials(live, environment, "cover").map((el): NonDeletedExcalidrawElement =>
      el.type === "image" && (!el.fileId || !files[el.fileId])
        ? { ...el, type: "rectangle", backgroundColor: "#eceef2", strokeColor: "transparent", fillStyle: "solid" }
        : el,
    );
    return await exportScene({
      type: "png",
      data: { elements, files },
      config: {
        width: 640, height: 346, padding: 24, fit: "contain", position: "center",
        canvasBackgroundColor: scene.background, embedScene: false, environment,
      },
    });
  } finally {
    for (const file of Object.values(files)) view.URL.revokeObjectURL(file.dataURL);
  }
}
