import { fireEvent, queryByTestId, queryByText } from "@testing-library/react";
import React from "react";

import {
  KEYS,
  MIME_TYPES,
  viewportCoordsToSceneCoords,
} from "@excalidraw/common";

import type { FileId } from "@excalidraw/element/types";

import { Excalidraw } from "../index";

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
