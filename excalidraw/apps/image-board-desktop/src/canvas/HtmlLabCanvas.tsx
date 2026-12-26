import React, { useCallback, useMemo } from "react";
import { CaptureUpdateAction, Excalidraw } from "@excalidraw/excalidraw";
import type { ExcalidrawElement } from "@excalidraw/element/types";
import type {
  ExcalidrawImperativeAPI,
  ExcalidrawProps,
  NormalizedZoomValue,
} from "@excalidraw/excalidraw/types";
import { htmlCard } from "../../kernel/cards";
import type { Box, Camera } from "../html-lab/model";
import type { View } from "../html-lab/scheduler";

// Lab pages have a fixed order. Keep the geometry and view references stable:
// the scheduler performs one visibility scan per view, not one per page.
export type LabCanvasApi = {
  boxes(): readonly Readonly<Box>[];
  setCamera(view: Camera): void;
  setLayout(boxes: readonly Box[]): void;
  move(index: number, position: Pick<Box, "x" | "y">): void;
};

export type LabPageRenderer = (
  index: number,
  box: Readonly<Box>,
  view: View,
) => React.JSX.Element;

function bindLabCanvas(board: ExcalidrawImperativeAPI): LabCanvasApi {
  return {
    boxes: () => board.getSceneElements(),
    setCamera({ x, y, z }) {
      board.updateScene({
        appState: {
          scrollX: x / z,
          scrollY: y / z,
          zoom: { value: z as NormalizedZoomValue },
        },
        captureUpdate: CaptureUpdateAction.NEVER,
      });
    },
    setLayout(boxes) {
      const elements = board.getSceneElements().map((el, i) => {
        const box = boxes[i];
        if (!box || box === el) return el;
        const { x, y, width, height } = box;
        return {
          ...el,
          x,
          y,
          width,
          height,
          version: el.version + 1,
          versionNonce: Math.floor(Math.random() * 2 ** 30),
        };
      });
      board.updateScene({ elements, captureUpdate: CaptureUpdateAction.NEVER });
    },
    move(index, position) {
      const target = board.getSceneElements()[index];
      if (target) board.mutateElement(target, position);
    },
  };
}

export function HtmlLabCanvas({
  grid,
  pages,
  onReady,
  renderPage,
}: {
  grid: readonly Box[];
  pages: readonly { name: string }[];
  onReady: (board: LabCanvasApi | null) => void;
  renderPage: LabPageRenderer;
}) {
  const initialData = useMemo(
    () => ({
      elements: grid.map((box, i) => ({
        ...htmlCard({
          name: pages[i % pages.length].name,
          assetRef: i + ".html",
          size: 0,
          sha256: "lab",
        }),
        ...box,
        id: "lab-" + i,
        strokeWidth: 0,
        locked: true,
      })) as unknown as ExcalidrawElement[],
      appState: { viewBackgroundColor: "transparent" },
      scrollToContent: false,
    }),
    [grid, pages],
  );
  const ready = useCallback(
    (api: ExcalidrawImperativeAPI | null) => onReady(api && bindLabCanvas(api)),
    [onReady],
  );
  const render = useCallback<NonNullable<ExcalidrawProps["renderEmbeddable"]>>(
    (el, state) => renderPage(Number(el.id.slice(4)), el, state),
    [renderPage],
  );
  return (
    <Excalidraw
      viewModeEnabled
      renderScrollbars={false}
      langCode="zh-CN"
      initialData={initialData}
      onExcalidrawAPI={ready}
      renderEmbeddable={render}
      validateEmbeddable
    />
  );
}
