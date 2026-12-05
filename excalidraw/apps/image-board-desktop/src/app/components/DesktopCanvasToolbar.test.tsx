import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { DesktopCanvasToolbar } from "./DesktopCanvasToolbar";

afterEach(() => {
  cleanup();
});

describe("DesktopCanvasToolbar", () => {
  it("switches the active selection to lasso only for a pointer click", () => {
    const onSelectTool = vi.fn();
    render(
      <DesktopCanvasToolbar
        activeToolType="selection"
        toolLocked={false}
        onSelectTool={onSelectTool}
        onToggleToolLock={vi.fn()}
        onOpenMermaidDialog={vi.fn()}
        onStickyNotePointerDown={vi.fn()}
      />,
    );
    const selection = screen.getByTestId("desktop-toolbar-selection");
    fireEvent.click(selection, { detail: 1 });
    expect(onSelectTool).toHaveBeenLastCalledWith("lasso");
    fireEvent.click(selection, { detail: 0 });
    expect(onSelectTool).toHaveBeenLastCalledWith("selection");
  });

  it("arms the editor's sticky note drag on press and still selects on click", () => {
    const onSelectTool = vi.fn();
    const onStickyNotePointerDown = vi.fn();
    render(
      <DesktopCanvasToolbar
        activeToolType="rectangle"
        toolLocked={false}
        onSelectTool={onSelectTool}
        onToggleToolLock={vi.fn()}
        onOpenMermaidDialog={vi.fn()}
        onStickyNotePointerDown={onStickyNotePointerDown}
      />,
    );
    fireEvent.click(screen.getByTestId("desktop-toolbar-more-toggle"));
    const note = screen.getByTestId("desktop-toolbar-extra-stickynote");
    fireEvent.pointerDown(note);
    expect(onStickyNotePointerDown).toHaveBeenCalledOnce();
    expect(onSelectTool).not.toHaveBeenCalled();
    fireEvent.click(note);
    expect(onSelectTool).toHaveBeenCalledWith("stickynote");
  });

  it("selects primary tools and remembers the last active shape", () => {
    const onSelectTool = vi.fn();
    const { rerender } = render(
      <DesktopCanvasToolbar
        activeToolType="selection"
        toolLocked={false}
        onSelectTool={onSelectTool}
        onStickyNotePointerDown={vi.fn()}
        onToggleToolLock={vi.fn()}
        onOpenMermaidDialog={vi.fn()}
      />,
    );

    expect(
      screen.getByTestId("desktop-toolbar-selection").getAttribute("aria-pressed"),
    ).toBe("true");

    fireEvent.click(screen.getByTestId("desktop-toolbar-hand"));
    expect(onSelectTool).toHaveBeenLastCalledWith("hand");

    // Open shapes popover and choose arrow
    fireEvent.click(screen.getByTestId("desktop-toolbar-shapes-toggle"));
    fireEvent.click(screen.getByTestId("desktop-toolbar-shape-arrow"));
    expect(onSelectTool).toHaveBeenLastCalledWith("arrow");

    // Simulate Excalidraw switching to arrow, then back to selection
    rerender(
      <DesktopCanvasToolbar
        activeToolType="arrow"
        toolLocked={false}
        onSelectTool={onSelectTool}
        onStickyNotePointerDown={vi.fn()}
        onToggleToolLock={vi.fn()}
        onOpenMermaidDialog={vi.fn()}
      />,
    );
    expect(
      screen
        .getByTestId("desktop-toolbar-shape-active")
        .getAttribute("aria-pressed"),
    ).toBe("true");

    rerender(
      <DesktopCanvasToolbar
        activeToolType="selection"
        toolLocked={false}
        onSelectTool={onSelectTool}
        onStickyNotePointerDown={vi.fn()}
        onToggleToolLock={vi.fn()}
        onOpenMermaidDialog={vi.fn()}
      />,
    );

    // Clicking the main shape button activates the remembered shape ("arrow")
    fireEvent.click(screen.getByTestId("desktop-toolbar-shape-active"));
    expect(onSelectTool).toHaveBeenLastCalledWith("arrow");
  });

  it("opens more tools popover, handles extra tools, mermaid dialog, lock toggle, and Escape close", () => {
    const onSelectTool = vi.fn();
    const onToggleToolLock = vi.fn();
    const onOpenMermaidDialog = vi.fn();

    render(
      <DesktopCanvasToolbar
        activeToolType="frame"
        toolLocked={true}
        onSelectTool={onSelectTool}
        onStickyNotePointerDown={vi.fn()}
        onToggleToolLock={onToggleToolLock}
        onOpenMermaidDialog={onOpenMermaidDialog}
      />,
    );

    const moreTrigger = screen.getByTestId("desktop-toolbar-more-toggle");
    expect(moreTrigger.getAttribute("aria-pressed")).toBe("true");

    fireEvent.click(moreTrigger);
    expect(screen.getByTestId("desktop-toolbar-extra-frame").getAttribute("aria-checked")).toBe(
      "true",
    );

    fireEvent.click(screen.getByTestId("desktop-toolbar-extra-image"));
    expect(onSelectTool).toHaveBeenLastCalledWith("image");
    expect(screen.queryByTestId("desktop-toolbar-extra-image")).toBeNull();

    fireEvent.click(moreTrigger);
    fireEvent.click(screen.getByTestId("desktop-toolbar-mermaid"));
    expect(onOpenMermaidDialog).toHaveBeenCalledOnce();

    fireEvent.click(moreTrigger);
    fireEvent.click(screen.getByTestId("desktop-toolbar-lock"));
    expect(onToggleToolLock).toHaveBeenCalledOnce();

    fireEvent.click(moreTrigger);
    expect(screen.getByTestId("desktop-toolbar-lock")).toBeTruthy();
    fireEvent.keyDown(document, { key: "Escape" });
    expect(screen.queryByTestId("desktop-toolbar-lock")).toBeNull();
  });
});
