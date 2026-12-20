import { getCommonBounds } from "@excalidraw/element";
import { zoomToFitBounds } from "@excalidraw/excalidraw/viewport";
import type { ExcalidrawImperativeAPI as Editor } from "@excalidraw/excalidraw/types";
const offsetsFor = (width: number) => {
  const side = Math.min(56, 4 * Math.round((width * 0.055) / 4));
  return { left: side, right: side, top: 56, bottom: 88 };
};

export function fitBoard(editor: Editor) {
  const all = editor.getSceneElements();
  if (all.length)
    editor.setViewport({
      target: all,
      fit: "contain",
      offsets: offsetsFor(editor.getAppState().width),
      animation: false,
    });
}

// Fit follows the pane while the user is still seeing the whole board.
// Once they pan or zoom, keep the same scene point under the pane's center.
export function resizeView(editor: Editor, previous: DOMRect, next: DOMRect) {
  const state = editor.getAppState();
  const { scrollX, scrollY, zoom } = state;
  const elements = editor.getSceneElements();
  if (elements.length) {
    const bounds = getCommonBounds(elements);
    const fit = ({ width, height }: DOMRect) =>
      zoomToFitBounds({
        bounds,
        appState: { ...state, width, height },
        fit: "contain",
        canvasOffsets: offsetsFor(width),
      }).appState;
    const old = fit(previous);
    if (
      Math.abs(old.zoom.value - zoom.value) < 0.002 &&
      Math.hypot(old.scrollX - scrollX, old.scrollY - scrollY) * zoom.value < 2
    ) {
      const view = fit(next);
      return { scrollX: view.scrollX, scrollY: view.scrollY, zoom: view.zoom };
    }
  }
  return {
    zoom,
    scrollX: scrollX + (next.width - previous.width) / (2 * zoom.value),
    scrollY: scrollY + (next.height - previous.height) / (2 * zoom.value),
  };
}
