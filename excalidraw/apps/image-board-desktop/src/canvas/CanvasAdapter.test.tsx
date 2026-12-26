import React from "react";
import { render } from "@testing-library/react";
import { expect, it, vi } from "vitest";
import type { ExcalidrawImperativeAPI, ExcalidrawProps } from "@excalidraw/excalidraw/types";
import { KernelHttpClient } from "../client/kernelClient";
import type { CanvasHost, CanvasSurfaceProps } from "./host";
import { CanvasAdapter } from "./CanvasAdapter";

let editor: ExcalidrawProps;
vi.mock("@excalidraw/excalidraw", () => ({
  CaptureUpdateAction: { NEVER: "NEVER", IMMEDIATELY: "IMMEDIATELY" },
  Excalidraw: (props: ExcalidrawProps) => {
    editor = props;
    return null;
  },
}));

it("跨画布定位等到新画布就绪，只执行最后一次请求，并放大总览里看不清的卡片", async () => {
  const hostRef = React.createRef<CanvasHost>();
  const snapshot = {
    projectId: "target",
    roomId: "room",
    meta: { workspaceId: "ws" },
    scene: { elements: [], appState: {} },
    imageRecords: {},
  } as unknown as CanvasSurfaceProps["snapshot"];
  const view = render(
    <CanvasAdapter
      client={new KernelHttpClient("http://localhost", "test")}
      snapshot={snapshot}
      linked={{ roots: [], files: [] }}
      theme="light"
      hostRef={hostRef}
      appRootRef={React.createRef()}
      remoteSceneVersion={0}
      shapeInspectorHost={null}
      imageInfo={null}
      stylePopover={null}
      onSceneChange={vi.fn()}
      onEditEnd={vi.fn()}
      onViewportChange={vi.fn()}
      onRestoreFailure={vi.fn()}
      onCopyReference={vi.fn()}
    />,
  );
  const state = { zoom: { value: 0.13 }, scrollX: 0, scrollY: 0, width: 920, height: 810 };
  const updateScene = vi.fn(),
    setViewport = vi.fn();
  const api = {
    getSceneElements: () => ["first", "second"].map((id) => ({ id, width: 720, height: 480, x: 620, y: 710 })),
    getAppState: () => state,
    updateScene,
    setViewport,
  } as unknown as ExcalidrawImperativeAPI;
  hostRef.current!.locate({ elementId: "first" });
  hostRef.current!.locate({ elementId: "second" });
  editor.onExcalidrawAPI!(api);
  expect(updateScene).not.toHaveBeenCalled();
  editor.onInitialize?.(api);
  expect(updateScene).toHaveBeenCalledOnce();
  expect(updateScene.mock.calls[0][0].appState.selectedElementIds).toEqual({ second: true });
  expect(setViewport).toHaveBeenCalledOnce();
  state.zoom.value = 0.5;
  hostRef.current!.locate({ elementId: "first" });
  expect(updateScene.mock.calls[1][0].appState.selectedElementIds).toEqual({ first: true });
  expect(setViewport).toHaveBeenCalledOnce();
  await expect(hostRef.current!.place([])).resolves.toBe(false);
  view.unmount();
});
