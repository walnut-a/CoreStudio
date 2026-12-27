import { readItems } from "../../kernel/sceneModel";
import React from "react";
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { KernelHttpClient } from "../client/kernelClient";
import { markdownExcerpt, renderSafeMarkdown } from "./markdownRender";
import { MarkdownBody } from "./MarkdownBody";
import { cardOf, htmlCard, noteCard } from "../../kernel/cards";
import { WorkspacePanel, WorkspaceProvider } from "../ui/Workspace";
import { paneTitles } from "../ui/paneTitles";
import { copy, DESKTOP_LANG_CODE, setActiveDesktopLocale } from "../ui/copy";
import { createWorkspace, type GridPane, updateWorkspace } from "../ui/workspaceState";
import { MaterialsBrowser, type CanvasMaterialItem } from "./MaterialsBrowser";
import { QuickLookModal } from "./QuickLookModal";
import { ImageInfoCard, InspectorPanel } from "./InspectorPanel";
import { Comparison, fittedSize } from "./comparison";
import { buildBrowseLayout } from "./browseLayout";
import * as historyModule from "./generationHistory";
import { generationHistory, generationLineage } from "./generationHistory";
import { SplitPaneViewer, type PreviewTarget } from "./SplitPaneViewer";

describe("CoreStudio v2 Workspace (M3)", () => {
  it("素材面板允许打开设置，同时保留画布快捷键隔离", () => {
    const state = createWorkspace();
    const shortcut = vi.fn();
    render(
      <div onKeyDown={shortcut}>
        <WorkspaceProvider workspace={{ state, dispatch: vi.fn() }}>
          <WorkspacePanel pane={state.panes[1]}>
            <button>素材</button>
          </WorkspacePanel>
        </WorkspaceProvider>
      </div>,
    );
    const target = screen.getByRole("button", { name: "素材" });
    fireEvent.keyDown(target, { key: "b", metaKey: true });
    fireEvent.keyDown(target, { key: "g", ctrlKey: true });
    fireEvent.keyDown(target, { key: "," });
    expect(shortcut).not.toHaveBeenCalled();
    fireEvent.keyDown(target, { key: ",", metaKey: true });
    fireEvent.keyDown(target, { key: ",", ctrlKey: true });
    expect(shortcut).toHaveBeenCalledTimes(2);
  });

  it("画廊大图打开时焦点留在预览内，翻页不中断，关闭后回到原素材", () => {
    const state = createWorkspace();
    const client = new KernelHttpClient("http://localhost", "test");
    vi.spyOn(client, "fetchAssetBlob").mockImplementation(() => new Promise(() => {}));
    const items: CanvasMaterialItem[] = ["A", "B"].map(id => ({
      id, elementId: id, fileId: id, title: id, kind: "image", meta: "",
    }));
    render(
      <WorkspaceProvider workspace={{ state, dispatch: vi.fn() }}>
        <button>画布工具</button>
        <MaterialsBrowser pane={{ ...state.panes[1] as GridPane, gallery: true }} projectId="demo" isDesktop
          client={client} selectedIds={[]} canvasItems={items} linked={{ roots: [], files: [] }}
          onNotice={vi.fn()} onManageLinked={vi.fn()}
          onLinkDirectory={vi.fn()} onUnlinkDirectory={vi.fn()} onRefreshLinked={vi.fn()}
          onPlaceLinkedFiles={vi.fn()} onLocateCanvasItem={vi.fn()} onSplitCanvasItems={vi.fn()}
          onSplitLinkedFiles={vi.fn()} onQuickLookCanvasItem={vi.fn()} onQuickLookLinkedFile={vi.fn()} />
      </WorkspaceProvider>,
    );
    const tile = screen.getAllByRole("option")[0]!;
    tile.focus();
    fireEvent.keyDown(tile, { key: "Enter" });
    const dialog = screen.getByRole("dialog", { name: "A" });
    expect(dialog.contains(document.activeElement)).toBe(true);
    const actions = dialog.querySelectorAll("button");
    const last = actions[actions.length - 1]!;
    last.focus();
    fireEvent.keyDown(last, { key: "Tab" });
    expect(document.activeElement).toBe(actions[0]);
    fireEvent.keyDown(document.activeElement!, { key: "ArrowRight" });
    expect(screen.getByRole("dialog", { name: "B" })).toBe(dialog);
    // Selecting an independent canvas control hands keyboard input back to the canvas.
    const canvasTool = screen.getByRole("button", { name: "画布工具" });
    canvasTool.focus();
    expect(fireEvent.keyDown(canvasTool, { key: "Tab" })).toBe(true);
    fireEvent.keyDown(canvasTool, { key: "Escape" });
    expect(screen.getByRole("dialog", { name: "B" })).toBe(dialog);
    expect(document.activeElement).toBe(canvasTool);
    actions[0]!.focus();
    fireEvent.keyDown(document.activeElement!, { key: "Escape" });
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(document.activeElement).toBe(tile);
  });

  it("画布、素材浏览器和网页只保留直接的窗口操作，图片菜单只管底部工具栏", () => {
    const files = [
      { id: "web", name: "介绍", asset: "01.html", kind: "html" as const },
      { id: "photo", name: "照片", asset: "02.png", kind: "image" as const },
    ];
    const state = updateWorkspace(createWorkspace(), { type: "open", files, ids: files.map(f => f.id) });
    const dispatch = vi.fn();
    const panes = (layout: typeof state) => (
      <WorkspaceProvider workspace={{ state: layout, dispatch }}>
        {layout.panes.map(pane => <WorkspacePanel key={pane.id} pane={pane}>{null}</WorkspacePanel>)}
      </WorkspaceProvider>
    );
    const view = render(panes(state));
    const button = (name: string) => screen.getByRole("button", { name });
    expect(screen.getAllByRole("button", { name: "窗口菜单" })).toHaveLength(1);
    fireEvent.click(button("全屏查看画布"));
    expect(dispatch).toHaveBeenLastCalledWith({ type: "solo", id: "canvas" });
    fireEvent.click(button("收起 素材浏览器"));
    expect(dispatch).toHaveBeenLastCalledWith({ type: "hide", id: "materials" });
    fireEvent.click(button("关闭 介绍"));
    expect(dispatch).toHaveBeenLastCalledWith({ type: "close", id: state.panes[2].id });
    const menu = button("窗口菜单");
    fireEvent.click(menu);
    expect(screen.getAllByRole("menuitem")).toHaveLength(1);
    const hide = screen.getByRole("menuitem", { name: "隐藏底部工具栏" });
    expect(document.activeElement).toBe(hide);
    fireEvent.click(hide);
    expect(dispatch).toHaveBeenLastCalledWith({ type: "toolbar", id: state.panes[3].id, hidden: true });
    view.rerender(panes(updateWorkspace(state, dispatch.mock.calls.at(-1)![0])));
    fireEvent.click(menu);
    fireEvent.keyDown(screen.getByRole("menuitem", { name: "显示底部工具栏" }), { key: "Escape" });
    expect(screen.queryByRole("menu")).toBeNull();
    expect(document.activeElement).toBe(menu);
  });

  it("固定临时预览后原位保留网页，不重新挂载", () => {
    const file = { id: "a", name: "样机", asset: "a.html", kind: "html" as const };
    const dispatch = vi.fn();
    const state = updateWorkspace(createWorkspace(), { type: "open", files: [file], ids: ["a"], preview: true });
    const pane = (layout: typeof state) => (
      <WorkspaceProvider workspace={{state: layout, dispatch}}>
        <WorkspacePanel pane={layout.panes.at(-1)}><iframe title="样机预览" /></WorkspacePanel>
      </WorkspaceProvider>
    );
    const view = render(pane(state));
    const frame = screen.getByTitle("样机预览");
    fireEvent.click(screen.getByRole("button", { name: "固定预览" }));
    view.rerender(pane(updateWorkspace(state, dispatch.mock.calls.at(-1)![0])));
    expect(screen.queryByRole("button", { name: "固定预览" })).toBeNull();
    expect(screen.getByTitle("样机预览")).toBe(frame);
  });

  it("keeps HTML file details compact above the collapsible controls", () => {
    const name = "给接粉环做个支架.html";
    const element = htmlCard({ name, assetRef: "page.html", size: 3350000, sha256: "abc" });
    const slot = vi.fn();
    const [item] = readItems([element]);
    if (item.kind !== "html") throw new Error("缺少 HTML");
    render(<InspectorPanel element={item} shapeSlotRef={slot} />);
    expect(screen.getByTitle(name).textContent).toBe(name);
    expect(screen.getByText("HTML · 720 × 480 · 3.2 MB")).toBeTruthy();
    expect(slot).toHaveBeenCalledWith(expect.any(HTMLDivElement));
    const summary = screen.getByText("元素编辑");
    fireEvent.click(summary);
    expect(summary.closest("details")?.open).toBe(false);
  });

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

  it("图片信息只展开一次，封面操作独占一行，文件名、位置和 ID 保留完整内容", () => {
    const client = new KernelHttpClient("http://localhost", "test");
    vi.spyOn(client, "fetchAssetBlob").mockImplementation(() => new Promise(() => {}));
    const imageRecord = {
      fileName: "文件名很长的参考方案.png", assetPath: "assets/01.png", fileId: "01",
      mimeType: "image/png", width: 1024, height: 768, createdAt: "2026-12-25T12:00:00Z",
    };
    const onCopyText = vi.fn();
    const onRevealPath = vi.fn();
    render(<ImageInfoCard client={client} projectId="project" projectPath="/tmp/示例" isDesktop
      imageRecord={imageRecord} allImageRecords={{ "01": imageRecord }}
      onCopyText={onCopyText} onRevealPath={onRevealPath} />);
    fireEvent.click(screen.getByRole("button", { name: "更多信息" }));
    expect(screen.queryByText("技术信息")).toBeNull();
    const details = screen.getByText("创建时间").closest("dl")!;
    expect(details.contains(screen.getByText(imageRecord.fileName))).toBe(true);
    expect(details.contains(screen.getByText(imageRecord.assetPath))).toBe(true);
    expect(details.contains(screen.getByText(imageRecord.fileId))).toBe(true);
    const action = screen.getByRole("button", { name: "设为项目封面" });
    expect(action.classList.contains("image-board-button--small")).toBe(true);
    expect(details.contains(action)).toBe(false);
    fireEvent.click(screen.getByRole("button", { name: "复制图片 ID" }));
    expect(onCopyText).toHaveBeenCalledWith("01", "图片 ID");
    fireEvent.click(screen.getByRole("button", { name: "在访达中显示" }));
    expect(onRevealPath).toHaveBeenCalledWith("/tmp/示例/assets/01.png");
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

  it.each([false, true])("添加素材在项目列表顶部独立显示，切换到其他来源后隐藏（网格 %s）", gallery => {
    const state = createWorkspace();
    const add = vi.fn(async () => false);
    const { container } = render(
      <WorkspaceProvider workspace={{ state, dispatch: vi.fn() }}>
        <MaterialsBrowser pane={{ ...state.panes[1] as GridPane, gallery }} projectId="demo" isDesktop
          client={new KernelHttpClient("http://localhost", "test")} selectedIds={[]} canvasItems={[]}
          linked={{ roots: [], files: [] }} onAddFiles={add} onLinkDirectory={vi.fn()}
          onManageLinked={vi.fn()} onUnlinkDirectory={vi.fn()} onNotice={vi.fn()}
          onRefreshLinked={vi.fn()} onPlaceLinkedFiles={vi.fn()} onLocateCanvasItem={vi.fn()}
          onSplitCanvasItems={vi.fn()} onSplitLinkedFiles={vi.fn()} onQuickLookCanvasItem={vi.fn()}
          onQuickLookLinkedFile={vi.fn()} />
      </WorkspaceProvider>
    );
    const plus = screen.getByRole("button", { name: "添加素材" });
    const tabs = screen.getByRole("group", { name: "选择来源" });
    expect(tabs.contains(plus)).toBe(false);
    expect(tabs.querySelector('[aria-pressed="true"]')?.parentElement).toBe(tabs);
    const list = container.querySelector(gallery ? ".v2-gallery-wall" : ".v2-materials-content")!;
    expect(plus.compareDocumentPosition(list) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    fireEvent.click(plus);
    expect(add).not.toHaveBeenCalled();
    fireEvent.keyDown(plus, { key: "ArrowDown" });
    expect(document.activeElement).toBe(screen.getByRole("menuitem", { name: "选择文件…" }));
    fireEvent.keyDown(document.activeElement!, { key: "Escape" });
    expect(document.activeElement).toBe(plus);
    expect(screen.queryByRole("menu")).toBeNull();
    for (const [label, action] of [["选择文件…", "pick"], ["粘贴文件地址", "paste"]]) {
      fireEvent.click(plus);
      fireEvent.click(screen.getByRole("menuitem", { name: label }));
      expect(add).toHaveBeenLastCalledWith(action);
      expect(screen.queryByRole("menu")).toBeNull();
    }
    expect(add).toHaveBeenCalledTimes(2);
    for (const name of ["AI 生成", "关联目录"]) {
      fireEvent.click(screen.getByRole("button", { name }));
      expect(screen.queryByRole("button", { name: "添加素材" })).toBeNull();
    }
    fireEvent.click(screen.getByRole("button", { name: "项目素材" }));
    expect(screen.queryByRole("menu")).toBeNull();
    expect(screen.getByRole("button", { name: "添加素材" })).toBeTruthy();
  });

  it("切换语言立即更新目录标签，不依赖下一次刷新文件列表", async () => {
    const state = createWorkspace();
    const previous = DESKTOP_LANG_CODE;
    const linked = {
      roots: [{ id: "r1", name: "草图", status: "ready" as const, linked: true, fileCount: 0 }],
      files: [],
    };
    const view = render(
      <WorkspaceProvider workspace={{ state, dispatch: vi.fn() }}>
        <MaterialsBrowser pane={state.panes[1] as GridPane} projectId="demo" isDesktop
          client={new KernelHttpClient("http://localhost", "test")} selectedIds={[]} canvasItems={[]}
          linked={linked} onLinkDirectory={vi.fn()} onManageLinked={vi.fn()} onUnlinkDirectory={vi.fn()}
          onNotice={vi.fn()} onRefreshLinked={vi.fn()} onPlaceLinkedFiles={vi.fn()} onLocateCanvasItem={vi.fn()}
          onSplitCanvasItems={vi.fn()} onSplitLinkedFiles={vi.fn()}
          onQuickLookCanvasItem={vi.fn()} onQuickLookLinkedFile={vi.fn()} />
      </WorkspaceProvider>,
    );
    try {
      fireEvent.click(screen.getByRole("button", { name: "关联目录" }));
      const source = screen.getByRole("button", { name: "关联目录菜单" });
      await act(async () => { await setActiveDesktopLocale("en"); });
      expect(source.textContent).toBe("All folders");
      await act(async () => { await setActiveDesktopLocale("zh-CN"); });
      expect(source.textContent).toBe("全部目录");
    } finally {
      view.unmount();
      await setActiveDesktopLocale(previous);
    }
  });

  it.each([false, true])("目录标签直接切换并记住子目录，只在标签页内展开目录菜单（网格 %s）", gallery => {
    const state = createWorkspace();
    const refresh = vi.fn();
    const split = vi.fn(), preview = vi.fn();
    const board = (linked: boolean) => (
      <WorkspaceProvider workspace={{ state, dispatch: vi.fn() }}>
        <MaterialsBrowser pane={{ ...state.panes[1] as GridPane, gallery }} projectId="demo" isDesktop
          client={new KernelHttpClient("http://localhost", "test")} selectedIds={[]} canvasItems={[]}
          linked={linked ? {
            roots: [{ id: "r1", name: "草图", status: "ready", linked: true, fileCount: 1 }],
            files: [{ id: "f1", rootId: "r1", relative: "探索/设计.md", name: "设计.md", kind: "markdown",
              mimeType: "text/markdown", size: 12, modifiedAt: 1000, revision: "1", listed: true, status: "ready" }],
          } : { roots: [], files: [] }}
          onLinkDirectory={vi.fn()} onManageLinked={vi.fn()} onUnlinkDirectory={vi.fn()} onNotice={vi.fn()}
          onRefreshLinked={refresh} onPlaceLinkedFiles={vi.fn()} onLocateCanvasItem={vi.fn()}
          onSplitCanvasItems={vi.fn()} onSplitLinkedFiles={split} onQuickLookCanvasItem={vi.fn()}
          onQuickLookLinkedFile={preview} />
      </WorkspaceProvider>
    );
    const view = render(board(true));
    const tab = screen.getByRole("button", { name: "关联目录" });
    expect(screen.queryByLabelText("关联目录菜单")).toBeNull();
    fireEvent.click(tab);
    expect(tab.textContent).toBe("关联目录");
    expect(screen.queryByRole("menu")).toBeNull();
    expect(screen.getByText("设计.md")).toBeTruthy();
    const place = screen.getByTitle("复制副本放上画布");
    fireEvent.keyDown(place, { key: "Enter" });
    fireEvent.keyDown(place, { key: " " });
    fireEvent.doubleClick(place);
    expect(split).not.toHaveBeenCalled();
    expect(preview).not.toHaveBeenCalled();
    const arrow = screen.getByRole("button", { name: "关联目录菜单" });
    expect(tab.parentElement?.contains(arrow)).toBe(false);
    expect(arrow.textContent).toBe("全部目录");
    fireEvent.click(arrow);
    fireEvent.keyDown(arrow, { key: "ArrowDown" });
    expect(document.activeElement).toBe(screen.getByRole("menuitemradio", { name: /全部目录/ }));
    fireEvent.keyDown(document.activeElement!, { key: "Escape" });
    expect(document.activeElement).toBe(arrow);
    fireEvent.click(arrow);
    fireEvent.click(screen.getByRole("menuitemradio", { name: /草图/ }));
    if (!gallery) expect(screen.getByText(/1 个文件 ·/)).toBeTruthy();
    fireEvent.keyDown(screen.getByText("探索").closest('[role="button"]')!, { key: "Enter" });
    expect(screen.getByText("根目录")).toBeTruthy();
    fireEvent.click(tab);
    expect(refresh).toHaveBeenCalledTimes(2);
    for (const name of ["AI 生成", "项目素材"]) {
      fireEvent.click(screen.getByRole("button", { name }));
      expect(screen.queryByLabelText("关联目录菜单")).toBeNull();
      expect(tab.getAttribute("aria-pressed")).toBe("false");
      fireEvent.click(tab);
      expect(screen.queryByRole("menu")).toBeNull();
      expect(tab.textContent).toBe("关联目录");
      expect(screen.getByLabelText("关联目录菜单").textContent).toBe("草图");
      expect(screen.getByText("根目录")).toBeTruthy();
    }
    fireEvent.click(screen.getByRole("button", { name: "项目素材" }));
    view.rerender(board(false));
    fireEvent.click(tab);
    expect(screen.queryByText("根目录")).toBeNull();
    expect(screen.getByRole("button", { name: "添加文件夹" })).toBeTruthy();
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
    const menu = await screen.findByRole("button", { name: "关联目录菜单" });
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
    expect(screen.getByRole("button", { name: "关联目录", pressed: true })).toBeTruthy();
    expect(screen.getByLabelText("关联目录菜单").textContent).toBe("草图");
  });

  it("windows the material list and acts on the visible project or linked item", async () => {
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
    const filter = screen.getByRole("button", { name: "视图与筛选" });
    expect(screen.queryByRole("button", { name: "打开画廊" })).toBeNull();
    expect(screen.queryByRole("button", { name: "画廊" })).toBeNull();
    fireEvent.click(filter);
    expect(screen.getByRole("button", { name: "列表", pressed: true })).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "图片" }));
    fireEvent.keyDown(screen.getByRole("option", { name: "全部来源" }), { key: "Escape" });
    expect(screen.getByRole("button", { name: "画廊" })).toBeTruthy();
    fireEvent.keyDown(screen.getByRole("combobox", { name: "图片来源" }), { key: "Escape" });
    expect(screen.queryByRole("button", { name: "画廊" })).toBeNull();
    expect(document.activeElement).toBe(filter);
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
    const add = container.querySelector(".v2-row-icon-btn")!;
    fireEvent.keyDown(add, { key: "Enter" });
    fireEvent.doubleClick(add);
    expect(onLocate).toHaveBeenCalledTimes(1);
    expect(onQuickLook).not.toHaveBeenCalled();
    fireEvent.click(add);
    expect(onSplit).toHaveBeenCalledWith([items[0]]);
    fireEvent.scroll(container.querySelector(".v2-materials-content--list")!, {
      target: { scrollTop: 61800 },
    });
    expect(screen.queryByText("Note 0")).toBeNull();
    fireEvent.doubleClick(screen.getByText("Note 999"));
    expect(onQuickLook.mock.calls.at(-1)?.[0]).toEqual(items[999]);
    expect(onQuickLook.mock.calls.at(-1)?.[1]?.length).toBe(1000);
    act(() => onQuickLook.mock.calls.at(-1)![2](1));
    await waitFor(() => expect(document.activeElement).toBe(screen.getByText("Note 1").closest("[data-source-row]")));

    fireEvent.click(screen.getByRole("button", { name: "关联目录" }));
    fireEvent.click(screen.getByRole("button", { name: "关联目录菜单" }));
    fireEvent.click(
      screen.getByRole("menuitemradio", { name: /Deliverables/ }),
    );
    expect(historyBuild).toHaveBeenCalledTimes(1);
    historyBuild.mockRestore();
    expect(screen.getAllByText("spec.md")).toHaveLength(1);
    const metadata = container.querySelector(".v2-mat-row__meta")!;
    expect(metadata.textContent).toContain("120 B");
    expect(metadata.getAttribute("title")).toContain("Deliverables/spec.md");
    fireEvent.click(screen.getByTitle("复制副本放上画布"));
    expect(onPlaceLinked).toHaveBeenCalledWith([
      expect.objectContaining({ id: "lf-1", name: "spec.md" }),
    ]);
  });

  it("关联列表只读取窗口内的标题，回到列表复用结果，文件更新后重新获取", async () => {
    const state = createWorkspace();
    const client = new KernelHttpClient("http://localhost", "test");
    const fetchInfo = vi.fn(async (_project: string, ids: string[]) => ids.map(id => ({
      id, revision: version, title: "新标题 " + version + " " + id,
    })));
    let version = "v1";
    client.getLinkedMetadata = fetchInfo;
    const board = () => (
      <WorkspaceProvider workspace={{ state, dispatch: vi.fn() }}>
        <MaterialsBrowser pane={state.panes[1] as GridPane} projectId="demo" isDesktop
          client={client} selectedIds={[]} canvasItems={[]}
          linked={{
            roots: [{ id: "r1", name: "设计", status: "ready", linked: true, fileCount: 500 }],
            files: Array.from({length: 500}, (_, i) => ({ id: String(i), rootId: "r1", relative: i + ".html",
              name: i + ".html", kind: "html", mimeType: "text/html", size: 1024, modifiedAt: 1000,
              revision: i === 0 ? version : "v1", listed: true, status: "ready" })),
          }}
          onLinkDirectory={vi.fn()} onManageLinked={vi.fn()} onUnlinkDirectory={vi.fn()} onNotice={vi.fn()}
          onRefreshLinked={vi.fn()} onPlaceLinkedFiles={vi.fn()} onLocateCanvasItem={vi.fn()}
          onSplitCanvasItems={vi.fn()} onSplitLinkedFiles={vi.fn()} onQuickLookCanvasItem={vi.fn()}
          onQuickLookLinkedFile={vi.fn()} />
      </WorkspaceProvider>
    );
    const view = render(board());
    const tab = screen.getByRole("button", { name: "关联目录" });
    expect(fetchInfo).not.toHaveBeenCalled();
    fireEvent.click(tab);
    expect((await screen.findByText("新标题 v1 0")).title).toContain("0.html");
    expect(fetchInfo.mock.calls[0][1].length).toBeLessThan(25);
    fireEvent.click(screen.getByRole("button", { name: "项目素材" }));
    fireEvent.click(tab);
    expect(screen.getByText("新标题 v1 0")).toBeTruthy();
    version = "v2";
    view.rerender(board());
    expect(screen.queryByText("新标题 v1 0")).toBeNull();
    expect(await screen.findByText("新标题 v2 0")).toBeTruthy();
    expect(fetchInfo).toHaveBeenCalledTimes(2);
    expect(fetchInfo).toHaveBeenLastCalledWith("demo", ["0"]);
  });

  it("搜索包含未滚到的网页和文档标题，保留首批结果，不遍历图片，清除时回到窗口读取", async () => {
    const state = createWorkspace();
    const preview = vi.fn(), split = vi.fn(), browse = vi.fn();
    const client = new KernelHttpClient("http://localhost", "test");
    const fetchInfo = vi.fn(async (_project: string, ids: string[]) => ids.map(id => ({
      id, revision: "v", title: ["0", "539"].includes(id) ? "工艺 " + id : "方案 " + id,
    })));
    client.getLinkedMetadata = fetchInfo;
    const linked = {
      roots: [{ id: "r", name: "方向", status: "ready" as const, linked: true, fileCount: 541, scanLimits: { depth: 4 } }],
      files: Array.from({ length: 541 }, (_, i) => ({
        id: String(i), rootId: "r", relative: i + ".html", name: i + ".html",
        kind: i === 540 ? "image" as const : i === 539 ? "markdown" as const : "html" as const,
        mimeType: "text/html", size: 50, modifiedAt: 1000, revision: "v", listed: true, status: "ready" as const,
      })),
    };
    const board = (data: React.ComponentProps<typeof MaterialsBrowser>["linked"]) => (
      <WorkspaceProvider workspace={{ state, dispatch: vi.fn() }}>
        <MaterialsBrowser pane={state.panes[1] as GridPane} projectId="demo" isDesktop
          client={client} selectedIds={[]} canvasItems={[]} linked={data}
          onBrowseLinkedFile={browse}
          onLinkDirectory={vi.fn()} onManageLinked={vi.fn()} onUnlinkDirectory={vi.fn()} onNotice={vi.fn()}
          onRefreshLinked={vi.fn()} onPlaceLinkedFiles={vi.fn()} onLocateCanvasItem={vi.fn()}
          onSplitCanvasItems={vi.fn()} onSplitLinkedFiles={split} onQuickLookCanvasItem={vi.fn()}
          onQuickLookLinkedFile={preview} />
      </WorkspaceProvider>
    );
    const view = render(board(linked));
    fireEvent.click(screen.getByRole("button", { name: "关联目录" }));
    expect(await screen.findByText("工艺 0")).toBeTruthy();
    expect(screen.getByText(/只扫描到第 4 层/)).toBeTruthy();
    const search = (value: string) => {
      fireEvent.click(screen.getByRole("button", { name: "搜索素材" }));
      fireEvent.change(screen.getByRole("searchbox"), { target: { value } });
      fireEvent.keyDown(screen.getByRole("searchbox"), { key: "Enter" });
    };
    search("工艺");
    expect(await screen.findByText("工艺 539")).toBeTruthy();
    expect(screen.getByText("工艺 0")).toBeTruthy();
    expect(fetchInfo.mock.calls.every(([, ids]) => ids.length <= 48)).toBe(true);
    expect(fetchInfo.mock.calls.flatMap(([, ids]) => ids)).toHaveLength(540);
    const row = screen.getByText("工艺 0").closest("[data-source-row]")!;
    fireEvent.click(row, { detail: 1 });
    fireEvent.click(row, { detail: 2 });
    fireEvent.doubleClick(row);
    expect(preview).toHaveBeenCalledWith(linked.files[0], [linked.files[0], linked.files[539]], expect.any(Function));
    expect(split).not.toHaveBeenCalled();
    act(() => preview.mock.calls[0][2](1));
    await waitFor(() => expect(document.activeElement).toBe(screen.getByText("工艺 539").closest("[data-source-row]")));
    fireEvent.click(screen.getByText("工艺 539"));
    expect(browse).toHaveBeenCalledWith(linked.files[539]);
    fireEvent.click(screen.getAllByTitle(copy.workspace.add)[0]);
    expect(split).toHaveBeenCalledWith([linked.files[0]]);
    expect(browse).toHaveBeenCalledTimes(1);
    fireEvent.click(screen.getByRole("button", { name: "清除搜索" }));
    expect(screen.queryByText("工艺 539")).toBeNull();
    search("无此标题");
    expect(await screen.findByText("没有匹配的素材")).toBeTruthy();
    view.rerender(board({ roots: [{ ...linked.roots[0], scanLimits: undefined, status: "missing" }], files: [] }));
    expect(screen.getByText(/找不到关联目录/)).toBeTruthy();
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
