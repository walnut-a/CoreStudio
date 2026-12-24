import { fireEvent, queryByTestId, queryByText } from "@testing-library/react";
import React from "react";

import {
  KEYS,
  MIME_TYPES,
  viewportCoordsToSceneCoords,
} from "@excalidraw/common";

import type {
  FileId,
  NonDeletedExcalidrawElement,
} from "@excalidraw/element/types";

import { Excalidraw } from "../index";
import { actionLink } from "../actions/actionLink";
import { getShapeActionPredicates } from "../components/shapeActionPredicates";

import type { BinaryFileData, Collaborator, DataURL, SocketId } from "../types";

import { API } from "./helpers/api";
import { Keyboard } from "./helpers/ui";
import {
  act,
  GlobalTestState,
  mockBoundingClientRect,
  render,
  restoreOriginalGetBoundingClientRect,
  waitFor,
} from "./test-utils";

const { h } = window;

describe("CoreStudio Excalidraw compatibility", () => {
  const setupEmbedLabel = async (grouped = false) => {
    mockBoundingClientRect();
    onTestFinished(restoreOriginalGetBoundingClientRect);
    const { container, unmount } = await render(
      <Excalidraw
        validateEmbeddable
        UIOptions={{
          getEmbeddableInteraction: (element) => ({
            link: false,
            renderLabel: () => <span>{element.id}</span>,
          }),
        }}
        renderEmbeddable={() => <input aria-label="page" />}
      />,
    );
    await waitFor(() => expect(h.state.width).toBe(200));
    const groupIds = grouped ? ["pages"] : [];
    const page = {
      ...API.createElement({
        type: "embeddable",
        x: 30,
        y: 80,
        width: 120,
        height: 80,
        groupIds,
      }),
      link: "https://html.corestudio.invalid/page",
    };
    const peer = API.createElement({
      type: "rectangle",
      x: 220,
      y: 80,
      width: 60,
      height: 60,
      groupIds,
    });
    const behind = API.createElement({
      type: "rectangle",
      x: 10,
      y: 40,
      width: 150,
      height: 34,
      backgroundColor: "red",
    });
    API.setElements([page, peer, behind]);
    const label = container.querySelector(".excalidraw__embeddable-label");
    expect(label).not.toBeNull();
    const start = {
      clientX: 50,
      clientY: 65,
      pointerType: "mouse",
      pointerId: 1,
    };
    const end = { ...start, clientX: 80, clientY: 95 };
    return {
      page,
      peer,
      behind,
      label: label!,
      start,
      end,
      container,
      unmount,
    };
  };

  it("releases the active handle exactly once when the canvas unmounts", async () => {
    const { label, start, end, unmount } = await setupEmbedLabel();
    const finished = vi.fn();
    const win = label.ownerDocument.defaultView!;
    h.app.onPointerUpEmitter.on(finished);
    fireEvent.pointerDown(label, start);
    fireEvent.pointerMove(label, end);
    unmount();
    expect(finished).toHaveBeenCalledTimes(1);
    fireEvent.pointerUp(win, end);
    fireEvent.blur(win);
    expect(finished).toHaveBeenCalledTimes(1);
  });

  it("routes embed labels to native selection over underlying shapes and respects shift", async () => {
    const { page, peer, label, start, container } = await setupEmbedLabel();
    const input = container.querySelector<HTMLInputElement>(
      '[aria-label="page"]',
    )!;
    input.focus();
    fireEvent.pointerDown(label, start);
    fireEvent.pointerUp(label, start);
    expect(h.state.selectedElementIds).toEqual({ [page.id]: true });
    expect(h.state.showHyperlinkPopup).toBe(false);
    expect(
      container.querySelector(".excalidraw-hyperlinkContainer"),
    ).toBeNull();
    expect(h.app.actionManager.isActionEnabled(actionLink)).toBe(false);
    expect(input.ownerDocument.activeElement).toBe(
      container.querySelector(".excalidraw"),
    );
    API.setSelectedElements([peer]);
    fireEvent.pointerDown(label, { ...start, shiftKey: true });
    fireEvent.pointerUp(label, { ...start, shiftKey: true });
    expect(h.state.selectedElementIds).toEqual({
      [peer.id]: true,
      [page.id]: true,
    });
    fireEvent.pointerDown(label, { ...start, shiftKey: true });
    fireEvent.pointerUp(label, { ...start, shiftKey: true });
    expect(h.state.selectedElementIds).toEqual({ [peer.id]: true });
  });

  it("ignores jitter and unrelated pointers on embed labels", async () => {
    const { page, label, start, end } = await setupEmbedLabel();
    fireEvent.pointerDown(label, start);
    fireEvent.pointerMove(label, { ...start, clientX: start.clientX + 2 });
    fireEvent.pointerMove(label, { ...end, pointerId: 2 });
    fireEvent.pointerUp(label, { ...end, pointerId: 2 });
    expect(h.state.cursorButton).toBe("down");
    fireEvent.pointerUp(label, start);
    expect(h.elements.find((el) => el.id === page.id)).toMatchObject({
      x: 30,
      y: 80,
    });
  });

  it("does not lose a queued move when a different pointer moves or cancels", async () => {
    const { page, label, start, end } = await setupEmbedLabel();
    fireEvent.pointerDown(label, start);
    fireEvent.pointerMove(label, end);
    fireEvent.pointerMove(label, { ...start, pointerId: 2 });
    fireEvent.pointerCancel(label, { ...start, pointerId: 2 });
    expect(h.state.cursorButton).toBe("down");
    fireEvent.pointerUp(label, end);
    expect(h.elements.find((el) => el.id === page.id)).toMatchObject({
      x: 60,
      y: 110,
    });
  });

  it.each(["pointercancel", "lostpointercapture", "blur"])(
    "ends embed labels drag on %s without leaving a live pointer",
    async (reason) => {
      const { page, label, start, end } = await setupEmbedLabel();
      fireEvent.pointerDown(label, start);
      fireEvent.pointerMove(label, end);
      if (reason === "blur") {
        fireEvent.blur(label.ownerDocument.defaultView!);
      } else if (reason === "pointercancel") {
        fireEvent.pointerCancel(label, end);
      } else {
        fireEvent.lostPointerCapture(label, end);
      }
      expect(h.state.cursorButton).toBe("up");
      expect(h.state.selectedElementsAreBeingDragged).toBe(false);
      const x = h.elements.find((el) => el.id === page.id)!.x;
      fireEvent.pointerMove(label, start);
      fireEvent.pointerUp(label, start);
      expect(h.elements.find((el) => el.id === page.id)!.x).toBe(x);
    },
  );

  it.each([true, false])(
    "drags the full selection via embed labels (grouped=%s)",
    async (grouped) => {
      const { page, peer, behind, label, start, end } = await setupEmbedLabel(
        grouped,
      );
      if (!grouped) {
        API.setSelectedElements([page, peer]);
      }
      fireEvent.pointerDown(label, start);
      fireEvent.pointerMove(label, end);
      fireEvent.pointerUp(label, end);
      expect(h.state.selectedElementsAreBeingDragged).toBe(false);
      expect(h.elements.find((el) => el.id === page.id)).toMatchObject({
        x: 60,
        y: 110,
      });
      expect(h.elements.find((el) => el.id === peer.id)).toMatchObject({
        x: 250,
        y: 110,
      });
      expect(h.elements.find((el) => el.id === behind.id)).toMatchObject({
        x: 10,
        y: 40,
      });
    },
  );

  it("keeps layout controls for host-managed embeds without changing other selections", async () => {
    const a = API.createElement({
      type: "embeddable",
      backgroundColor: "#ffffff",
    });
    const b = API.createElement({ type: "embeddable" });
    const other = API.createElement({ type: "embeddable" });
    const rect = API.createElement({ type: "rectangle" });
    const image = API.createElement({ type: "image" });
    await render(
      <Excalidraw
        UIOptions={{
          getEmbeddableInteraction: (el) =>
            el.id === a.id || el.id === b.id
              ? { controls: "layout", link: false }
              : undefined,
        }}
      />,
    );
    API.setElements([a, b, other, rect, image]);
    const controls = (...selection: NonDeletedExcalidrawElement[]) => {
      API.setSelectedElements(selection);
      return getShapeActionPredicates(
        h.state,
        selection,
        h.app.scene.getNonDeletedElementsMap(),
        h.app,
      );
    };
    expect(controls(a)).toMatchObject({
      strokeColor: false,
      backgroundColor: false,
      fill: false,
      strokeWidth: false,
      strokeStyle: false,
      sloppiness: false,
      roundness: false,
      link: false,
      opacity: true,
      layers: true,
      showExtraActions: true,
    });
    expect(controls(a, b)).toMatchObject({ strokeColor: false, align: true });
    expect(controls(other)).toMatchObject({ strokeColor: true, link: true });
    expect(controls(rect).strokeColor).toBe(true);
    expect(controls(image).cropEditor).toBe(true);
    expect(controls(a, rect).strokeColor).toBe(true);
  });

  it("supports native links on a custom layout-only model and ordinary controls on other embeds", async () => {
    const model = API.createElement({ type: "embeddable" });
    const other = API.createElement({ type: "embeddable" });
    await render(
      <Excalidraw
        UIOptions={{
          getEmbeddableInteraction: (element) =>
            element.id === model.id ? { controls: "layout" } : undefined,
        }}
      />,
    );
    API.setElements([model, other]);
    API.setSelectedElements([model]);
    expect(h.app.actionManager.isActionEnabled(actionLink)).toBe(true);
    expect(
      getShapeActionPredicates(
        h.state,
        [model],
        h.app.scene.getNonDeletedElementsMap(),
        h.app,
      ),
    ).toMatchObject({ link: true, strokeWidth: false, opacity: true });
    API.setSelectedElements([other]);
    expect(
      getShapeActionPredicates(
        h.state,
        [other],
        h.app.scene.getNonDeletedElementsMap(),
        h.app,
      ),
    ).toMatchObject({ link: true, strokeWidth: true });
  });

  it("respects the host's per-element link policy during hit testing", async () => {
    await render(
      <Excalidraw
        viewModeEnabled
        UIOptions={{ isElementLinkEnabled: (el) => el.link !== "https://internal.test/" }}
      />,
    );
    const rect = API.createElement({
      type: "rectangle", x: 20, y: 20, width: 120, height: 90,
    });
    API.setElements([rect]);
    const hit = () => h.app.getElementLinkAtPosition({ x: 80, y: 65 }, null);
    API.updateElement(rect, { link: "https://internal.test/" });
    expect(hit()).toBeUndefined();
    API.updateElement(rect, { link: "https://example.com/" });
    expect(hit()?.id).toBe(rect.id);
  });

  it("keeps the host layout seams and top-level controls stable", async () => {
    const { container } = await render(
      <Excalidraw UIOptions={{ defaultSidebar: false }} />,
    );

    expect(
      container.querySelectorAll('[data-testid="main-menu-trigger"]'),
    ).toHaveLength(1);
    expect(container.querySelectorAll(".default-sidebar-trigger")).toHaveLength(
      0,
    );
    expect(container.querySelector(".App-menu_top__left")).not.toBeNull();
    expect(
      container.querySelector(".layer-ui__wrapper__top-right"),
    ).not.toBeNull();
    expect(container.querySelector(".App-toolbar")).not.toBeNull();
  });

  it("hides the default sidebar when defaultSidebar is false", async () => {
    const { container } = await render(
      <Excalidraw UIOptions={{ defaultSidebar: false }} />,
    );

    expect(container.querySelector(".default-sidebar-trigger")).toBeNull();
    expect(container.querySelector(".sidebar")).toBeNull();
  });

  it("hides default drawing toolbar, main menu, and footer when defaultToolbar is false", async () => {
    const { container } = await render(
      <Excalidraw
        UIOptions={{ defaultSidebar: false, defaultToolbar: false }}
      />,
    );

    expect(container.querySelector(".App-toolbar")).toBeNull();
    expect(
      container.querySelector('[data-testid="main-menu-trigger"]'),
    ).toBeNull();
    expect(container.querySelector(".layer-ui__wrapper__footer")).toBeNull();
  });

  it("shows the host's help header alongside the canvas shortcuts", async () => {
    await render(
      <Excalidraw
        UIOptions={{ helpDialogHeader: <p>Host guide</p> }}
        handleKeyboardGlobally
      />,
    );
    Keyboard.keyDown(KEYS.QUESTION_MARK);
    expect(queryByText(document.body, "Host guide")).not.toBeNull();
    expect(queryByText(document.body, "Keyboard shortcuts")).not.toBeNull();
    expect(
      document.querySelector('a[href="https://docs.excalidraw.com"]'),
    ).toBeNull();
  });

  it("does not expose disabled canvas utilities through shortcuts or help", async () => {
    await render(
      <Excalidraw
        UIOptions={{
          defaultSidebar: false,
          canvasActions: {
            clearCanvas: false,
            saveAsImage: false,
          },
        }}
        handleKeyboardGlobally
      />,
    );

    Keyboard.withModifierKeys({ ctrl: true }, () => {
      Keyboard.keyDown("f");
    });
    expect(h.state.openSidebar).toBeNull();

    Keyboard.withModifierKeys({ ctrl: true, shift: true }, () => {
      Keyboard.keyDown("e");
    });
    expect(h.state.openDialog).toBeNull();

    Keyboard.withModifierKeys({ ctrl: true }, () => {
      Keyboard.keyDown(KEYS.DELETE);
    });
    expect(document.querySelector(".confirm-dialog")).toBeNull();

    Keyboard.keyDown(KEYS.QUESTION_MARK);
    expect(queryByText(document.body, "Find on canvas")).toBeNull();
    expect(queryByText(document.body, "Reset the canvas")).toBeNull();
  });

  it("renders selected shape actions through the host callback", async () => {
    const { container } = await render(
      <Excalidraw
        renderSelectedShapeActions={({
          fullSelectedShapeActions,
          selectedShapeActions,
          shouldRenderSelectedShapeActions,
        }) => (
          <div data-testid="selected-shape-actions-host">
            {shouldRenderSelectedShapeActions ? "selected" : "idle"}
            {selectedShapeActions ? "-actions" : "-empty"}
            {fullSelectedShapeActions ? "-full" : "-no-full"}
          </div>
        )}
      />,
    );

    expect(
      queryByTestId(container, "selected-shape-actions-host"),
    ).toHaveTextContent("idle-empty");

    const rectangle = API.createElement({ type: "rectangle" });
    API.updateScene({ elements: [rectangle] });
    API.setSelectedElements([rectangle]);

    await waitFor(() => {
      expect(
        queryByTestId(container, "selected-shape-actions-host"),
      ).toHaveTextContent("selected-actions-full");
    });
  });

  it("can render a collaborator as presence-only without enabling follow mode", async () => {
    const { container } = await render(<Excalidraw />);
    const followIntentSpy = vi.spyOn(h.app, "emitUserFollowIntent");
    const socketId = "presence-only-agent" as SocketId;
    const collaborator: Collaborator & { canFollow: boolean } = {
      id: "codex:thread-1",
      socketId,
      username: "工业设计探索",
      canFollow: false,
    };

    act(() => {
      h.app.updateScene({
        collaborators: new Map([[socketId, collaborator]]),
      });
    });

    const collaboratorAvatar = await waitFor(() => {
      const element = container.querySelector(
        ".UserList__collaborator .Avatar",
      );
      expect(element).not.toBeNull();
      return element as HTMLElement;
    });
    fireEvent.click(collaboratorAvatar);

    expect(h.app.props.userToFollow).toBeUndefined();
    expect(followIntentSpy).not.toHaveBeenCalled();
  });

  it("replaces existing files through the imperative API", async () => {
    await render(<Excalidraw />);

    const fileId = "corestudio-file" as FileId;
    const originalFile: BinaryFileData = {
      id: fileId,
      mimeType: MIME_TYPES.png,
      dataURL: "data:image/png;base64,original" as DataURL,
      created: 1,
    };
    const replacementFile: BinaryFileData = {
      ...originalFile,
      dataURL: "data:image/png;base64,replacement" as DataURL,
      created: 2,
    };

    act(() => {
      h.app.api.addFiles([originalFile]);
      h.app.api.replaceFiles([replacementFile]);
    });

    expect(h.app.api.getFiles()[fileId]).toEqual(replacementFile);
  });

  it("atomically swaps cached images on replaceFiles and reverts metadata on decode failure", async () => {
    await render(<Excalidraw />);

    const fileId = "atomic-swap-file" as FileId;
    const originalFile: BinaryFileData = {
      id: fileId,
      mimeType: MIME_TYPES.png,
      dataURL: "data:image/png;base64,original" as DataURL,
      created: 1,
    };
    const replacementFile: BinaryFileData = {
      ...originalFile,
      dataURL: "data:image/png;base64,replacement" as DataURL,
      created: 2,
    };
    const brokenFile: BinaryFileData = {
      ...originalFile,
      dataURL: "data:image/png;base64,broken" as DataURL,
      created: 3,
    };

    const existingImage = document.createElement("img");
    h.app.imageCache.set(fileId, {
      image: existingImage,
      mimeType: MIME_TYPES.png,
    });
    h.app.files = { [fileId]: originalFile };

    const createImageSpy = vi
      .spyOn(h.app.renderEnvironment, "createImage")
      .mockImplementation(() => {
        const img = document.createElement("img");
        let currentSrc = "";
        Object.defineProperty(img, "src", {
          get: () => currentSrc,
          set: (value: string) => {
            currentSrc = value;
            queueMicrotask(() => {
              if (value.includes("broken")) {
                img.onerror?.(new Event("error"));
              } else {
                img.onload?.(new Event("load"));
              }
            });
          },
        });
        return img;
      });

    try {
      act(() => {
        h.app.api.replaceFiles([replacementFile]);
      });
      await waitFor(() => {
        expect(h.app.imageCache.get(fileId)?.image).not.toBe(existingImage);
      });
      expect(h.app.api.getFiles()[fileId]).toEqual(replacementFile);

      const swappedImage = h.app.imageCache.get(fileId)?.image;
      act(() => {
        h.app.api.replaceFiles([brokenFile]);
      });
      await waitFor(() => {
        expect(h.app.api.getFiles()[fileId]).toEqual(replacementFile);
      });
      expect(h.app.imageCache.get(fileId)?.image).toBe(swappedImage);
    } finally {
      createImageSpy.mockRestore();
    }
  });

  it("does not expose the legacy scrollToContent imperative API", async () => {
    await render(<Excalidraw />);

    expect(h.app.api).not.toHaveProperty("scrollToContent");
    expect(h.app.api).toHaveProperty("setViewport");
  });

  it("anchors wheel zoom to the current wheel position after focus changes", async () => {
    mockBoundingClientRect();

    try {
      await render(<Excalidraw handleKeyboardGlobally />);
      await waitFor(() => expect(h.state.width).toBe(200));

      // Simulate a pointer cache left behind before the window lost focus.
      h.app.viewport.lastPosition.x = 20;
      h.app.viewport.lastPosition.y = 20;

      const wheelPosition = { clientX: 160, clientY: 70 };
      const scenePointBefore = viewportCoordsToSceneCoords(
        wheelPosition,
        h.state,
      );

      fireEvent.wheel(GlobalTestState.interactiveCanvas, {
        ...wheelPosition,
        ctrlKey: true,
        deltaY: -10,
      });

      const scenePointAfter = viewportCoordsToSceneCoords(
        wheelPosition,
        h.state,
      );
      expect(scenePointAfter.x).toBeCloseTo(scenePointBefore.x);
      expect(scenePointAfter.y).toBeCloseTo(scenePointBefore.y);
      expect(h.app.viewport.lastPosition).toEqual({ x: 160, y: 70 });
    } finally {
      restoreOriginalGetBoundingClientRect();
    }
  });
});
