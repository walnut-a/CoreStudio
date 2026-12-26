import React from "react";
import { fireEvent, render, waitFor } from "@testing-library/react";
import { expect, it, vi } from "vitest";
import { DESKTOP_LANG_CODE, setActiveDesktopLocale } from "../ui/copy";
import { baseElement, htmlCard } from "../../kernel/cards";
import { CanvasFileHudOverlay, extractCanvasFileOverlayItems, getSelectionOverlayBounds } from "./CanvasFileHudOverlay";

it("在可独立整理的多选工具栏里只使用图标，并将模式交给适配层", async () => {
  const els = Array.from({ length: 3 }, (_, i) => ({
    ...htmlCard({ name: "网页", assetRef: "home.html", size: 10, sha256: "v1" }),
    id: "p" + i, x: i * 760,
  }));
  const selectedIds = els.map(el => el.id);
  const onArrange = vi.fn();
  const hud = (allowed: boolean) => <CanvasFileHudOverlay
    items={extractCanvasFileOverlayItems(els)} selectedIds={selectedIds}
    selectionBounds={getSelectionOverlayBounds(els, selectedIds)}
    viewport={{ scrollX: 0, scrollY: 125, zoom: .4, offsetLeft: 0, offsetTop: 0, width: 920, height: 780 }}
    editingMarkdownId={null} onQuickLook={vi.fn()} onOpenAlongside={vi.fn()} onReloadHtml={vi.fn()}
    onCopySelection={vi.fn()} onCompare={vi.fn()} onArrange={allowed ? onArrange : undefined}
    onFocusCanvas={vi.fn()} imageInfo={null} stylePopover={null} />;
  const view = render(hud(true));
  expect(view.getByRole("button", { name: "整理选中素材" }).textContent).toBe("");
  fireEvent.click(view.getByRole("button", { name: "网格排列" }));
  expect(onArrange).toHaveBeenCalledWith("grid");
  const previous = DESKTOP_LANG_CODE;
  try {
    await setActiveDesktopLocale("en");
    view.rerender(hud(true));
    fireEvent.click(view.getByRole("button", { name: "Arrange in a row" }));
    expect(onArrange).toHaveBeenCalledWith("row");
  } finally {
    await setActiveDesktopLocale(previous);
  }
  view.rerender(hud(false));
  expect(view.queryByRole("button", { name: "整理选中素材" })).toBeNull();
});

it("dismisses the floating panel without stealing focus from a live HTML page", async () => {
  const page = htmlCard({ name: "Home", assetRef: "home.html", size: 10, sha256: "version" });
  const focusCanvas = vi.fn();
  const view = render(<div className="v2-canvas-host">
    <iframe title="page" className="v2-html-card__frame" />
    <CanvasFileHudOverlay
      items={extractCanvasFileOverlayItems([page])} selectedIds={[page.id]}
      selectionBounds={getSelectionOverlayBounds([page], [page.id])}
      viewport={{ scrollX: 0, scrollY: 100, zoom: 1, offsetLeft: 0, offsetTop: 0, width: 1000, height: 700 }}
      editingMarkdownId={null} onQuickLook={vi.fn()} onOpenAlongside={vi.fn()} onReloadHtml={vi.fn()}
      onCopySelection={vi.fn()} onCompare={vi.fn()} onFocusCanvas={focusCanvas}
      imageInfo={null} stylePopover={<input />} />
  </div>);
  fireEvent.click(view.getByRole("button", { name: "元素样式" }));
  expect(view.getByRole("textbox")).toBeTruthy();
  const settings = render(<div role="dialog" aria-modal="true" data-corestudio-modal="true">
    <button type="button">设置选项</button>
  </div>);
  const button = settings.getByText("设置选项");
  button.focus();
  expect(fireEvent.keyDown(button, { key: "Escape" })).toBe(true);
  expect(button.ownerDocument.activeElement).toBe(button);
  expect(view.getByRole("textbox")).toBeTruthy();
  settings.unmount();
  const frame = view.getByTitle("page");
  frame.focus();
  fireEvent.blur(frame.ownerDocument.defaultView!);
  await waitFor(() => expect(view.queryByRole("textbox")).toBeNull());
  expect(frame.ownerDocument.activeElement).toBe(frame);
  expect(focusCanvas).not.toHaveBeenCalled();
});

it("keeps HTML style controls clear of the canvas toolbar in a short pane", () => {
  const page = htmlCard({ name: "Home", assetRef: "home.html", size: 10, sha256: "version" });
  const viewport = { scrollX: 0, scrollY: 150, zoom: 0.5, offsetLeft: 216, offsetTop: 80, width: 782, height: 392 };
  const view = render(<CanvasFileHudOverlay
    items={extractCanvasFileOverlayItems([page])} selectedIds={[page.id]}
    selectionBounds={getSelectionOverlayBounds([page], [page.id])} viewport={viewport}
    editingMarkdownId={null} onQuickLook={vi.fn()} onOpenAlongside={vi.fn()} onReloadHtml={vi.fn()}
    onCopySelection={vi.fn()} onCompare={vi.fn()}
    onFocusCanvas={vi.fn()} imageInfo={null} stylePopover={<input />} />);
  const anchor = view.getByRole("toolbar").parentElement!;
  const top = parseFloat(anchor.style.top);
  expect(top).toBeGreaterThanOrEqual(viewport.offsetTop);
  expect(top + 40).toBeLessThanOrEqual(viewport.offsetTop + viewport.height - 88);
});

it("leaves HTML labels to the editor and copies a mixed selection including a text annotation", () => {
  const page = htmlCard({ name: "Home", assetRef: "home.html", size: 10, sha256: "version" });
  const els = [{ ...page, id: "right", x: 750 }, { ...page, id: "left" },
    baseElement("text", 100, 500, 250, 32, { text: "选左边" })];
  const ids = els.map(el => el.id);
  const copy = vi.fn(), compare = vi.fn(), focusCanvas = vi.fn();
  const hud = (selectedIds: string[]) => <CanvasFileHudOverlay
    items={extractCanvasFileOverlayItems(els)} selectedIds={selectedIds}
    selectionBounds={getSelectionOverlayBounds(els, selectedIds)}
    viewport={{ scrollX: 20, scrollY: 100, zoom: 0.6, offsetLeft: 0, offsetTop: 0, width: 1000, height: 700 }}
    editingMarkdownId={null} onQuickLook={vi.fn()} onOpenAlongside={vi.fn()} onReloadHtml={vi.fn()}
    onCopySelection={copy} onCompare={compare}
    onFocusCanvas={focusCanvas} imageInfo={null} stylePopover={<input />} />;
  const view = render(hud(ids));
  const clickIcon = (name: string) => {
    const button = view.getByRole("button", { name });
    expect(button.textContent).toBe("");
    expect(button.querySelector("svg")).not.toBeNull();
    expect(button.title).toBe(name);
    fireEvent.click(button);
  };
  clickIcon("复制引用给 Agent");
  expect(copy).toHaveBeenCalledTimes(1);
  expect(view.queryByRole("button", { name: "并排看" })).toBeNull();
  view.rerender(hud(ids.slice(0, 2)));
  clickIcon("并排看");
  expect(compare).toHaveBeenCalledWith(["left", "right"]);
  expect(view.container.querySelector('.canvas-file-hud__label[data-kind="html"]')).toBeNull();
  view.rerender(hud(["left"]));
  focusCanvas.mockClear();
  clickIcon("元素样式");
  expect(focusCanvas).not.toHaveBeenCalled();
  fireEvent.keyDown(view.getByRole("textbox"), { key: "Escape" });
  expect(focusCanvas).toHaveBeenCalledTimes(1);
  fireEvent.click(view.getByTitle("重新运行"));
  expect(focusCanvas).toHaveBeenCalledTimes(2);
});
