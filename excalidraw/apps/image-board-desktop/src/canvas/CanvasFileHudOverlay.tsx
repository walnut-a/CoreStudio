import { useEffect, useRef, useState, type CSSProperties, type ReactNode } from "react";
import "./SelectionPopover.css";
import type { SceneElement } from "../client/types";
import {
  fileIcon,
  quickLookIcon,
  refreshIcon,
  settingsSlidersIcon,
  toolFreedrawIcon,
} from "../ui/CoreStudioIcons";
import { OpenAlongside } from "../ui/Workspace";
import { copy } from "../ui/copy";
import "./CanvasFileHudOverlay.css";

import { cardOf } from "../../kernel/cards";

export interface CanvasViewportSnapshot {
  scrollX: number;
  scrollY: number;
  zoom: number;
  offsetLeft: number;
  offsetTop: number;
  width: number;
  height: number;
}

export interface CanvasFileOverlayItem {
  id: string;
  kind: "html" | "markdown" | "text";
  editable: boolean;
  name: string;
  x: number;
  y: number;
  width: number;
  height: number;
}

export function extractCanvasFileOverlayItems(
  elements: readonly SceneElement[],
): CanvasFileOverlayItem[] {
  const result: CanvasFileOverlayItem[] = [];
  for (const el of elements) {
    if (el.isDeleted || el.type !== "embeddable") continue;
    const card = cardOf(el);
    if (card) {
      result.push({
        id: el.id,
        kind: card.kind,
        name: card.title,
        editable: card.kind !== "html" && !card.assetRef && !card.attachment,
        x: el.x,
        y: el.y,
        width: el.width,
        height: el.height,
      });
    }
  }
  return result;
}

export function getSelectionOverlayBounds(
  elements: readonly SceneElement[],
  selectedIds: readonly string[],
): { x: number; y: number; width: number; height: number } | null {
  if (!selectedIds.length || selectedIds.length > 2) return null;
  const picked = elements.filter(
    (el) => !el.isDeleted && selectedIds.includes(el.id),
  );
  if (picked.length !== selectedIds.length) return null;
  const isMedia = (el: SceneElement) =>
    (el.type === "image" && typeof el.fileId === "string") ||
    (el.type === "embeddable" && !!cardOf(el));
  if (!picked.every(isMedia)) return null;
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const el of picked) {
    minX = Math.min(minX, el.x);
    minY = Math.min(minY, el.y);
    maxX = Math.max(maxX, el.x + el.width);
    maxY = Math.max(maxY, el.y + el.height);
  }
  return { x: minX, y: minY, width: maxX - minX, height: maxY - minY };
}

export interface CanvasFileHudOverlayProps {
  items: readonly CanvasFileOverlayItem[];
  viewport: CanvasViewportSnapshot | null;
  selectedIds: readonly string[];
  selectionBounds: { x: number; y: number; width: number; height: number } | null;
  editingMarkdownId: string | null;
  interactingHtmlId: string | null;
  onQuickLook: (ids: string[]) => void;
  onOpenAlongside: (ids: string[], below: boolean) => void;
  onReloadHtml: (elementId: string) => void;
  onToggleInteractHtml: (elementId: string) => void;
  onToggleEditMarkdown?: (elementId: string) => void;
  referenceHandle?: ReactNode;
  imageInfo: ReactNode;
  stylePopover: ReactNode;
}

export function CanvasFileHudOverlay({
  items,
  viewport,
  selectedIds,
  selectionBounds,
  editingMarkdownId,
  interactingHtmlId,
  onQuickLook,
  onOpenAlongside,
  onReloadHtml,
  onToggleInteractHtml,
  onToggleEditMarkdown,
  referenceHandle,
  imageInfo,
  stylePopover,
}: CanvasFileHudOverlayProps) {
  const anchor = useRef<HTMLDivElement>(null);
  const [panel, setPanel] = useState<"info" | "style" | null>(null);
  const content = panel === "info" ? imageInfo : stylePopover;
  const available = Boolean(selectionBounds && viewport && content);
  useEffect(() => {
    if (!panel) return;
    if (!available) {
      setPanel(null);
      return;
    }
    const dismiss = (event: PointerEvent) => {
      const target = event.target as Element;
      if (anchor.current?.contains(target)) return;
      // Selection changes drive the card. Clicking a blank area clears selection.
      if (panel === "info" && target.matches("canvas") &&
          anchor.current?.closest(".image-board-canvas")?.contains(target)) return;
      setPanel(null);
    };
    const escape = (event: KeyboardEvent) => {
      if (event.key !== "Escape" || event.isComposing || event.defaultPrevented) return;
      event.preventDefault();
      event.stopPropagation();
      anchor.current?.querySelector<HTMLButtonElement>('[aria-expanded="true"]')?.focus();
      setPanel(null);
    };
    document.addEventListener("pointerdown", dismiss, true);
    document.addEventListener("keydown", escape, true);
    return () => {
      document.removeEventListener("pointerdown", dismiss, true);
      document.removeEventListener("keydown", escape, true);
    };
  }, [panel, available]);
  if (!viewport || (!items.length && !selectionBounds)) return null;

  const { scrollX, scrollY, zoom, offsetLeft, offsetTop, width, height } =
    viewport;
  const viewLeft = offsetLeft;
  const viewTop = offsetTop;
  const viewRight = offsetLeft + width;
  const viewBottom = offsetTop + height;

  const project = (b: { x: number; y: number; width: number; height: number }) => ({
    left: (b.x + scrollX) * zoom + offsetLeft,
    top: (b.y + scrollY) * zoom + offsetTop,
    w: b.width * zoom,
    h: b.height * zoom,
  });

  const isVisible = (r: { left: number; top: number; w: number; h: number }) =>
    r.w > 0 &&
    r.h > 0 &&
    r.left + r.w > viewLeft &&
    r.left < viewRight &&
    r.top + r.h > viewTop &&
    r.top < viewBottom;

  const visibleEntries = items
    .map((item) => ({ item, ...project(item) }))
    .filter((entry) => entry.w > 12 && entry.h > 12 && isVisible(entry));

  const selectedCard =
    selectedIds.length === 1
      ? visibleEntries.find(({ item }) => item.id === selectedIds[0])
      : undefined;

  const barTarget = selectedCard ?? (selectionBounds ? project(selectionBounds) : null);

  const toolbarHeight = 40;
  const barTop = barTarget
    ? (() => {
        const above = barTarget.top - 28 - toolbarHeight;
        const below = barTarget.top + barTarget.h + 12;
        if (above >= viewTop + 8) return above;
        if (below + toolbarHeight <= viewBottom - 8) return below;
        return Math.max(viewTop, barTarget.top) + 28;
      })()
    : 0;

  // Prefer either side of the image. In narrow panes use the larger space
  // above/below the toolbar, reserving the canvas tools at the bottom.
  const cardWidth = Math.min(272, Math.max(0, width - 16));
  const right = barTarget ? barTarget.left + barTarget.w + 12 : 0;
  const left = barTarget ? barTarget.left - cardWidth - 12 : 0;
  const side = right + cardWidth <= viewRight - 8 ? right : left >= viewLeft + 8 ? left : null;
  const center = barTarget ? barTarget.left + barTarget.w / 2 : viewLeft;
  const barBottom = barTop + toolbarHeight;
  const safeTop = side === null && barTarget ? Math.min(barTop, barTarget.top) : barTop;
  const safeBottom = side === null && barTarget ? Math.max(barBottom, barTarget.top + barTarget.h) : barBottom;
  const fitsOutside = Math.max(safeTop - viewTop - 16, viewBottom - safeBottom - 88) >= (panel === "info" ? 240 : 340);
  const upper = fitsOutside ? safeTop : barTop;
  const lower = fitsOutside ? safeBottom : barBottom;
  const above = upper - viewTop - 16;
  const below = viewBottom - lower - 88;
  const popoverStyle: CSSProperties = {
    width: cardWidth,
    left: side ?? Math.max(viewLeft + 8, Math.min(center - cardWidth / 2, viewRight - cardWidth - 8)),
    maxHeight: Math.max(48, Math.min(height * 0.65, Math.max(above, below))),
    top: below >= above ? lower + 8 : upper - 8,
    transform: below >= above ? undefined : "translateY(-100%)",
  };

  return (
    <div
      className="canvas-file-hud-layer"
      style={
        {
          "--hud-left": `${viewLeft}px`,
          "--hud-right": `calc(100vw - ${viewRight}px)`,
          clipPath: `inset(${viewTop}px calc(100% - ${viewRight}px) calc(100% - ${viewBottom}px) ${viewLeft}px)`,
        } as CSSProperties
      }
    >
      {/* Constant 2px screen-pixel interactive focus ring around active HTML card */}
      {interactingHtmlId &&
        (() => {
          const active = visibleEntries.find(
            ({ item }) => item.id === interactingHtmlId,
          );
          if (!active) return null;
          return (
            <div
              className="canvas-file-hud__focus-ring"
              style={{
                transform: `translate3d(${Math.round(active.left)}px, ${Math.round(
                  active.top,
                )}px, 0)`,
                width: `${Math.round(active.w)}px`,
                height: `${Math.round(active.h)}px`,
              }}
            />
          );
        })()}

      {/* Figma-frame-style external constant-screen-size labels above HTML/Markdown cards */}
      {visibleEntries.map(({ item, left, top, w }) => {
        const isSelected = selectedIds.includes(item.id);
        const isInteracting = interactingHtmlId === item.id;
        const labelTop = Math.max(viewTop + 6, top - 24);
        const labelLeft = Math.max(
          viewLeft + 8,
          Math.min(viewRight - 140, left),
        );
        const maxLabelWidth = Math.max(110, Math.min(280, w + 80));
        const hideLabelForBar =
          selectedCard?.item.id === item.id && top - viewTop < 72 && !isInteracting;
        if (hideLabelForBar) return null;
        return (
          <div
            key={item.id}
            className="canvas-file-hud__label"
            data-kind={item.kind === "html" ? "html" : "document"}
            data-selected={isSelected}
            data-interacting={isInteracting}
            style={{
              transform: `translate3d(${Math.round(labelLeft)}px, ${Math.round(
                labelTop,
              )}px, 0)`,
              maxWidth: `${Math.round(maxLabelWidth)}px`,
            }}
          >
            <span className="canvas-file-hud__kind">
              {item.kind === "html" ? "HTML" : fileIcon}
            </span>
            <span className="canvas-file-hud__name" title={item.name}>
              {item.name}
            </span>
            {isInteracting && (
              <span className="canvas-file-hud__state-chip">
                {copy.htmlPresentation.interactingBadge}
              </span>
            )}
          </div>
        );
      })}

      {/* Floating action pill bar above selected image / HTML / Markdown card(s) */}
      {barTarget && isVisible(barTarget) && (
        <div
          ref={anchor}
          className="canvas-file-hud__anchor"
          style={
            {
              "--selection-left": `${barTarget.left}px`,
              "--selection-right": `${barTarget.left + barTarget.w}px`,
              top: Math.round(barTop),
            } as CSSProperties
          }
        >
          <div
            className="canvas-file-hud__bar"
            role="toolbar"
            aria-label={selectedCard?.item.name ?? copy.workspace.fileActions}
            onPointerDown={(e) => e.stopPropagation()}
          >
            {referenceHandle}
            <OpenAlongside
              pair={selectedIds.length === 2}
              onOpen={(below) => onOpenAlongside([...selectedIds], below)}
            />
            <button
              type="button"
              title="全屏预览 (Space)"
              aria-label="全屏预览"
              onClick={() => onQuickLook([...selectedIds])}
            >
              {quickLookIcon}
            </button>
            {selectedCard?.item.kind === "html" && (
              <>
                <button
                  type="button"
                  title={
                    interactingHtmlId === selectedCard.item.id
                      ? copy.htmlPresentation.doneInteracting
                      : copy.htmlPresentation.enterInteract
                  }
                  aria-label={
                    interactingHtmlId === selectedCard.item.id
                      ? copy.htmlPresentation.doneInteracting
                      : copy.htmlPresentation.enterInteract
                  }
                  data-active={interactingHtmlId === selectedCard.item.id}
                  className="canvas-file-hud__text-btn"
                  onClick={() => onToggleInteractHtml(selectedCard.item.id)}
                >
                  {interactingHtmlId === selectedCard.item.id ? "退出交互" : "交互"}
                </button>
                <button
                  type="button"
                  title={copy.htmlPresentation.restart}
                  aria-label={copy.htmlPresentation.restart}
                  onClick={() => onReloadHtml(selectedCard.item.id)}
                >
                  {refreshIcon}
                </button>
              </>
            )}
            {selectedCard?.item.editable && onToggleEditMarkdown && (
              <button
                type="button"
                title={
                  editingMarkdownId === selectedCard.item.id
                    ? "完成编辑"
                    : copy.workspace.editDocument
                }
                aria-label={copy.workspace.editDocument}
                data-active={editingMarkdownId === selectedCard.item.id}
                onMouseDown={(event) => event.preventDefault()}
                onClick={() => onToggleEditMarkdown(selectedCard.item.id)}
              >
                {toolFreedrawIcon}
              </button>
            )}
            {imageInfo && (
              <button type="button" title="图片信息" aria-label="图片信息"
                aria-expanded={panel === "info"} data-active={panel === "info"}
                onClick={() => setPanel(panel === "info" ? null : "info")}>
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" aria-hidden="true">
                  <circle cx="12" cy="12" r="9"/><path d="M12 11v5m0-9v.2"/>
                </svg>
              </button>
            )}
            {stylePopover && (
              <button type="button" title="元素样式" aria-label="元素样式"
                aria-expanded={panel === "style"} data-active={panel === "style"}
                onClick={() => setPanel(panel === "style" ? null : "style")}>
                {settingsSlidersIcon}
              </button>
            )}
          </div>
          {panel && content && (
            <div className="selection-popover" style={popoverStyle} role="group"
              aria-label={panel === "info" ? "图片信息" : "元素样式"}
              onPointerDown={(e) => e.stopPropagation()}
              onWheel={(e) => e.stopPropagation()}>
              {content}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
