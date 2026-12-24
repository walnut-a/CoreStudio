import React from "react";
import { fireEvent, render } from "@testing-library/react";
import { expect, it, vi } from "vitest";
import { baseElement, htmlCard } from "../../kernel/cards";
import { CanvasFileHudOverlay, extractCanvasFileOverlayItems, getSelectionOverlayBounds } from "./CanvasFileHudOverlay";

it("keeps both page titles operable and copies a mixed selection including a text annotation", () => {
  const page = htmlCard({ name: "Home", assetRef: "home.html", size: 10, sha256: "version" });
  const els = [{ ...page, id: "right", x: 750 }, { ...page, id: "left" },
    baseElement("text", 100, 500, 250, 32, { text: "选左边" })];
  const ids = els.map(el => el.id);
  const copy = vi.fn(), compare = vi.fn(), drag = vi.fn(), focus = vi.fn();
  const hud = (selectedIds: string[]) => <CanvasFileHudOverlay
    items={extractCanvasFileOverlayItems(els)} selectedIds={selectedIds}
    selectionBounds={getSelectionOverlayBounds(els, selectedIds)}
    viewport={{ scrollX: 20, scrollY: 100, zoom: 0.6, offsetLeft: 0, offsetTop: 0, width: 1000, height: 700 }}
    editingMarkdownId={null} onQuickLook={vi.fn()} onOpenAlongside={vi.fn()} onReloadHtml={vi.fn()}
    onTitleDown={drag} onFocusHtml={focus} onCopySelection={copy} onCompare={compare}
    imageInfo={null} stylePopover={null} />;
  const view = render(hud(ids));
  fireEvent.click(view.getByText("复制引用给 Agent"));
  expect(copy).toHaveBeenCalledTimes(1);
  expect(view.queryByText("并排看")).toBeNull();
  view.rerender(hud(ids.slice(0, 2)));
  fireEvent.click(view.getByText("并排看"));
  expect(compare).toHaveBeenCalledWith(["left", "right"]);
  const title = view.getAllByText("Home")[0];
  fireEvent.pointerDown(title);
  fireEvent.doubleClick(title);
  expect(drag).toHaveBeenCalled();
  expect(focus).toHaveBeenCalledWith("right");
});
