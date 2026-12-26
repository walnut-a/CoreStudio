import { useEffect, useId, useRef, useState, type CSSProperties, type ReactNode } from "react";
import "./SelectionPopover.css";
import type { SceneElement } from "../client/types";
import {
  copyIcon,
  fileIcon,
  LineIcon,
  quickLookIcon,
  refreshIcon,
  settingsSlidersIcon,
  toolFreedrawIcon,
} from "../ui/CoreStudioIcons";
import { OpenAlongside } from "../ui/Workspace";
import { copy } from "../ui/copy";
import { isBehindModal } from "../ui/useModalFocus";
import "./CanvasFileHudOverlay.css";

import { cardOf } from "../../kernel/cards";
import { labelBounds, type Arrangement } from "./materialLayout";

const arrangements = [
  ["grid", <LineIcon><path d="M3 3h7v7H3zM14 3h7v7h-7zM3 14h7v7H3zM14 14h7v7h-7z" /></LineIcon>],
  ["row", <LineIcon><path d="M3 5h6v14H3zM15 5h6v14h-6z" /></LineIcon>],
  ["column", <LineIcon><path d="M5 3h14v6H5zM5 15h14v6H5z" /></LineIcon>],
  ["width", <LineIcon><path d="M3 4v16M21 4v16M6 12h12M10 8l-4 4 4 4M14 8l4 4-4 4" /></LineIcon>],
] as const;

function ArrangePicker({ change }: { change: (mode: Arrangement) => void }) {
  const id = useId();
  return <>
    <button type="button" popoverTarget={id} title={copy.canvasTools.arrange} aria-label={copy.canvasTools.arrange}>
      {arrangements[0][1]}
    </button>
    <div id={id} popover="auto" className="html-width-menu" role="group" aria-label={copy.canvasTools.arrangement}>
      {arrangements.map(([mode, icon]) =>
        <button key={mode} type="button" title={copy.canvasTools.arrangements[mode]} aria-label={copy.canvasTools.arrangements[mode]}
          popoverTarget={id} popoverTargetAction="hide" onClick={() => change(mode)}>{icon}</button>)}
    </div>
  </>;
}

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
  selected?: Readonly<Record<string, boolean>>,
): CanvasFileOverlayItem[] {
  const result: CanvasFileOverlayItem[] = [];
  for (const el of elements) {
    if (el.isDeleted || el.type !== "embeddable") continue;
    const card = cardOf(el);
    // The editor owns HTML labels. Only selected pages need a floating toolbar.
    if (card?.kind === "html" && selected && !selected[el.id]) continue;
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
  if (!selectedIds.length) return null;
  const picked = elements.filter(
    (el) => !el.isDeleted && selectedIds.includes(el.id),
  );
  if (picked.length !== selectedIds.length) return null;
  const isMedia = (el: SceneElement) =>
    (el.type === "image" && typeof el.fileId === "string") ||
    (el.type === "embeddable" && !!cardOf(el));
  if (!picked.some(el => cardOf(el)?.kind === "html") && !picked.every(isMedia)) return null;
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
  onFocusCanvas: () => void;
  onCopySelection: () => void;
  onCompare: (ids: string[]) => void;
  onArrange?: (mode: Arrangement) => void;
  viewportControl?: ReactNode;
  onQuickLook: (ids: string[]) => void;
  onOpenAlongside: (ids: string[], below: boolean) => void;
  onReloadHtml: (elementId: string) => void;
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
  onFocusCanvas, onCopySelection, onCompare, onArrange, viewportControl,
  onQuickLook,
  onOpenAlongside,
  onReloadHtml,
  onToggleEditMarkdown,
  referenceHandle,
  imageInfo,
  stylePopover,
}: CanvasFileHudOverlayProps) {
  const anchor = useRef<HTMLDivElement>(null);
  const [panel, setPanel] = useState<"info" | "style" | null>(null);
  const content = panel === "info" ? imageInfo : stylePopover;
  const available = Boolean(selectionBounds && viewport && content);
  const html = items.filter(item => item.kind === "html" && selectedIds.includes(item.id))
    .sort((a, b) => a.x - b.x || a.y - b.y);
  const restoreCanvas = html.length ? onFocusCanvas : undefined;
  useEffect(() => {
    if (!panel) return;
    if (!available) {
      setPanel(null);
      return;
    }
    const doc = anchor.current?.ownerDocument;
    if (!doc) return;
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
      if (!anchor.current || isBehindModal(anchor.current)) return;
      event.preventDefault();
      event.stopPropagation();
      if (restoreCanvas) restoreCanvas();
      else anchor.current?.querySelector<HTMLButtonElement>('[aria-expanded="true"]')?.focus();
      setPanel(null);
    };
    // A click in a cross-origin iframe never bubbles to this document.
    // Wait for the browser to update activeElement and leave focus there.
    const win = doc.defaultView;
    let pending = 0;
    const dismissOnFrameFocus = () => {
      if (!win) return;
      win.cancelAnimationFrame(pending);
      pending = win.requestAnimationFrame(() => {
        const frame = doc.activeElement;
        if (frame?.matches("iframe.v2-html-card__frame") &&
            anchor.current?.closest(".v2-canvas-host")?.contains(frame)) setPanel(null);
      });
    };
    win?.addEventListener("blur", dismissOnFrameFocus);
    doc.addEventListener("pointerdown", dismiss, true);
    doc.addEventListener("keydown", escape, true);
    return () => {
      win?.removeEventListener("blur", dismissOnFrameFocus);
      win?.cancelAnimationFrame(pending);
      doc.removeEventListener("pointerdown", dismiss, true);
      doc.removeEventListener("keydown", escape, true);
    };
  }, [panel, available, restoreCanvas]);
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

  const mixed = selectedIds.length > 2 || (html.length > 0 &&
    items.filter(item => selectedIds.includes(item.id)).length !== selectedIds.length);
  const barTarget = selectedCard ?? (selectionBounds ? project(selectionBounds) : null);

  const toolbarHeight = 40;
  // Both the selection bar and its popover must clear the bottom canvas tools.
  const toolsTop = viewBottom - 88;
  const lastBarTop = Math.max(viewTop + 8, toolsTop - toolbarHeight);
  const barTop = barTarget
    ? (() => {
        const above = barTarget.top - 28 - toolbarHeight;
        const below = barTarget.top + barTarget.h + 12;
        if (above >= viewTop + 8) return Math.min(above, lastBarTop);
        if (below <= lastBarTop) return below;
        return Math.min(Math.max(viewTop, barTarget.top) + 28, lastBarTop);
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
  const fitsOutside = Math.max(safeTop - viewTop - 16, toolsTop - safeBottom) >= (panel === "info" ? 240 : 340);
  const upper = fitsOutside ? safeTop : barTop;
  const lower = fitsOutside ? safeBottom : barBottom;
  const above = upper - viewTop - 16;
  const below = toolsTop - lower;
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
      {/* HTML titles are rendered with the live page by the editor. */}
      {visibleEntries.map(({ item, left, top, w }) => {
        if (item.kind === "html") return null;
        const isSelected = selectedIds.includes(item.id);
        const labelTop = Math.max(viewTop + 6, top - 24);
        const label = labelBounds(left - viewLeft, w, width);
        if (!label) return null;
        const hideLabelForBar =
          selectedCard?.item.id === item.id && top - viewTop < 72;
        if (hideLabelForBar) return null;
        return (
          <div
            key={item.id}
            className="canvas-file-hud__label"
            data-kind="document"
            data-selected={isSelected}
            style={{
              transform: `translate3d(${Math.round(viewLeft + label.left)}px, ${Math.round(
                labelTop,
              )}px, 0)`,
              maxWidth: label.maxWidth,
            }}
          >
            <span className="canvas-file-hud__kind">
              {fileIcon}
            </span>
            <span className="canvas-file-hud__name" title={item.name}>
              {item.name}
            </span>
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
            {html.length === 2 && selectedIds.length === 2 && (
              <button type="button" title={copy.canvasTools.compare} aria-label={copy.canvasTools.compare}
                onClick={() => onCompare(html.map(item => item.id))}>
                <LineIcon>
                  <path d="M12 3v18M3 12h5m-3-3 3 3-3 3m16-3h-5m3-3-3 3 3 3" />
                </LineIcon>
              </button>
            )}
            {onArrange && selectedIds.length > 1 && <ArrangePicker change={onArrange} />}
            {html.length > 0 && (
              <button type="button" title={copy.canvasTools.copyReference} aria-label={copy.canvasTools.copyReference}
                onClick={onCopySelection}>{copyIcon}</button>
            )}
            {referenceHandle}
            {!mixed && <><OpenAlongside
              pair={selectedIds.length === 2}
              onOpen={(below) => onOpenAlongside([...selectedIds], below)}
            />
            <button
              type="button"
              title={`${copy.assetLibrary.preview} (Space)`}
              aria-label={copy.assetLibrary.preview}
              onClick={() => {
                // Quick Look restores the previously focused element on close.
                restoreCanvas?.();
                onQuickLook([...selectedIds]);
              }}
            >
              {quickLookIcon}
            </button></>}
            {selectedCard?.item.kind === "html" && (
              <>
                {viewportControl}
                <button
                  type="button"
                  title={copy.htmlPresentation.restart}
                  aria-label={copy.htmlPresentation.restart}
                  onClick={() => {
                    onFocusCanvas();
                    onReloadHtml(selectedCard.item.id);
                  }}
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
                    ? copy.canvasTools.finish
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
              <button type="button" title={copy.inspector.title} aria-label={copy.inspector.title}
                aria-expanded={panel === "info"} data-active={panel === "info"}
                onClick={() => setPanel(panel === "info" ? null : "info")}>
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" aria-hidden="true">
                  <circle cx="12" cy="12" r="9"/><path d="M12 11v5m0-9v.2"/>
                </svg>
              </button>
            )}
            {stylePopover && (
              <button type="button" title={copy.canvasTools.style} aria-label={copy.canvasTools.style}
                aria-expanded={panel === "style"} data-active={panel === "style"}
                onClick={() => {
                  if (panel === "style") restoreCanvas?.();
                  setPanel(panel === "style" ? null : "style");
                }}>
                {settingsSlidersIcon}
              </button>
            )}
          </div>
          {panel && content && (
            <div className="selection-popover" style={popoverStyle} role="group"
              aria-label={panel === "info" ? copy.inspector.title : copy.canvasTools.style}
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
