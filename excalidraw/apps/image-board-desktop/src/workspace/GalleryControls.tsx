import React, { useLayoutEffect, useRef, useState } from "react";
import type { GallerySection } from "../../kernel/gallery";
import {
  browsePreviousIcon,
  browseNextIcon,
  toolMoreIcon,
  checkIcon,
  refreshIcon,
} from "../ui/CoreStudioIcons";
import { wallZoom } from "./galleryWall";
import { copy } from "../ui/copy";
import "../ui/WorkbenchTopbar.css";

interface Props {
  zoom: number;
  onZoom: (zoom: number) => void;
  scope: string;
  current: string;
  boards: GallerySection[];
  changed: boolean;
  loading: boolean;
  onBrowse: () => void;
  onScope: (id: string) => void;
  onRefresh: () => void;
  onBack: () => void;
}

export function GalleryControls({
  zoom,
  onZoom,
  scope,
  current,
  boards,
  changed,
  loading,
  onBrowse,
  onScope,
  onRefresh,
  onBack,
}: Props) {
  const [page, setPage] = useState<"main" | "boards" | null>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const menu = useRef<HTMLDivElement>(null);
  const labels = copy.gallery;
  const switchLabel = copy.projectMenu.switchCanvas;
  const more = copy.assetLibrary.more;

  useLayoutEffect(() => {
    const panel = menu.current;
    if (!panel) return;
    const doc = panel.ownerDocument;
    const outside = (event: PointerEvent) => {
      if (!panel.contains(event.target as Node) && !trigger.current?.contains(event.target as Node))
        setPage(null);
    };
    doc.addEventListener("pointerdown", outside, true);
    const target =
      panel.querySelector<HTMLButtonElement>('[aria-checked="true"]') ?? panel.querySelector("button");
    target?.focus();
    return () => doc.removeEventListener("pointerdown", outside, true);
  }, [page]);

  function finish(action?: () => void) {
    setPage(null);
    trigger.current?.focus({ preventScroll: true });
    action?.();
  }
  function browse() {
    onBrowse();
    setPage("boards");
  }
  function choice(id: string, name: string) {
    return (
      <button
        type="button"
        role="menuitemradio"
        aria-checked={scope === id}
        key={id}
        title={name}
        onClick={() => finish(() => onScope(id))}
      >
        <span className="cs-gallery-mark">{scope === id && checkIcon}</span>
        <span className="cs-gallery-name">{name}</span>
      </button>
    );
  }

  return (
    <header className="cs-gallery-bar">
      <button className="cs-gallery-icon" title={labels.back} aria-label={labels.back} onClick={onBack}>
        {browsePreviousIcon}
      </button>
      <div
        className="cs-gallery-options"
        onBlur={(event) => {
          if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setPage(null);
        }}
        onKeyDown={(e) => {
          if (!page) return;
          e.stopPropagation();
          if ((e.target as HTMLElement).matches("input") && e.key !== "Escape") return;
          if (e.key === "Escape" || e.key === "ArrowLeft") {
            e.preventDefault();
            if (page === "boards") setPage("main");
            else finish();
            return;
          }
          if (e.key === "ArrowRight" && (e.target as HTMLElement).closest("[data-switch]")) {
            e.preventDefault();
            browse();
            return;
          }
          if (!["ArrowDown", "ArrowUp", "Home", "End"].includes(e.key)) return;
          e.preventDefault();
          const rows = Array.from(menu.current!.querySelectorAll<HTMLElement>("button,input"));
          const index = rows.indexOf(e.target as HTMLButtonElement);
          const next =
            e.key === "Home"
              ? 0
              : e.key === "End"
              ? rows.length - 1
              : index + (e.key === "ArrowUp" ? -1 : 1);
          rows[(next + rows.length) % rows.length]?.focus();
        }}
      >
        <button
          className="cs-gallery-icon"
          ref={trigger}
          aria-label={more}
          title={changed ? labels.newImages : more}
          aria-haspopup="menu"
          aria-expanded={!!page}
          onClick={() => setPage(page ? null : "main")}
        >
          {toolMoreIcon}
        </button>
        {page && (
          <div
            className="workbench-menu-surface cs-gallery-menu"
            role="menu"
            aria-label={page === "main" ? more : switchLabel}
            ref={menu}
          >
            {page === "main" ? (
              <>
                {choice(current, copy.workspace.currentCanvas)}
                {choice("all", labels.all)}
                <button role="menuitem" data-switch="" onClick={browse}>
                  <span className="cs-gallery-mark" />
                  {switchLabel}
                  {browseNextIcon}
                </button>
                <hr />
                <label className="cs-gallery-size">
                  <span>{copy.workspace.thumbnailSize}</span>
                  <span aria-hidden="true">{zoom}%</span>
                  <input
                    type="range"
                    aria-label={copy.workspace.thumbnailSize}
                    aria-valuetext={zoom + "%"}
                    min={wallZoom.min}
                    max={wallZoom.max}
                    step={wallZoom.step}
                    value={zoom}
                    onChange={(event) => onZoom(event.currentTarget.valueAsNumber)}
                  />
                </label>
                <hr />
                <button role="menuitem" onClick={() => finish(onRefresh)}>
                  {refreshIcon}
                  {changed ? labels.newImages : labels.refresh}
                </button>
              </>
            ) : (
              <>
                <button role="menuitem" onClick={() => setPage("main")}>
                  {browsePreviousIcon}
                  {switchLabel}
                </button>
                <hr />
                {boards.map((board) => choice(board.id, board.name))}
                {loading && <div role="status">{labels.loading}</div>}
              </>
            )}
          </div>
        )}
      </div>
    </header>
  );
}
