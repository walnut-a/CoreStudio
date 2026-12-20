import { expect, it, vi } from "vitest";
import { Excalidraw } from "@excalidraw/excalidraw/index";
import {
  act,
  fireEvent,
  GlobalTestState,
  render,
} from "@excalidraw/excalidraw/tests/test-utils";
import ProjectCanvasToolbar from "./ProjectCanvasToolbar";

it("unlocks to the preferred selection tool and drops exactly one sticky note", async () => {
  const view = await render(
    <Excalidraw UIOptions={{ defaultToolbar: false }}>
      <ProjectCanvasToolbar />
    </Excalidraw>,
  );
  const click = (name: string) =>
    fireEvent.click(view.getByTestId(`desktop-toolbar-${name}`));
  click("shape-active");
  click("more-toggle");
  click("lock");
  expect(window.h.state.activeTool).toMatchObject({
    type: "rectangle",
    locked: true,
  });
  click("more-toggle");
  click("lock");
  expect(window.h.state.activeTool).toMatchObject({
    type: "selection",
    locked: false,
  });

  click("more-toggle");
  const pointer = {
    pointerId: 1,
    pointerType: "mouse",
    button: 0,
    isPrimary: true,
  };
  fireEvent.pointerDown(view.getByTestId("desktop-toolbar-extra-stickynote"), {
    ...pointer,
    clientX: 0,
    clientY: 0,
  });
  const drop = { ...pointer, clientX: 300, clientY: 260 };
  fireEvent.pointerMove(window, drop);
  fireEvent.pointerUp(GlobalTestState.interactiveCanvas, drop);
  expect(
    window.h.elements.filter((el) => el.type === "stickynote" && !el.isDeleted),
  ).toHaveLength(1);
  expect(window.h.state.editingTextElement).toBeTruthy();
  expect(view.queryByTestId("desktop-toolbar-extra-stickynote")).toBeNull();
});

it("folds native controls by canvas width and exposes generation from More at any width", async () => {
  const generate = vi.fn();
  const view = await render(
    <Excalidraw UIOptions={{ defaultToolbar: false }}>
      <ProjectCanvasToolbar onGenerate={generate} />
    </Excalidraw>,
  );
  expect(
    view.container.querySelector(
      ".shapes-section, .main-menu-trigger, .help-icon",
    ),
  ).toBeNull();
  const resize = (width: number) =>
    act(() => {
      window.h.setState({ width, height: 700 });
    });
  const toolbar = view
    .getByTestId("desktop-toolbar-more-toggle")
    .closest(".desktop-canvas-toolbar")!;
  for (const width of [496, 495, 460, 459, 320]) {
    resize(width);
    expect(!!toolbar.querySelector(".undo-redo-buttons")).toBe(width >= 460);
    expect(!!toolbar.querySelector(".minimap-toggle-button")).toBe(
      width >= 496,
    );
    fireEvent.click(view.getByTestId("desktop-toolbar-more-toggle"));
    expect(toolbar.querySelectorAll(".minimap-toggle-button")).toHaveLength(1);
    expect(toolbar.querySelectorAll(".undo-redo-buttons")).toHaveLength(1);
    fireEvent.click(view.getByTestId("desktop-toolbar-generate"));
    expect(view.queryByTestId("desktop-toolbar-generate")).toBeNull();
  }
  expect(generate).toHaveBeenCalledTimes(5);
});
