import { expect, it } from "vitest";
import { Excalidraw } from "@excalidraw/excalidraw/index";
import {
  fireEvent,
  GlobalTestState,
  render,
} from "@excalidraw/excalidraw/tests/test-utils";
import ProjectCanvasToolbar from "./ProjectCanvasToolbar";

it("unlocks to the preferred selection tool and drops exactly one sticky note", async () => {
  const view = await render(
    <Excalidraw>
      <ProjectCanvasToolbar targetRef={{ current: document.body }} />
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
