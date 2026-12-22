import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import type { LinkedDirectorySnapshot } from "../../shared/linkedDirectories";
import type { ProjectAssetItem } from "../projectAssetList";
import { AgentBoardMaterialsDrawer } from "./AgentBoardMaterialsDrawer";

const makeCanvasItems = (): ProjectAssetItem[] => [
  {
    id: "img-on-board",
    fileId: "img-on-board",
    kind: "image",
    title: "hero-render.png",
    sourceType: "imported",
    sourceLabel: "导入",
    providerLabel: null,
    createdAt: 200,
    timeLabel: "10:00",
    sizeLabel: "800 × 600",
    statusLabels: ["画布上"],
    thumbnailDataUrl: null,
    searchText: "hero-render.png",
  },
  {
    id: "img-off-board",
    fileId: "img-off-board",
    kind: "image",
    title: "removed-render.png",
    sourceType: "imported",
    sourceLabel: "导入",
    providerLabel: null,
    createdAt: 100,
    timeLabel: "09:00",
    sizeLabel: "800 × 600",
    statusLabels: ["未使用"],
    thumbnailDataUrl: null,
    searchText: "removed-render.png",
  },
  {
    id: "html:presentation-1.html",
    kind: "html",
    asset: "presentation-1.html",
    title: "interactive-demo.html",
    elementIds: ["el-html-1"],
    createdAt: 300,
    timeLabel: "10:05",
    sizeLabel: "24 KB",
    sourceLabel: "HTML 演示",
    providerLabel: null,
    statusLabels: ["画布上"],
    searchText: "interactive-demo.html html",
  },
  {
    id: "markdown:notes/el-md-1",
    kind: "markdown",
    asset: "notes/el-md-1",
    title: "设计评审结论",
    elementIds: ["el-md-1"],
    createdAt: 250,
    timeLabel: "",
    sizeLabel: "",
    sourceLabel: "Markdown",
    providerLabel: null,
    statusLabels: ["画布上"],
    searchText: "设计评审结论 markdown",
  },
];

const linkedSnapshot: LinkedDirectorySnapshot = {
  roots: [
    {
      id: "root-1",
      name: "Agent Deliverables",
      linked: true,
      paused: false,
      status: "ready",
      rules: {
        recursive: true,
        all: false,
        includeTypes: "",
        excludeTypes: "",
        includePaths: "",
        excludePaths: "",
      },
    },
  ],
  files: [
    {
      id: "11111111-2222-3333-4444-555555555555",
      rootId: "root-1",
      relative: "concept-v2.html",
      kind: "html",
      size: 16384,
      modifiedAt: 1000,
      revision: "rev-1",
      listed: true,
      pinned: false,
      status: "ready",
    },
  ],
  folders: [],
};

describe("AgentBoardMaterialsDrawer", () => {
  it("lists strictly live on-canvas items (1:1), tracks selectedElementIds, locates and triggers Quick Look", () => {
    const onLocateItem = vi.fn();
    const onQuickLookItem = vi.fn();
    render(
      <AgentBoardMaterialsDrawer
        open={true}
        onOpenChange={vi.fn()}
        items={makeCanvasItems()}
        onBoardImageFileIds={new Set(["img-on-board"])}
        selectedElementIds={{ "el-html-1": true }}
        onLocateItem={onLocateItem}
        onQuickLookItem={onQuickLookItem}
      />,
    );

    expect(screen.getByText("hero-render.png")).toBeTruthy();
    expect(screen.getByText("interactive-demo.html")).toBeTruthy();
    expect(screen.getByText("设计评审结论")).toBeTruthy();
    // Removed / off-board images must NOT appear in the canvas list.
    expect(screen.queryByText("removed-render.png")).toBeNull();

    const htmlButton = screen
      .getByText("interactive-demo.html")
      .closest("button");
    expect(htmlButton?.getAttribute("aria-current")).toBe("true");

    fireEvent.click(screen.getByText("interactive-demo.html"));
    expect(onLocateItem).toHaveBeenCalledWith(
      expect.objectContaining({ id: "html:presentation-1.html" }),
    );

    fireEvent.click(
      screen.getByRole("button", { name: /全屏预览: interactive-demo.html/ }),
    );
    expect(onQuickLookItem).toHaveBeenCalledWith(
      expect.objectContaining({ id: "html:presentation-1.html" }),
    );
  });

  it("loads linked directories without looping on fresh JSON snapshots, refreshes on window focus and refreshKey, and places a file onto the canvas", async () => {
    const readLinkedDirectories = vi.fn(() =>
      Promise.resolve(structuredClone(linkedSnapshot)),
    );
    const onPlaceLinkedFile = vi.fn().mockResolvedValue(undefined);

    const { rerender } = render(
      <AgentBoardMaterialsDrawer
        open={true}
        onOpenChange={vi.fn()}
        items={makeCanvasItems()}
        onBoardImageFileIds={new Set(["img-on-board"])}
        onLocateItem={vi.fn()}
        readLinkedDirectories={readLinkedDirectories}
        onPlaceLinkedFile={onPlaceLinkedFile}
        refreshKey={0}
      />,
    );

    await waitFor(() => {
      expect(readLinkedDirectories).toHaveBeenCalledTimes(1);
    });

    fireEvent.click(screen.getByRole("tab", { name: /关联目录/ }));

    await waitFor(() => {
      expect(screen.getByText("Agent Deliverables")).toBeTruthy();
      expect(screen.getByText("concept-v2.html")).toBeTruthy();
    });

    // Give React several ticks to prove the Linked tab does NOT loop on fresh snapshot objects.
    await new Promise((resolve) => setTimeout(resolve, 40));
    expect(readLinkedDirectories).toHaveBeenCalledTimes(2);

    fireEvent(window, new Event("focus"));
    await waitFor(() => {
      expect(readLinkedDirectories).toHaveBeenCalledTimes(3);
    });

    rerender(
      <AgentBoardMaterialsDrawer
        open={true}
        onOpenChange={vi.fn()}
        items={makeCanvasItems()}
        onBoardImageFileIds={new Set(["img-on-board"])}
        onLocateItem={vi.fn()}
        readLinkedDirectories={readLinkedDirectories}
        onPlaceLinkedFile={onPlaceLinkedFile}
        refreshKey={1}
      />,
    );
    await waitFor(() => {
      expect(readLinkedDirectories).toHaveBeenCalledTimes(4);
    });

    fireEvent.click(screen.getByRole("button", { name: "放上画布" }));

    await waitFor(() => {
      expect(onPlaceLinkedFile).toHaveBeenCalledWith(linkedSnapshot.files[0]);
    });
  });
});
