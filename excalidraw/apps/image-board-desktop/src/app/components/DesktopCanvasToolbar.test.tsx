import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { DesktopCanvasToolbar } from "./DesktopCanvasToolbar";

afterEach(() => {
  cleanup();
});

describe("DesktopCanvasToolbar", () => {
  it("selects primary tools and remembers the last active shape", () => {
    const onSelectTool = vi.fn();
    const { rerender } = render(
      <DesktopCanvasToolbar
        activeToolType="selection"
        toolLocked={false}
        onSelectTool={onSelectTool}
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
