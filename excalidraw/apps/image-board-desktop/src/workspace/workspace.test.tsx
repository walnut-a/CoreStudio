import React from "react";
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { KernelHttpClient } from "../client/kernelClient";
import { markdownExcerpt, renderSafeMarkdown } from "./markdownRender";
import { MarkdownBody } from "./MarkdownBody";
import { cardOf, noteCard } from "../../kernel/cards";
import { WorkspaceProvider } from "../ui/Workspace";
import { paneTitles } from "../ui/paneTitles";
import { createWorkspace, type GridPane } from "../ui/workspaceState";
import { MaterialsBrowser, type CanvasMaterialItem } from "./MaterialsBrowser";
import { QuickLookModal } from "./QuickLookModal";
import { ImageInfoCard } from "./InspectorPanel";
import { Comparison, fittedSize } from "./comparison";
import { buildBrowseLayout } from "./browseLayout";
import * as historyModule from "./generationHistory";
import { generationHistory, generationLineage } from "./generationHistory";
import { SplitPaneViewer, type PreviewTarget } from "./SplitPaneViewer";

describe("CoreStudio v2 Workspace (M3)", () => {
  it("uses image-relative coordinates and releases comparison listeners", () => {
    expect(fittedSize(600, 300, 1)).toEqual({ w: 300, h: 300 });
    expect(fittedSize(300, 600, 2)).toEqual({ w: 300, h: 150 });
    const pair = new Comparison();
    const seen = vi.fn();
    const off = pair.subscribe(seen);
    pair.publish({ scale: 2, x: .3, y: .2 });
    expect(pair.snapshot()?.scale).toBe(2);
    off();
    pair.publish(null);
    expect(seen).toHaveBeenCalledTimes(1);
  });

  it("fits more assets at compact density and stays within the gallery bounds", () => {
    const ratios = Array.from({ length: 120 }, (_, i) => .4 + (i % 7) / 3);
    const compact = buildBrowseLayout(ratios, 380, .6);
    const large = buildBrowseLayout(ratios, 380, 2);
    expect(compact.totalHeight).toBeLessThan(large.totalHeight);
    expect([...compact.tiles, ...large.tiles].every(t => t.left + t.width < 380.01)).toBe(true);
  });

  it("packs narrow gallery rows without clipping or distorting square references", () => {
    const { tiles, totalHeight } = buildBrowseLayout([1, 1, 1, 1], 288);
    expect(tiles.map(tile => [tile.left, tile.top])).toEqual([[0, 0], [148, 0], [0, 148], [148, 148]]);
    expect(tiles.every(tile => tile.width === 140 && tile.height === 140)).toBe(true);
    expect(totalHeight).toBe(288);
  });
  it("keeps TXT literal across rendering and distinguishes file imports from Markdown titles", () => {
    const source = "# 评审\n  **材料**\t<样品>\n<img src='missing.png'>\n";
    const view = render(<MarkdownBody inline={source} plainText />);
    expect(view.container.textContent).toBe(source);
    expect(view.container.querySelector("img, strong, h1")).toBeNull();
    view.rerender(<MarkdownBody inline={source} />);
    expect(view.container.querySelector("h1")?.textContent).toBe("评审");
    expect(cardOf(noteCard(source, "design.txt"))?.kind).toBe("markdown");
    const file = noteCard(source, "a".repeat(50) + ".TXT", "text");
    expect(cardOf(JSON.parse(JSON.stringify(file)))).toMatchObject({ kind: "text", markdown: source });
    const id = "12345678-1234-1234-1234-123456789012";
    expect(cardOf({ link: `https://file.corestudio.invalid/files/${id}/a.txt` })?.kind).toBe("text");
    expect(cardOf({ link: `https://source.corestudio.invalid/${id}`, customData: { presentationName: "a.TXT" } })?.kind).toBe("text");
  });

  it("sanitizes untrusted tags in renderSafeMarkdown while preserving formatted Markdown", () => {
    const html = renderSafeMarkdown(
      "# 方案评审\n\n- **要点 1**\n\n<script>alert(1)</script><iframe src='https://evil.test'></iframe>",
    );
    expect(html).toContain("<h1>方案评审</h1>");
    expect(html).toContain("<strong>要点 1</strong>");
    expect(html).not.toContain("<script");
    expect(html).not.toContain("<iframe");
  });

  it("keeps preview text readable and bounded without including scripts or link destinations", () => {
    const excerpt = markdownExcerpt("# 样机评审\n\n- **结构**已确认\n- [方案](https://example.com)\n\n<script>bad()</script>");
    expect(excerpt).toBe("样机评审 · 结构已确认 · 方案");
    expect(markdownExcerpt("文".repeat(10000)).length).toBeLessThanOrEqual(160);
    expect(markdownExcerpt("短句\n".repeat(100))).toBe("短句 · 短句 · 短句 · 短句 · 短句 · 短句…");
  });

  it("expands image info in place and keeps expansion, not stale content, on navigation", () => {
    const client = new KernelHttpClient("http://127.0.0.1:60910", "tok");
    vi.spyOn(client, "fetchAssetBlob").mockImplementation(() => new Promise(() => {}));
    const first = {
      fileId: "a", mimeType: "image/png", assetPath: "a.png", createdAt: "",
      width: 900, height: 600, prompt: "设计草图".repeat(60), model: "first-model",
    };
    const second = { ...first, fileId: "b", prompt: "第二张图", model: "second-model" };
    const copy = vi.fn();
    const reuse = vi.fn();
    const card = (record: typeof first) => (
      <ImageInfoCard client={client} projectId="project" isDesktop
        imageRecord={record} allImageRecords={{ a: first, b: second }}
        onCopyText={copy} onReuseGeneration={reuse} />
    );
    const view = render(card(first));
    expect(view.queryByText(first.model)).toBeNull();
    fireEvent.click(view.getByLabelText("复制完整提示词"));
    expect(copy).toHaveBeenCalledWith(first.prompt, "提示词");
    fireEvent.click(view.getByText("更多信息"));
    expect(view.getByText(first.model)).toBeTruthy();
    view.rerender(card(second));
    expect(view.queryByText(first.model)).toBeNull();
    expect(view.getByText(second.model)).toBeTruthy();
    fireEvent.click(view.getByText("基于此参数再生成"));
    expect(reuse).toHaveBeenCalledWith(second);
    fireEvent.click(view.getByText("收起信息"));
    expect(view.getByText("更多信息").getAttribute("aria-expanded")).toBe("false");
    view.unmount();
  });

  it("keeps original titles intact and disambiguates compact prompt titles", () => {
    const record = { fileId: "a", assetPath: "a.png", mimeType: "image/png", width: 20, height: 10,
      prompt: "一台桌面级五轴CNC机器，精致、小型化", createdAt: "" };
    const targets: PreviewTarget[] = ["a", "b", "c"].map(id => ({ key: id, source: "canvas", kind: "image",
      fileId: id, elementId: id, title: record.prompt }));
    expect(paneTitles(targets, { a: record, b: { ...record, fileId: "b" },
      c: { ...record, fileId: "c", fileName: "方案三.png" } }))
      .toEqual(["桌面级五轴CNC机器 · 01", "桌面级五轴CNC机器 · 02", "方案三.png"]);
    expect(targets[0]?.title).toBe(record.prompt);
  });

  it("shows each generated asset once, including results no longer on the canvas", () => {
    const base = { fileId: "a", assetPath: "a.png", mimeType: "image/png", width: 20, height: 10,
      sourceType: "generated", createdAt: "2026-01-01" };
    const rows = generationHistory({ a: base, b: { ...base, fileId: "b", createdAt: "2026-02-01" },
      c: { ...base, fileId: "c", sourceType: "imported" } }, ["one", "two"].map(id => ({
        id, elementId: id, fileId: "a", kind: "image", title: id, meta: "",
      })));
    expect(rows.map(row => row.fileId)).toEqual(["b", "a"]);
    expect(rows[0]?.elementId).toBe("");
    expect(rows[1]?.elementId).toBeTruthy();
  });

  it("follows multiple generations without siblings, missing links or loops", () => {
    const base = { fileId: "a", assetPath: "a.png", mimeType: "image/png", width: 20, height: 10, createdAt: "" };
    const b = { ...base, fileId: "b", parentFileId: "a" };
    const c = { ...base, fileId: "c", referenceFileIds: ["b", "b", "unknown"] };
    const graph = generationLineage({ a: base, b, c,
      sibling: { ...b, fileId: "sibling" },
      d: { ...base, fileId: "d", referenceFileIds: ["c", "e"] },
      e: { ...base, fileId: "e", parentFileId: "d" },
    }, c);
    expect(graph.ancestors.map(n => [n.record.fileId, n.depth])).toEqual([["a", 2], ["b", 1]]);
    expect(graph.descendants.map(n => [n.record.fileId, n.depth])).toEqual([["d", 1], ["e", 2]]);
  });

  it("can reuse an earlier version directly from the lineage card", () => {
    const client = new KernelHttpClient("http://127.0.0.1:60910", "tok");
    vi.spyOn(client, "fetchAssetBlob").mockImplementation(() => new Promise(() => {}));
    const a = { fileId: "a", assetPath: "a.png", mimeType: "image/png", width: 20, height: 10,
      prompt: "原版", sourceType: "generated", createdAt: "" };
    const b = { ...a, fileId: "b", prompt: "新版", parentFileId: "a" };
    const reuse = vi.fn();
    const view = render(<ImageInfoCard client={client} projectId="proj" isDesktop
      imageRecord={b} allImageRecords={{ a, b }} onCopyText={vi.fn()} onReuseGeneration={reuse} />);
    fireEvent.click(view.getByText("生成脉络"));
    fireEvent.click(view.getAllByText("从此版再生成")[0]!);
    expect(reuse).toHaveBeenCalledWith(a);
    fireEvent.click(view.getByText("← 图片信息"));
    expect(view.getByText("参考图片")).toBeTruthy();
    view.unmount();
  });

  it("关联文件夹支持拖放、路径重试和取消，普通文件不建立关联", async () => {
    const state = createWorkspace();
    const link = vi.fn(async (_paths?: string[]) => ["r1"]);
    const place = vi.fn();
    const { container } = render(
      <WorkspaceProvider workspace={{ state, dispatch: vi.fn() }}>
        <MaterialsBrowser pane={state.panes[1] as GridPane} projectId="demo" isDesktop
          client={new KernelHttpClient("http://localhost", "test")} selectedIds={[]} canvasItems={[]}
          linked={{ roots: [{ id: "r1", name: "草图", status: "ready", linked: true, fileCount: 0 }], files: [] }}
          onLinkDirectory={link} onManageLinked={vi.fn()} onUnlinkDirectory={vi.fn()} onNotice={vi.fn()}
          onRefreshLinked={vi.fn()} onPlaceLinkedFiles={place} onLocateCanvasItem={vi.fn()}
          onSplitCanvasItems={vi.fn()} onSplitLinkedFiles={vi.fn()} onQuickLookCanvasItem={vi.fn()}
          onQuickLookLinkedFile={vi.fn()} />
      </WorkspaceProvider>,
    );
    const pane = container.querySelector('[data-kind="grid"]')!;
    const file = (name: string, isDirectory: boolean) => ({
      kind: "file", webkitGetAsEntry: () => ({ isDirectory }), getAsFile: () => new File([], name),
    });
    const items = [file("草图", true), file("图.png", false), file("CMF", true), file("CMF", true)];
    vi.stubGlobal("corestudioHost", { getPathForFile: (f: File) => "/设计/" + f.name });
    try {
      const dataTransfer = { items, types: ["Files"], files: items.map(i => i.getAsFile()) };
      fireEvent.dragOver(pane, { dataTransfer });
      fireEvent.drop(pane, { dataTransfer });
      await waitFor(() => expect(link).toHaveBeenCalledWith(["/设计/草图", "/设计/CMF"]));
      expect(link).toHaveBeenCalledTimes(1);
      expect(place).not.toHaveBeenCalled();
    } finally {
      vi.unstubAllGlobals();
    }
    const menu = container.querySelector(".materials-source")!;
    const openPath = () => {
      fireEvent.click(menu);
      fireEvent.click(screen.getByText("通过路径添加…"));
      return screen.getByRole("textbox", { name: "文件夹路径" });
    };
    fireEvent.keyDown(openPath(), { key: "Escape" });
    expect(screen.queryByRole("textbox")).toBeNull();
    const input = openPath();
    link.mockRejectedValueOnce(new Error("找不到文件夹"));
    fireEvent.change(input, { target: { value: "  '/设计/草 图'  " } });
    fireEvent.click(screen.getByRole("button", { name: "添加" }));
    expect(await screen.findByText("找不到文件夹")).toBeTruthy();
    expect(link).toHaveBeenLastCalledWith(["/设计/草 图"]);
    fireEvent.click(screen.getByRole("button", { name: "添加" }));
    await waitFor(() => expect(screen.queryByRole("textbox")).toBeNull());
    expect(menu.textContent).toContain("草图");
  });

  it("windows the material list and acts on the visible project or linked item", () => {
    const client = new KernelHttpClient("http://127.0.0.1:60910", "tok");
    const state = createWorkspace();
    const items: CanvasMaterialItem[] = Array.from(
      { length: 1000 },
      (_, i) => ({
        id: "md:" + i,
        elementId: "el-" + i,
        kind: i === 1 ? "text" : i === 2 ? "html" : "markdown",
        title: "Note " + i,
        meta: "Markdown",
      }),
    );
    const onLocate = vi.fn();
    const onSplit = vi.fn();
    const onQuickLook = vi.fn();
    const onPlaceLinked = vi.fn();
    const historyBuild = vi.spyOn(historyModule, "generationHistory");
    const { container } = render(
      <WorkspaceProvider workspace={{ state, dispatch: vi.fn() }}>
        <MaterialsBrowser
          pane={state.panes[1] as GridPane}
          onNotice={vi.fn()}
          onManageLinked={vi.fn()}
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
          onSplitCanvasItems={onSplit}
          onQuickLookCanvasItem={onQuickLook}
          onLinkDirectory={vi.fn()}
          onUnlinkDirectory={vi.fn()}
          onRefreshLinked={vi.fn()}
          onPlaceLinkedFiles={onPlaceLinked}
          onSplitLinkedFiles={vi.fn()}
          onQuickLookLinkedFile={vi.fn()}
        />
      </WorkspaceProvider>,
    );

    expect(container.querySelectorAll("[data-source-row]").length).toBeLessThan(
      25,
    );
    const filter = screen.getByRole("button", { name: "筛选素材" });
    fireEvent.click(filter);
    fireEvent.click(screen.getByRole("button", { name: "文档" }));
    expect(screen.getByText("Note 0")).toBeTruthy();
    expect(screen.getByText("Note 1")).toBeTruthy();
    expect(screen.queryByText("Note 2")).toBeNull();
    fireEvent.click(filter);
    fireEvent.click(screen.getByRole("button", { name: "全部素材" }));
    const search = screen.getByRole("button", { name: "搜索素材" });
    fireEvent.click(search);
    fireEvent.change(screen.getByRole("searchbox"), { target: { value: "Note 999" } });
    expect(screen.queryByText("Note 0")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "取消搜索" }));
    expect(screen.queryByRole("searchbox")).toBeNull();
    expect(document.activeElement).toBe(search);
    expect(historyBuild).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "AI 生成" }));
    expect(historyBuild).toHaveBeenCalledTimes(1);
    expect(screen.getByText("当前项目还没有 AI 生成图片")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "项目素材" }));
    fireEvent.click(search);
    fireEvent.change(screen.getByRole("searchbox"), { target: { value: "Note 999" } });
    fireEvent.keyDown(screen.getByRole("searchbox"), { key: "Enter" });
    fireEvent.click(screen.getByRole("button", { name: "清除搜索" }));
    const first = screen.getByText("Note 0");
    fireEvent.click(first);
    expect(onLocate).toHaveBeenCalledWith(items[0]);
    fireEvent.click(container.querySelector(".v2-row-icon-btn")!);
    expect(onSplit).toHaveBeenCalledWith([items[0]]);
    fireEvent.scroll(container.querySelector(".v2-materials-content--list")!, {
      target: { scrollTop: 61800 },
    });
    expect(screen.queryByText("Note 0")).toBeNull();
    fireEvent.doubleClick(screen.getByText("Note 999"));
    expect(onQuickLook).toHaveBeenCalledWith(items[999]);

    fireEvent.click(container.querySelector(".materials-source")!);
    fireEvent.click(
      screen.getByRole("menuitemradio", { name: /Deliverables/ }),
    );
    expect(historyBuild).toHaveBeenCalledTimes(1);
    historyBuild.mockRestore();
    fireEvent.click(screen.getByTitle("复制副本放上画布"));
    expect(onPlaceLinked).toHaveBeenCalledWith([
      expect.objectContaining({ id: "lf-1", name: "spec.md" }),
    ]);
  });

  it("shares repeated linked image reads and releases URLs on mode changes, including late responses", async () => {
    const client = new KernelHttpClient("http://localhost", "test");
    const source = "![one](fig.png)\n\n![two](fig.png)\n\n![missing](gone.png)";
    vi.spyOn(client, "fetchDocumentText").mockResolvedValue(source);
    let finish!: (blob: Blob) => void;
    const image = vi.spyOn(client, "fetchDocumentImage").mockImplementation(async (_, __, src) => {
      if (src === "gone.png") throw Error("excluded");
      return new Blob(["sample"], { type: "image/png" });
    });
    const create = vi.spyOn(URL, "createObjectURL").mockReturnValue("blob:doc-image");
    const revoke = vi.spyOn(URL, "revokeObjectURL").mockImplementation(() => {});
    const props = { client, projectId: "p", asset: "linked_doc" };
    const view = render(<MarkdownBody {...props} />);
    try {
      await waitFor(() => expect(view.container.querySelectorAll('img[src="blob:doc-image"]')).toHaveLength(2));
      expect(image).toHaveBeenCalledTimes(2);
      expect(view.container.querySelector('img[alt="missing"]')?.hasAttribute("src")).toBe(false);
      view.rerender(<MarkdownBody {...props} plainText />);
      expect(revoke).toHaveBeenCalledWith("blob:doc-image");
      expect(view.container.textContent).toBe(source);
      image.mockImplementationOnce(() => new Promise<Blob>(resolve => { finish = resolve; }));
      view.rerender(<MarkdownBody {...props} />);
      view.unmount();
      expect(image.mock.calls[2][3].aborted).toBe(true);
      await act(async () => { finish(new Blob()); });
      expect(create).toHaveBeenCalledTimes(1);
      const copy = render(<MarkdownBody inline={source} client={client} projectId="p" />);
      expect(image).toHaveBeenCalledTimes(4);
      copy.unmount();
    } finally {
      create.mockRestore();
      revoke.mockRestore();
    }
  });

  it("switches document views locally without rewriting or refetching the file", async () => {
    const client = new KernelHttpClient("http://localhost", "test");
    const read = vi.spyOn(client, "fetchDocumentText").mockResolvedValue("# 原文\n\n**内容**");
    const pane: PreviewTarget = { source: "linked", key: "linked:1", kind: "text", fileId: "1", title: "a.txt", relative: "a.txt" };
    const split = render(<SplitPaneViewer client={client} projectId="p" pane={pane}
      onClose={vi.fn()} onQuickLook={vi.fn()} />);
    await screen.findByText(/# 原文/);
    fireEvent.click(screen.getByRole("button", { name: "格式化阅读" }));
    expect(split.container.querySelector("h1")?.textContent).toBe("原文");
    fireEvent.click(screen.getByRole("button", { name: "查看原文" }));
    expect(split.container.querySelector("article")?.textContent).toBe("# 原文\n\n**内容**");
    expect(read).toHaveBeenCalledTimes(1);
    expect(pane.kind).toBe("text");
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
    const source = document.createElement("button");
    document.body.appendChild(source);
    source.focus();
    const { unmount } = render(
      <QuickLookModal
        client={client}
        projectId="proj-1"
        items={targets}
        activeIndex={0}
        onIndexChange={onIndexChange}
        onClose={onClose}
      />,
    );

    expect(screen.queryByText(/First Note/)).toBeNull();
    const dialog = screen.getByRole("dialog", { name: /First Note/ });
    expect(document.activeElement).toBe(dialog);
    expect(dialog.querySelector(".file-view-heading")).toBeNull();
    expect(dialog.querySelector('.v2-lightbox-top-actions [aria-keyshortcuts="Escape"]')).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "查看原文" }));
    expect(dialog.querySelector("article")?.textContent).toBe("# First");
    fireEvent.click(screen.getByRole("button", { name: "格式化阅读" }));
    expect(dialog.querySelector("h1")?.textContent).toBe("First");
    fireEvent.keyDown(dialog, { key: "ArrowRight" });
    expect(onIndexChange).toHaveBeenCalledWith(1);

    fireEvent.keyDown(dialog, { key: "Escape" });
    expect(onClose).toHaveBeenCalledTimes(1);
    unmount();
    expect(document.activeElement).toBe(source);
    source.remove();
  });
});
