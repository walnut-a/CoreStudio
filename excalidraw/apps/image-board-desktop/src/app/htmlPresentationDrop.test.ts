import { getDefaultAppState } from "@excalidraw/excalidraw/appState";
import { newEmbeddableElement, syncInvalidIndices } from "@excalidraw/element";
import { expect, it, vi } from "vitest";
import type { ExcalidrawImperativeAPI } from "@excalidraw/excalidraw/types";
import { dropHtmlPresentations } from "./htmlPresentationDrop";

it("appends ordered cards to an existing scene after one file fails", async () => {
  const existing = syncInvalidIndices([
    newEmbeddableElement({ type: "embeddable", x: 20, y: 15 }),
  ]);
  const updateScene =
    vi.fn<
      (
        scene: Pick<
          Parameters<ExcalidrawImperativeAPI["updateScene"]>[0],
          "elements"
        >,
      ) => void
    >();
  const report = vi.fn();
  const api = {
    getAppState: () => ({
      ...getDefaultAppState(),
      offsetLeft: 0,
      offsetTop: 0,
      width: 800,
      height: 600,
    }),
    getSceneElementsIncludingDeleted: () => existing,
    updateScene,
  };
  const files = ["A.html", "broken.html", "B.html"].map((name) =>
    Object.assign(new File(["HTML"], name), {
      arrayBuffer: async () => {
        throw new Error("renderer must not read HTML bytes");
      },
    }),
  );
  await dropHtmlPresentations(
    files,
    { clientX: 40, clientY: 70 },
    api,
    "/project",
    async (_path, { name }) => {
      if (name === "broken.html") throw new Error("read failed");
      return name;
    },
    () => true,
    report,
  );
  const elements = updateScene.mock.calls[0][0].elements!;
  expect(elements).toHaveLength(3);
  expect(elements.slice(1).map(({ width, height }) => [width, height])).toEqual(
    [
      [640, 400],
      [640, 400],
    ],
  );
  expect(elements[2].x).toBeGreaterThan(elements[1].x + elements[1].width);
  expect(elements.map((card) => card.index)).toEqual(["a0", "a1", "a2"]);
  expect(
    elements.slice(1).map((card) => card.customData?.presentationName),
  ).toEqual(["A.html", "B.html"]);
  expect(updateScene).toHaveBeenCalledOnce();
  expect(report).toHaveBeenCalledWith(expect.stringContaining("broken.html"));
});
