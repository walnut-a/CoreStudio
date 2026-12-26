import React from "react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { resolvablePromise } from "@excalidraw/common";

import * as data from "../data/index";
import { Excalidraw } from "../index";
import { API } from "../tests/helpers/api";
import { act, render, waitFor } from "../tests/test-utils";

import {
  actionCopy,
  actionCopyAsPng,
  actionCopyAsSvg,
  actionCut,
  actionPaste,
  copyText,
} from "./actionClipboard";

const { h } = window;
const originalExecCommand = document.execCommand;
const originalClipboard = navigator.clipboard;
const originalClipboardItem = globalThis.ClipboardItem;

const setExecCommand = (
  execCommand: typeof document.execCommand | undefined,
) => {
  Object.defineProperty(document, "execCommand", {
    configurable: true,
    value: execCommand,
  });
};

afterEach(() => {
  setExecCommand(originalExecCommand);
  Object.defineProperty(navigator, "clipboard", {
    configurable: true,
    value: originalClipboard,
  });
  Object.defineProperty(globalThis, "ClipboardItem", {
    configurable: true,
    value: originalClipboardItem,
  });
  vi.restoreAllMocks();
});

describe("actionCut", () => {
  it("keeps selected elements when copying fails", async () => {
    await render(<Excalidraw />);
    setExecCommand(vi.fn().mockReturnValue(false));

    const rectangle = API.createElement({ type: "rectangle" });
    API.setElements([rectangle]);
    API.setSelectedElements([rectangle]);

    act(() => {
      h.app.actionManager.executeAction(actionCut, "contextMenu");
    });

    await waitFor(() => {
      expect(h.state.errorMessage).toBe("Error copying to clipboard.");
    });
    expect(h.elements[0].isDeleted).toBe(false);
  });
});

describe("project-aware clipboard hooks", () => {
  it("lets the host consume editable element copy", async () => {
    const onCopy = vi.fn().mockResolvedValue(false);
    const onCopyAsImage = vi.fn();
    await render(<Excalidraw onCopy={onCopy} onCopyAsImage={onCopyAsImage} />);
    setExecCommand(vi.fn().mockReturnValue(false));

    const rectangle = API.createElement({ type: "rectangle" });
    API.setElements([rectangle]);
    API.setSelectedElements([rectangle]);

    act(() => {
      h.app.actionManager.executeAction(actionCopy, "contextMenu");
    });

    await waitFor(() => expect(onCopy).toHaveBeenCalled());
    expect(onCopyAsImage).not.toHaveBeenCalled();
    expect(h.state.errorMessage).toBeNull();
  });

  it.each([
    ["png", actionCopyAsPng, "clipboard"],
    ["svg", actionCopyAsSvg, "clipboard-svg"],
  ] as const)(
    "exports the host's prepared %s selection and files",
    async (type, action, target) => {
      const write = vi.spyOn(data, "exportCanvas").mockResolvedValue(undefined);
      const prepared = {
        elements: [API.createElement({ type: "text", text: "Title" })],
        files: {},
      };
      const onCopyAsImage = vi.fn().mockResolvedValue(prepared);
      const onCopyAsPng = vi.fn();
      await render(
        <Excalidraw onCopyAsImage={onCopyAsImage} onCopyAsPng={onCopyAsPng} />,
      );
      const first = API.createElement({ type: "rectangle" });
      const other = API.createElement({ type: "ellipse" });
      API.setElements([first, other]);
      API.setSelectedElements([first]);

      act(() => h.app.actionManager.executeAction(action, "contextMenu"));
      await waitFor(() => expect(h.state.toast?.message).toBeTruthy());

      expect(onCopyAsImage).toHaveBeenCalledOnce();
      const input = onCopyAsImage.mock.calls[0][0];
      expect(input.type).toBe(type);
      expect(input.elements).toEqual([first]);
      expect(input.elements[0]).not.toBe(h.elements[0]);
      expect(input.renderEnvironment).toBe(h.app.renderEnvironment);
      expect(input.files).toBe(h.app.files);
      expect(onCopyAsPng).not.toHaveBeenCalled();
      expect(write).toHaveBeenCalledOnce();
      expect(write.mock.calls[0][0]).toBe(target);
      expect(write.mock.calls[0][1]).toBe(prepared.elements);
      expect(write.mock.calls[0][3]).toBe(prepared.files);
      expect(h.elements).toEqual([first, other]);
    },
  );

  it.each([
    ["PNG", actionCopyAsPng, "success"],
    ["PNG", actionCopyAsPng, "failure"],
    ["SVG", actionCopyAsSvg, "success"],
    ["SVG", actionCopyAsSvg, "failure"],
  ] as const)(
    "keeps a new selection after a slow $0 copy ($2)",
    async (_type, action, status) => {
      const write = vi.spyOn(data, "exportCanvas").mockResolvedValue(undefined);
      const ready = resolvablePromise<void>();
      const onCopyAsImage = vi.fn(async () => {
        await ready;
        if (status === "failure") {
          throw new Error("Original unavailable");
        }
        return { elements: [first], files: {} };
      });
      await render(<Excalidraw onCopyAsImage={onCopyAsImage} />);
      const first = API.createElement({ type: "rectangle" });
      const next = API.createElement({ type: "ellipse" });
      API.setElements([first, next]);
      API.setSelectedElements([first]);
      vi.spyOn(console, "error").mockImplementation(() => {});

      act(() => h.app.actionManager.executeAction(action, "commandPalette"));
      API.setSelectedElements([next]);
      await act(async () => ready.resolve());
      await waitFor(() => {
        if (status === "failure") {
          expect(h.state.errorMessage).toBe("Original unavailable");
          expect(write).not.toHaveBeenCalled();
        } else {
          expect(h.state.toast?.message).toBeTruthy();
          expect(write.mock.calls[0][1]).toEqual([first]);
        }
      });
      expect(h.state.selectedElementIds).toEqual({ [next.id]: true });
    },
  );

  it("leaves the clipboard and feedback to the host when it cancels image copy", async () => {
    const write = vi.spyOn(data, "exportCanvas").mockResolvedValue(undefined);
    const onCopyAsImage = vi.fn().mockResolvedValue(false);
    await render(<Excalidraw onCopyAsImage={onCopyAsImage} />);
    API.setElements([API.createElement({ type: "rectangle" })]);
    await act(async () => {
      await actionCopyAsSvg.perform(
        h.app.scene.getElementsIncludingDeleted(),
        h.state,
        undefined,
        h.app,
      );
    });
    expect(onCopyAsImage).toHaveBeenCalledOnce();
    expect(write).not.toHaveBeenCalled();
    expect(h.state.toast).toBeNull();
    expect(h.state.errorMessage).toBeNull();
  });

  it("lets the host prepare full-resolution files before PNG copy", async () => {
    const onCopyAsPng = vi.fn().mockResolvedValue({});
    Object.defineProperty(navigator, "clipboard", {
      configurable: true,
      value: { write: vi.fn().mockResolvedValue(undefined) },
    });
    Object.defineProperty(globalThis, "ClipboardItem", {
      configurable: true,
      value: class ClipboardItem {
        constructor(_items: Record<string, Blob>) {}
      },
    });
    await render(<Excalidraw onCopyAsPng={onCopyAsPng} />);

    const rectangle = API.createElement({ type: "rectangle" });
    API.setElements([rectangle]);
    API.setSelectedElements([rectangle]);

    act(() => {
      h.app.actionManager.executeAction(actionCopyAsPng, "contextMenu");
    });

    await waitFor(() => expect(onCopyAsPng).toHaveBeenCalled());
  });

  it("lets the host fall back when context-menu clipboard reads are denied", async () => {
    const onPaste = vi.fn().mockResolvedValue(false);
    const pasteFromClipboard = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, "clipboard", {
      configurable: true,
      value: {
        read: vi
          .fn()
          .mockRejectedValue(
            Object.assign(new Error("denied"), { name: "NotAllowedError" }),
          ),
        readText: vi
          .fn()
          .mockRejectedValue(
            Object.assign(new Error("denied"), { name: "NotAllowedError" }),
          ),
      },
    });

    await actionPaste.perform([], {} as any, null, {
      props: { onPaste },
      clipboard: { pasteFromClipboard },
    } as any);

    expect(pasteFromClipboard).toHaveBeenCalledOnce();
    expect(pasteFromClipboard).toHaveBeenCalledWith(
      expect.objectContaining({ clipboardData: expect.any(DataTransfer) }),
    );
  });
});

describe("copyText", () => {
  it("shows an error when selected text cannot be copied", async () => {
    await render(<Excalidraw />);
    setExecCommand(vi.fn().mockReturnValue(false));

    const text = API.createElement({ type: "text", text: "提示词" });
    API.setElements([text]);
    API.setSelectedElements([text]);

    act(() => {
      h.app.actionManager.executeAction(copyText, "contextMenu");
    });

    await waitFor(() => {
      expect(h.state.errorMessage).toBe("Couldn't copy to clipboard.");
    });
  });
});
