import { appendElementsWithSyncedIndices } from "./sceneOrder";
import { viewportCoordsToSceneCoords } from "@excalidraw/common";
import { CaptureUpdateAction, newEmbeddableElement } from "@excalidraw/element";
import type { ExcalidrawImperativeAPI } from "@excalidraw/excalidraw/types";
import {
  defaultCardSizeForAsset,
  documentLink,
  isDocumentAsset,
} from "../shared/projectDocumentAsset";
import { PRESENTATION_LINK_PREFIX } from "../shared/htmlPresentation";

export async function dropHtmlPresentations(
  files: File[],
  point: { clientX: number; clientY: number },
  api: Pick<
    ExcalidrawImperativeAPI,
    "getSceneElementsIncludingDeleted" | "getAppState" | "updateScene"
  >,
  projectPath: string,
  save: (
    project: string,
    file: File,
  ) => Promise<string | { asset: string; name: string; size: number } | null>,
  isCurrent: () => boolean,
  report: (message: string) => void,
) {
  const { x, y } = viewportCoordsToSceneCoords(point, api.getAppState());
  const cards: ReturnType<typeof newEmbeddableElement>[] = [];
  const errors: string[] = [];
  const columns = Math.ceil(Math.sqrt(files.length));
  let rowX = x,
    rowY = y,
    rowHeight = 0;
  for (const file of files) {
    if (!isCurrent()) return;
    try {
      const imported = await save(projectPath, file);
      if (!imported) continue;
      const { asset, name, size } =
        typeof imported === "string"
          ? { asset: imported, name: file.name, size: file.size }
          : imported;
      const { width, height } = defaultCardSizeForAsset(asset, name);
      if (cards.length && cards.length % columns === 0) {
        rowY += rowHeight + 20;
        rowX = x;
        rowHeight = 0;
      }
      cards.push(
        newEmbeddableElement({
          type: "embeddable",
          x: rowX,
          y: rowY,
          width,
          height,
          strokeColor: "transparent",
          roughness: 0,
          link: isDocumentAsset(asset)
            ? documentLink(asset)
            : PRESENTATION_LINK_PREFIX + encodeURIComponent(asset),
          customData: { presentationName: name, size },
        }),
      );
      rowX += width + 20;
      rowHeight = Math.max(rowHeight, height);
    } catch (error) {
      errors.push(
        file.name +
          " · " +
          (error instanceof Error ? error.message : String(error)),
      );
    }
  }
  if (!isCurrent()) return;
  if (cards.length) {
    api.updateScene({
      elements: appendElementsWithSyncedIndices(
        api.getSceneElementsIncludingDeleted(),
        cards,
      ),
      captureUpdate: CaptureUpdateAction.IMMEDIATELY,
    });
  }
  if (errors.length) report(errors.join("\n"));
}
