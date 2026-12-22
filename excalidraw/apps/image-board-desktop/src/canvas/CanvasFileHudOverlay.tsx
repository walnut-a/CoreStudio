import type { CSSProperties } from "react";
import type { SceneElement } from "../client/types";
import {
  quickLookIcon,
  refreshIcon,
  settingsSlidersIcon,
  toolFreedrawIcon,
} from "../ui/CoreStudioIcons";
import { OpenAlongside } from "../ui/Workspace";
import { copy } from "../ui/copy";
import "./CanvasFileHudOverlay.css";

const PRESENTATION_PREFIX = "corestudio-presentation://";
const NOTE_LINK = "corestudio-note://markdown";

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
  kind: "html" | "markdown";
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
    const link = el.link ?? "";
    if (link.startsWith(PRESENTATION_PREFIX)) {
      const asset = decodeURIComponent(link.slice(PRESENTATION_PREFIX.length));
      const name =
        typeof el.customData?.presentationName === "string" &&
        el.customData.presentationName
          ? el.customData.presentationName
          : asset;
      result.push({
        id: el.id,
        kind: "html",
        name,
        x: el.x,
        y: el.y,
        width: el.width,
        height: el.height,
      });
    } else if (link === NOTE_LINK) {
      const md =
        typeof el.customData?.markdown === "string"
          ? el.customData.markdown
          : "";
      const name =
        (typeof el.customData?.title === "string" && el.customData.title) ||
        md
          .split("\n")
          .map((l) => l.replace(/^#+\s*/, "").trim())
          .find(Boolean) ||
        "Markdown 笔记";
      result.push({
        id: el.id,
        kind: "markdown",
        name: name.slice(0, 48),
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
    (el.type === "embeddable" &&
      (String(el.link ?? "").startsWith(PRESENTATION_PREFIX) ||
        el.link === NOTE_LINK));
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
  onOpenAlongside: (ids: string[]) => void;
  onReloadHtml: (elementId: string) => void;
  onToggleInteractHtml: (elementId: string) => void;
  onToggleEditMarkdown: (elementId: string) => void;
  onInspect: () => void;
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
  onInspect,
}: CanvasFileHudOverlayProps) {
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
            data-kind={item.kind}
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
              {item.kind === "html" ? "HTML" : "MD"}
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
            <OpenAlongside
              pair={selectedIds.length === 2}
              onOpen={() => onOpenAlongside([...selectedIds])}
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
            {selectedCard?.item.kind === "markdown" && (
              <button
                type="button"
                title={
                  editingMarkdownId === selectedCard.item.id
                    ? "完成编辑"
                    : "编辑 Markdown"
                }
                aria-label="编辑 Markdown"
                data-active={editingMarkdownId === selectedCard.item.id}
                onClick={() => onToggleEditMarkdown(selectedCard.item.id)}
              >
                {toolFreedrawIcon}
              </button>
            )}
            <button
              type="button"
              title={copy.workbench.inspect}
              aria-label={copy.workbench.inspect}
              onClick={onInspect}
            >
              {settingsSlidersIcon}
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
