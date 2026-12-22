import React from "react";
import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { KernelHttpClient } from "../client/kernelClient";
import { renderSafeMarkdown } from "./markdownRender";
import { MaterialsDrawer, type CanvasMaterialItem } from "./MaterialsDrawer";
import { QuickLookModal } from "./QuickLookModal";
import type { PreviewTarget } from "./SplitPaneViewer";

describe("CoreStudio v2 Workspace (M3)", () => {
  it("sanitizes untrusted tags in renderSafeMarkdown while preserving formatted Markdown", () => {
    const html = renderSafeMarkdown(
      "# 方案评审\n\n- **要点 1**\n\n<script>alert(1)</script><iframe src='https://evil.test'></iframe>",
    );
    expect(html).toContain("<h1>方案评审</h1>");
    expect(html).toContain("<strong>要点 1</strong>");
    expect(html).not.toContain("<script");
    expect(html).not.toContain("<iframe");
  });

  it("renders canvas materials and linked directories with hover Quick Look, Split, and Place actions", () => {
    const client = new KernelHttpClient("http://127.0.0.1:60910", "tok");
    const items: CanvasMaterialItem[] = [
      {
        id: "html:el-1",
        elementId: "el-1",
        assetRef: "demo.html",
        kind: "html",
        title: "交互演示.html",
        meta: "HTML 演示",
      },
    ];
    const onLocate = vi.fn();
    const onSplit = vi.fn();
    const onQuickLook = vi.fn();
    const onPlaceLinked = vi.fn();

    const { rerender } = render(
      <MaterialsDrawer
        open={true}
        tab="canvas"
        onTabChange={vi.fn()}
        search=""
        onSearchChange={vi.fn()}
        client={client}
        projectId="proj-1"
        isDesktop={true}
        canvasItems={items}
        selectedIds={["el-1"]}
        linked={{
          roots: [
            {
              id: "r1",
              name: "Deliverables",
              status: "ready",
              linked: true,
              fileCount: 1,
            },
          ],
          files: [
            {
              id: "lf-1",
              rootId: "r1",
              relative: "spec.md",
              name: "spec.md",
              kind: "markdown",
              mimeType: "text/markdown",
              size: 120,
              modifiedAt: 1000,
              revision: "120:1000",
              listed: true,
              status: "ready",
            },
          ],
        }}
        onLocateCanvasItem={onLocate}
        onSplitCanvasItem={onSplit}
        onQuickLookCanvasItem={onQuickLook}
        onLinkDirectory={vi.fn()}
        onUnlinkDirectory={vi.fn()}
        onRefreshLinked={vi.fn()}
        onPlaceLinkedFile={onPlaceLinked}
        onSplitLinkedFile={vi.fn()}
        onQuickLookLinkedFile={vi.fn()}
      />,
    );

    fireEvent.click(screen.getByText("交互演示.html"));
    expect(onLocate).toHaveBeenCalledWith(items[0]);

    fireEvent.click(screen.getByTitle("在分栏中并排打开"));
    expect(onSplit).toHaveBeenCalledWith(items[0]);

    fireEvent.click(screen.getByTitle("全屏预览 (Quick Look)"));
    expect(onQuickLook).toHaveBeenCalledWith(items[0]);

    rerender(
      <MaterialsDrawer
        open={true}
        tab="linked"
        onTabChange={vi.fn()}
        search=""
        onSearchChange={vi.fn()}
        client={client}
        projectId="proj-1"
        isDesktop={true}
        canvasItems={items}
        selectedIds={[]}
        linked={{
          roots: [
            {
              id: "r1",
              name: "Deliverables",
              status: "ready",
              linked: true,
              fileCount: 1,
            },
          ],
          files: [
            {
              id: "lf-1",
              rootId: "r1",
              relative: "spec.md",
              name: "spec.md",
              kind: "markdown",
              mimeType: "text/markdown",
              size: 120,
              modifiedAt: 1000,
              revision: "120:1000",
              listed: true,
              status: "ready",
            },
          ],
        }}
        onLocateCanvasItem={onLocate}
        onSplitCanvasItem={onSplit}
        onQuickLookCanvasItem={onQuickLook}
        onLinkDirectory={vi.fn()}
        onUnlinkDirectory={vi.fn()}
        onRefreshLinked={vi.fn()}
        onPlaceLinkedFile={onPlaceLinked}
        onSplitLinkedFile={vi.fn()}
        onQuickLookLinkedFile={vi.fn()}
      />,
    );

    fireEvent.click(screen.getByTitle("复制副本放上画布"));
    expect(onPlaceLinked).toHaveBeenCalledWith(
      expect.objectContaining({ id: "lf-1", name: "spec.md" }),
    );
  });

  it("navigates QuickLookModal with ArrowRight and closes on Escape", () => {
    const client = new KernelHttpClient("http://127.0.0.1:60910", "tok");
    const targets: PreviewTarget[] = [
      {
        key: "c1",
        source: "canvas",
        kind: "markdown",
        elementId: "el-1",
        markdown: "# First",
        title: "First Note",
      },
      {
        key: "c2",
        source: "canvas",
        kind: "markdown",
        elementId: "el-2",
        markdown: "# Second",
        title: "Second Note",
      },
    ];
    const onIndexChange = vi.fn();
    const onClose = vi.fn();
    render(
      <QuickLookModal
        client={client}
        projectId="proj-1"
        items={targets}
        activeIndex={0}
        onIndexChange={onIndexChange}
        onClose={onClose}
      />,
    );

    expect(screen.getByText("First Note")).toBeTruthy();
    fireEvent.keyDown(window, { key: "ArrowRight" });
    expect(onIndexChange).toHaveBeenCalledWith(1);

    fireEvent.keyDown(window, { key: "Escape" });
    expect(onClose).toHaveBeenCalledTimes(1);
  });
});
