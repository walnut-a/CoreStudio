import { act, renderHook, waitFor } from "@testing-library/react";
import { vi, expect, it } from "vitest";
import type { ExcalidrawElement } from "@excalidraw/element/types";
import type { ExcalidrawImperativeAPI } from "@excalidraw/excalidraw/types";
import type { ImageRecordMap } from "../shared/projectTypes";
import { documentAssetFromLink } from "../shared/projectDocumentAsset";
import { buildImageAssetItems } from "./imageAssetViewModel";
import { buildProjectAssetList } from "./projectAssetList";
import { useProjectAssetPlacement } from "./useProjectAssetPlacement";

function setup() {
  const records = {
    a: {
      fileId: "a",
      mimeType: "image/png",
      assetPath: "assets/photo.png",
      sourceType: "imported",
      width: 100,
      height: 200,
      createdAt: "2026-12-02",
    },
  } as ImageRecordMap;
  const asset = "files/12345678-0000-0000-0000-000000000003/demo.pdf";
  const items = buildProjectAssetList(
    buildImageAssetItems({ imageRecords: records, sceneImageFileIds: [] }),
    [],
    [{ asset, name: "demo.pdf", size: 10, createdAt: 1 }],
  );
  let elements: ExcalidrawElement[] = [];
  const updateScene = vi.fn((next) => {
    elements = next.elements;
  });
  const apiRef = {
    current: {
      getSceneElementsIncludingDeleted: () => elements,
      updateScene,
      getAppState: () => ({
        scrollX: 0,
        scrollY: 0,
        width: 1080,
        height: 800,
        zoom: { value: 1 },
      }),
    } as unknown as ExcalidrawImperativeAPI,
  };
  const hydrate = vi.fn(async (ids: string[]) => ids),
    notify = vi.fn();
  const hook = renderHook(
    ({ project }) =>
      useProjectAssetPlacement({
        project,
        apiRef,
        items,
        records,
        hydrate,
        notify,
        locateImage: vi.fn(),
        locateElement: vi.fn(),
      }),
    { initialProps: { project: "/p" } },
  );
  return {
    hook,
    asset,
    updateScene,
    elements: () => elements,
    ids: [items[1].id, "a"],
    hydrate,
    notify,
  };
}
it("hydrates existing files once and adds all missing items atomically without moving the canvas", async () => {
  const { hook, asset, updateScene, ids, elements, hydrate } = setup();
  expect(await hook.result.current.add(ids)).toBe(true);
  expect(hydrate).toHaveBeenCalledWith(["a"]);
  expect(updateScene).toHaveBeenCalledOnce();
  expect(updateScene.mock.calls[0][0].appState).toBeUndefined();
  const [pdf, image] = elements();
  expect(documentAssetFromLink(pdf.link)).toBe(asset);
  expect(image).toMatchObject({
    type: "image",
    fileId: "a",
    width: 100,
    height: 200,
    status: "saved",
  });
  expect(image.x).toBeGreaterThan(pdf.x);
  expect(await hook.result.current.add(ids)).toBe(true);
  expect(updateScene).toHaveBeenCalledOnce();
});
it("accepts only a live local drag once, including intentional repeat placements at the exact point", async () => {
  const { hook, updateScene, ids, elements } = setup();
  const buffer = new Map<string, string>();
  const data = {
      setData: (type: string, value: string) => buffer.set(type, value),
      getData: (type: string) => buffer.get(type),
    } as unknown as DataTransfer,
    point = { x: 23, y: -10 };
  const controller = hook.result.current;
  expect(controller.acceptDrop(data, point)).toBe(false);
  controller.startDrag(data, ids);
  controller.cancelDrag();
  expect(controller.acceptDrop(data, point)).toBe(false);
  for (let pass = 1; pass <= 2; pass++) {
    controller.startDrag(data, ids);
    expect(controller.acceptDrop(data, point)).toBe(true);
    expect(controller.acceptDrop(data, point)).toBe(false);
    await waitFor(() => expect(updateScene).toHaveBeenCalledTimes(pass));
    expect(elements().at(-2)).toMatchObject(point);
  }
  expect(elements()).toHaveLength(4);
  expect(new Set(elements().map((el) => el.id)).size).toBe(4);
  controller.startDrag(data, ids);
  hook.rerender({ project: "/other" });
  expect(hook.result.current.acceptDrop(data, point)).toBe(false);
});
it("does not apply a partial batch on read failure or after a project switch", async () => {
  const { hook, ids, updateScene, hydrate, notify } = setup();
  hydrate.mockResolvedValueOnce([]);
  expect(await hook.result.current.add(ids)).toBe(false);
  expect(notify).toHaveBeenCalled();
  let done!: (ids: string[]) => void;
  hydrate.mockImplementationOnce(
    () =>
      new Promise((resolve) => {
        done = resolve;
      }),
  );
  const pending = hook.result.current.add(ids);
  act(() => hook.rerender({ project: "/other" }));
  done(["a"]);
  expect(await pending).toBe(false);
  expect(updateScene).not.toHaveBeenCalled();
});
