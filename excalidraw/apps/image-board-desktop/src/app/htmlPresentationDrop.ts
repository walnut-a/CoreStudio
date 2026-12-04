import { appendElementsWithSyncedIndices } from "./sceneOrder";
import { viewportCoordsToSceneCoords } from "@excalidraw/common";
import { CaptureUpdateAction, newEmbeddableElement } from "@excalidraw/element";
import type { ExcalidrawImperativeAPI } from "@excalidraw/excalidraw/types";
import {
  documentLink,
  isDocumentAsset,
  isMarkdownName,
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
  save: (project: string, file: File) => Promise<string | null>,
  isCurrent: () => boolean,
  report: (message: string) => void,
) {
  const { x, y } = viewportCoordsToSceneCoords(point, api.getAppState());
  const cards: ReturnType<typeof newEmbeddableElement>[] = [];
  const errors: string[] = [];
  const columns = Math.ceil(Math.sqrt(files.length));
  for (const file of files) {
    if (!isCurrent()) return;
    try {
      const asset = await save(projectPath, file);
      if (!asset) continue;
      const index = cards.length;
      cards.push(
        newEmbeddableElement({
          type: "embeddable",
          x: x + (index % columns) * 380,
          y: y + Math.floor(index / columns) * 242,
          width: 360,
          height:
            isDocumentAsset(asset) && !isMarkdownName(file.name) ? 112 : 222,
          strokeColor: "transparent",
          roughness: 0,
          link: isDocumentAsset(asset)
            ? documentLink(asset)
            : PRESENTATION_LINK_PREFIX + encodeURIComponent(asset),
          customData: { presentationName: file.name, size: file.size },
        }),
      );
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
