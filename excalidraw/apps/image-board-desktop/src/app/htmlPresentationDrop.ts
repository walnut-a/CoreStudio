import { appendElementsWithSyncedIndices } from "./sceneOrder";
import { viewportCoordsToSceneCoords } from "@excalidraw/common";
import { CaptureUpdateAction, newEmbeddableElement } from "@excalidraw/element";
import type { ExcalidrawImperativeAPI } from "@excalidraw/excalidraw/types";
import type { DesktopBridgeApi } from "../shared/desktopBridgeTypes";
import { PRESENTATION_LINK_PREFIX } from "../shared/htmlPresentation";

export async function dropHtmlPresentations(
  files: File[],
  point: { clientX: number; clientY: number },
  api: Pick<
    ExcalidrawImperativeAPI,
    "getSceneElementsIncludingDeleted" | "getAppState" | "updateScene"
  >,
  projectPath: string,
  save: NonNullable<DesktopBridgeApi["importHtmlPresentation"]>,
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
      const bytes = new Uint8Array(await file.arrayBuffer());
      const asset = await save({ projectPath, name: file.name, bytes });
      const index = cards.length;
      cards.push(
        newEmbeddableElement({
          type: "embeddable",
          x: x + (index % columns) * 380,
          y: y + Math.floor(index / columns) * 242,
          width: 360,
          height: 222,
          roughness: 0,
          link: PRESENTATION_LINK_PREFIX + encodeURIComponent(asset),
          customData: { presentationName: file.name },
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
