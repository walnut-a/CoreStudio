import { act, renderHook } from "@testing-library/react";
import { it, expect, vi } from "vitest";
import type { ExcalidrawImperativeAPI } from "@excalidraw/excalidraw/types";
import { useImageBrowseMode } from "./useImageBrowseMode";
import { initialDirectoryView } from "./linkedBrowserModel";

function setup(canvas?: HTMLDivElement) {
  const updateScene = vi.fn(),
    setViewport = vi.fn();
  const ref = {
    current: {
      refresh: vi.fn(),
      getAppState: () => ({
        scrollX: 80,
        scrollY: -5,
        zoom: { value: 2 },
        selectedElementIds: { a: true, gone: true },
        selectedGroupIds: {},
        editingGroupId: null,
      }),
      getSceneElements: () => [
        { type: "image", id: "a", fileId: "pic", groupIds: [] },
        { type: "embeddable", id: "b", groupIds: [] },
      ],
      setViewport,
      updateScene,
    } as unknown as ExcalidrawImperativeAPI,
  };
  const hook = renderHook(
    (project: string) =>
      useImageBrowseMode(
        project,
        ref,
        canvas ? { current: canvas } : undefined,
      ),
    { initialProps: "first" },
  );
  const visible = () =>
    hook.result.current.workspace.state.panes
      .filter((p) => !p.hidden)
      .map((p) => p.id);
  return { ...hook, updateScene, setViewport, visible };
}
it("switches grids without losing file panels or surviving canvas selections", async () => {
  const { result, updateScene, visible } = setup();
  act(() =>
    result.current.workspace.dispatch({
      type: "open",
      files: [{ id: "one", asset: "a.txt", kind: "text", name: "A" }],
      ids: ["one"],
    }),
  );
  act(() => result.current.changeMode(true, initialDirectoryView));
  expect(visible()).toEqual(["file-1", "grid-1"]);
  expect(result.current.browsing).toBe(true);
  await act(async () => result.current.changeMode(false));
  expect(visible()).toEqual(["canvas", "file-1"]);
  expect(updateScene).toHaveBeenCalledWith(
    expect.objectContaining({
      appState: expect.objectContaining({ selectedElementIds: { a: true } }),
    }),
  );
  act(() =>
    result.current.workspace.dispatch({ type: "restore", id: "grid-1" }),
  );
  expect(visible()).toEqual(["canvas", "file-1", "grid-1"]);
});
it("locates a card from a hidden canvas and resets the session on project replacement", async () => {
  const { result, rerender, visible, setViewport } = setup();
  act(() =>
    result.current.workspace.dispatch({
      type: "open",
      files: [{ id: "one", asset: "a.txt", kind: "text", name: "A" }],
      ids: ["one"],
      replace: "canvas",
    }),
  );
  await act(async () => result.current.locateElement("b"));
  expect(visible()).toEqual(["canvas", "file-1"]);
  expect(setViewport).toHaveBeenCalledWith(
    expect.objectContaining({ target: expect.objectContaining({ id: "b" }) }),
  );
  rerender("other");
  expect(visible()).toEqual(["canvas"]);
  expect(result.current.workspace.state.recent).toHaveLength(0);
});

it("can locate an image while the grid and canvas are already side by side", () => {
  const { result, visible, setViewport } = setup();
  act(() => result.current.workspace.dispatch({ type: "grid" }));
  act(() => result.current.locateImage("pic"));
  expect(visible()).toEqual(["canvas", "grid-1"]);
  expect(setViewport).toHaveBeenCalledWith(
    expect.objectContaining({ target: expect.objectContaining({ id: "a" }) }),
  );
  expect(result.current.workspace.state.focus).toBe("canvas");
});

it("keeps the same board point centered when columns reduce the canvas width", () => {
  let width = 1200;
  const canvas = document.createElement("div");
  canvas.getBoundingClientRect = () => new DOMRect(0, 46, width, 820);
  const { result, updateScene } = setup(canvas);
  width = 400;
  act(() => result.current.workspace.dispatch({ type: "grid" }));
  expect(updateScene).toHaveBeenCalledWith(
    expect.objectContaining({
      appState: expect.objectContaining({ scrollX: -120, scrollY: -5 }),
    }),
  );
});
