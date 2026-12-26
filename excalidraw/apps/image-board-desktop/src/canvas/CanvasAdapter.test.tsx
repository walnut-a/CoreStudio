import React from "react";
import { render } from "@testing-library/react";
import { expect, it, vi } from "vitest";
import { getNonDeletedElements, getRenderEnvironment, newImageElement } from "@excalidraw/element";
import type { ExcalidrawElement, FileId } from "@excalidraw/element/types";
import type { DataURL, ExcalidrawImperativeAPI, ExcalidrawProps } from "@excalidraw/excalidraw/types";
import { htmlCard, noteCard } from "../../kernel/cards";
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

function mountAdapter() {
  const hostRef = React.createRef<CanvasHost>();
  const client = new KernelHttpClient("http://localhost", "test");
  const onNotice = vi.fn();
  const snapshot = {
    projectId: "target",
    roomId: "room",
    meta: { workspaceId: "ws" },
    scene: { elements: [], appState: {} },
    imageRecords: {},
  } as unknown as CanvasSurfaceProps["snapshot"];
  const view = render(
    <CanvasAdapter
      client={client}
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
      onNotice={onNotice}
    />,
  );
  return { hostRef, view, client, onNotice };
}

it("复制为图片时只输出网页和文档标题，混排图片用原图而非临时地址", async () => {
  const { client, view } = mountAdapter();
  const fetch = vi.spyOn(client, "fetchAssetBlob").mockResolvedValue({
    blob: new Blob(["image"], { type: "image/png" }),
    mimeType: "image/png",
    actualRendition: "original",
  });
  const page = htmlCard({ name: "演示.html", assetRef: "internal.html", size: 100, sha256: "a" });
  const note = noteCard("不应复制正文", "评审记录");
  const fileId = "photo" as FileId;
  const image = newImageElement({ type: "image", x: 0, y: 0, fileId });
  const elements = getNonDeletedElements([page, note, image] as unknown as ExcalidrawElement[]);
  const before = JSON.stringify(elements);
  const output = await editor.onCopyAsImage!({
    type: "svg",
    elements,
    files: {
      photo: { id: fileId, dataURL: "blob:preview" as DataURL, mimeType: "image/png", created: 1 },
    },
    renderEnvironment: getRenderEnvironment(),
  });
  if (!output) throw new Error("没有生成图片");
  expect(output.elements.map(el => el.type)).toEqual(["rectangle", "text", "rectangle", "text", "image"]);
  expect(JSON.stringify(output)).not.toMatch(/internal.html|corestudio-|不应复制正文|blob:/);
  expect(output.elements[1]).toMatchObject({ text: expect.stringContaining("演示.html") });
  expect(output.elements[3]).toMatchObject({ text: expect.stringContaining("评审记录") });
  expect(fetch).toHaveBeenCalledExactlyOnceWith("target", "photo", "original");
  expect(output.files.photo.dataURL).toMatch(/^data:image\/png;base64,/);
  expect(JSON.stringify(elements)).toBe(before);
  view.unmount();
});

it("原图不可用时用工作台轻提示结束复制，不把技术错误交给编辑器弹窗", async () => {
  const { client, view, onNotice } = mountAdapter();
  vi.spyOn(client, "fetchAssetBlob").mockRejectedValue(new Error("Asset fetch failed (404)"));
  const image = newImageElement({ type: "image", x: 0, y: 0, fileId: "missing" as FileId });
  await expect(editor.onCopyAsImage!({
    type: "png",
    elements: [image],
    files: {},
    renderEnvironment: getRenderEnvironment(),
  })).resolves.toBe(false);
  expect(onNotice).toHaveBeenCalledExactlyOnceWith("无法读取原图，未复制到剪贴板。");
  view.unmount();
});

it("跨画布定位等到新画布就绪，只执行最后一次请求，并放大总览里看不清的卡片", async () => {
  const { hostRef, view } = mountAdapter();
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
