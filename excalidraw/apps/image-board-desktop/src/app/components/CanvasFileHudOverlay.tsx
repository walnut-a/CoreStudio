import { useSyncExternalStore } from "react";
import type { ExcalidrawElement } from "@excalidraw/element/types";
import { presentationAssetFromLink } from "../../shared/htmlPresentation";
import {
  documentAssetFromLink,
  markdownTitle,
  noteLink,
  previewKindForFile,
} from "../../shared/projectDocumentAsset";
import {
  getCanvasCardController,
  getCanvasCardControllersVersion,
  subscribeCanvasCardControllers,
  type CanvasCardRuntimeKind,
} from "./canvasFileCardRegistry";
import { copy } from "../copy";
import "./CanvasFileHudOverlay.css";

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
  kind: CanvasCardRuntimeKind;
  name: string;
  x: number;
  y: number;
  width: number;
  height: number;
}

export function extractCanvasFileOverlayItems(
  elements: readonly ExcalidrawElement[],
): CanvasFileOverlayItem[] {
  const result: CanvasFileOverlayItem[] = [];
  for (const el of elements) {
    if (el.isDeleted || el.type !== "embeddable") continue;
    const html = presentationAssetFromLink(el.link);
    if (html) {
      const name =
        typeof el.customData?.presentationName === "string" &&
        el.customData.presentationName
          ? el.customData.presentationName
          : html;
      result.push({
        id: el.id,
        kind: "html",
        name,
        x: el.x,
        y: el.y,
        width: el.width,
        height: el.height,
      });
      continue;
    }
    const doc = documentAssetFromLink(el.link);
    if (doc) {
      const name =
        typeof el.customData?.presentationName === "string" &&
        el.customData.presentationName
          ? el.customData.presentationName
          : doc.split("/").pop() ?? doc;
      result.push({
        id: el.id,
        kind: previewKindForFile(name),
        name,
        x: el.x,
        y: el.y,
        width: el.width,
        height: el.height,
      });
      continue;
    }
    if (el.link === noteLink) {
      const inline = String(el.customData?.markdown ?? "");
      result.push({
        id: el.id,
        kind: "markdown",
        name: markdownTitle(inline),
        x: el.x,
        y: el.y,
        width: el.width,
        height: el.height,
      });
    }
  }
  return result;
}

function kindShortLabel(kind: CanvasCardRuntimeKind) {
  switch (kind) {
    case "html":
      return "HTML";
    case "video":
      return "MP4";
    case "pdf":
      return "PDF";
    case "audio":
      return "AUD";
    case "markdown":
      return "MD";
    case "text":
      return "TXT";
    case "attachment":
      return "FILE";
  }
}

export const FAR_ZOOM_MIN_WIDTH = 420;
export const FAR_ZOOM_MIN_HEIGHT = 280;

export function shouldPreferFullscreenForRect(width: number, height: number) {
  return width < FAR_ZOOM_MIN_WIDTH || height < FAR_ZOOM_MIN_HEIGHT;
}

export function CanvasFileHudOverlay({
  items,
  viewport,
  selectedIds,
  disabled = false,
  onQuickLook,
}: {
  items: readonly CanvasFileOverlayItem[];
  viewport: CanvasViewportSnapshot | null;
  selectedIds: readonly string[];
  disabled?: boolean;
  onQuickLook?: (id: string) => void;
}) {
  // Re-render whenever any mounted card updates its live/interacting/snapshot state.
  useSyncExternalStore(
    subscribeCanvasCardControllers,
    getCanvasCardControllersVersion,
    getCanvasCardControllersVersion,
  );

  if (disabled || !viewport || !items.length) return null;

  // Hide canvas HUD whenever any card is currently in fullscreen popover.
  for (const item of items) {
    if (getCanvasCardController(item.id)?.fullscreen) return null;
  }

  const { scrollX, scrollY, zoom, offsetLeft, offsetTop, width, height } =
    viewport;
  const viewLeft = offsetLeft;
  const viewTop = offsetTop;
  const viewRight = offsetLeft + width;
  const viewBottom = offsetTop + height;

  const visibleEntries = items
    .map((item) => {
      const left = (item.x + scrollX) * zoom + offsetLeft;
      const top = (item.y + scrollY) * zoom + offsetTop;
      const w = item.width * zoom;
      const h = item.height * zoom;
      return { item, left, top, w, h, controller: getCanvasCardController(item.id) };
    })
    .filter(
      ({ left, top, w, h }) =>
        w > 12 &&
        h > 12 &&
        left + w > viewLeft &&
        left < viewRight &&
        top + h > viewTop &&
        top < viewBottom,
    );

  // Active floating toolbar target: interacting card takes priority, else single selected file card.
  const interactingEntry = visibleEntries.find(
    ({ controller }) => controller?.interacting,
  );
  const selectedEntry =
    interactingEntry ??
    (selectedIds.length === 1
      ? visibleEntries.find(({ item }) => item.id === selectedIds[0])
      : undefined);

  const labels = copy.htmlPresentation;

  return (
    <div className="canvas-file-hud-layer" aria-hidden={false}>
      {/* 1. Figma-style constant screen-size external labels for every file card */}
      {visibleEntries.map(({ item, left, top, w, h, controller }) => {
        const isRunning = Boolean(controller?.running);
        const isInteracting = Boolean(controller?.interacting);
        const isSelected = selectedIds.includes(item.id);
        const labelTop = Math.max(viewTop + 6, top - 24);
        const labelLeft = Math.max(viewLeft + 8, Math.min(viewRight - 140, left));
        const maxLabelWidth = Math.max(110, Math.min(280, w + 80));
        // Hide the label when the contextual action bar sits directly above this card.
        const hideLabelForBar =
          selectedEntry?.item.id === item.id && top - viewTop < 72;
        return (
          <div key={item.id}>
            {!hideLabelForBar && (
              <div
                className="canvas-file-hud__label"
                data-kind={item.kind}
                data-running={isRunning}
                data-interacting={isInteracting}
                data-selected={isSelected}
                style={{
                  transform: `translate3d(${Math.round(labelLeft)}px, ${Math.round(labelTop)}px, 0)`,
                  maxWidth: `${Math.round(maxLabelWidth)}px`,
                }}
              >
                {item.kind === "html" && (
                  <span
                    className="canvas-file-hud__dot"
                    data-live={isRunning}
                    data-interacting={isInteracting}
                    aria-hidden="true"
                  />
                )}
                <span className="canvas-file-hud__kind">
                  {kindShortLabel(item.kind)}
                </span>
                <span className="canvas-file-hud__name" title={item.name}>
                  {item.name}
                </span>
              </div>
            )}
            {isInteracting && (
              <div
                className="canvas-file-hud__focus-ring"
                style={{
                  transform: `translate3d(${Math.round(left)}px, ${Math.round(top)}px, 0)`,
                  width: `${Math.round(w)}px`,
                  height: `${Math.round(h)}px`,
                }}
                aria-hidden="true"
              />
            )}
          </div>
        );
      })}

      {/* 2. Screen-space contextual action bar (replaces Excalidraw's fake URL popup) */}
      {selectedEntry && selectedEntry.controller && (() => {
        const { item, left, top, w, h, controller } = selectedEntry;
        const centerX = left + w / 2;
        const barTop = Math.max(viewTop + 10, top - 56);
        const clampedCenterX = Math.max(
          viewLeft + 180,
          Math.min(viewRight - 180, centerX),
        );
        const preferFullscreen = shouldPreferFullscreenForRect(w, h);
        const snapState = controller.snapshotState ?? "idle";
        return (
          <div
            className="canvas-file-hud__bar"
            role="toolbar"
            aria-label={item.name}
            data-interacting={controller.interacting}
            style={{
              transform: `translate3d(${Math.round(clampedCenterX)}px, ${Math.round(barTop)}px, 0) translateX(-50%)`,
            }}
            onPointerDown={(e) => e.stopPropagation()}
          >
            {controller.kind === "html" ? (
              controller.interacting ? (
                <>
                  <span className="canvas-file-hud__bar-status">
                    <span className="canvas-file-hud__dot" data-live="true" data-interacting="true" />
                    {labels.interactingBadge}
                  </span>
                  {controller.capture && (
                    <button
                      type="button"
                      className="canvas-file-hud__btn"
                      data-snapshot-state={snapState}
                      disabled={snapState === "capturing"}
                      onClick={(e) => {
                        e.currentTarget.blur();
                        controller.capture?.();
                      }}
                    >
                      {snapState === "capturing"
                        ? labels.snapshotting
                        : snapState === "saved"
                        ? `✓ ${labels.snapshotted}`
                        : labels.snapshot}
                    </button>
                  )}
                  {controller.toggleFullscreen && (
                    <button
                      type="button"
                      className="canvas-file-hud__btn"
                      onClick={(e) => {
                        e.currentTarget.blur();
                        controller.toggleFullscreen?.();
                      }}
                    >
                      {labels.fullScreen}
                    </button>
                  )}
                  {controller.popout && (
                    <button
                      type="button"
                      className="canvas-file-hud__btn"
                      onClick={(e) => {
                        e.currentTarget.blur();
                        controller.popout?.();
                      }}
                    >
                      {labels.popout}
                    </button>
                  )}
                  <span className="canvas-file-hud__sep" aria-hidden="true" />
                  <button
                    type="button"
                    className="canvas-file-hud__btn canvas-file-hud__btn--exit"
                    onClick={(e) => {
                      e.currentTarget.blur();
                      controller.exitInteractive();
                    }}
                  >
                    {labels.doneInteracting}
                  </button>
                </>
              ) : (
                <>
                  <button
                    type="button"
                    className="canvas-file-hud__btn canvas-file-hud__btn--primary"
                    onClick={(e) => {
                      e.currentTarget.blur();
                      controller.enterInteractive(preferFullscreen);
                    }}
                  >
                    {preferFullscreen
                      ? labels.fullscreenInteract
                      : labels.enterInteract}
                  </button>
                  {controller.toggleFullscreen && !preferFullscreen && (
                    <button
                      type="button"
                      className="canvas-file-hud__btn"
                      onClick={(e) => {
                        e.currentTarget.blur();
                        controller.toggleFullscreen?.();
                      }}
                    >
                      {labels.fullScreen}
                    </button>
                  )}
                  {controller.running && controller.capture && (
                    <button
                      type="button"
                      className="canvas-file-hud__btn"
                      data-snapshot-state={snapState}
                      disabled={snapState === "capturing"}
                      onClick={(e) => {
                        e.currentTarget.blur();
                        controller.capture?.();
                      }}
                    >
                      {snapState === "capturing"
                        ? labels.snapshotting
                        : snapState === "saved"
                        ? `✓ ${labels.snapshotted}`
                        : labels.snapshot}
                    </button>
                  )}
                  {controller.running && controller.popout && (
                    <button
                      type="button"
                      className="canvas-file-hud__btn"
                      onClick={(e) => {
                        e.currentTarget.blur();
                        controller.popout?.();
                      }}
                    >
                      {labels.popout}
                    </button>
                  )}
                  {controller.running && controller.stop && (
                    <button
                      type="button"
                      className="canvas-file-hud__btn"
                      onClick={(e) => {
                        e.currentTarget.blur();
                        controller.stop?.();
                      }}
                    >
                      {labels.stop}
                    </button>
                  )}
                </>
              )
            ) : controller.kind === "video" ? (
              <>
                <button
                  type="button"
                  className={
                    controller.interacting
                      ? "canvas-file-hud__btn canvas-file-hud__btn--exit"
                      : "canvas-file-hud__btn canvas-file-hud__btn--primary"
                  }
                  onClick={(e) => {
                    e.currentTarget.blur();
                    if (controller.interacting) controller.exitInteractive();
                    else controller.enterInteractive(false);
                  }}
                >
                  {controller.interacting
                    ? labels.pauseMedia
                    : labels.playMedia}
                </button>
                {controller.capture && (
                  <button
                    type="button"
                    className="canvas-file-hud__btn"
                    data-snapshot-state={snapState}
                    disabled={snapState === "capturing"}
                    onClick={(e) => {
                      e.currentTarget.blur();
                      controller.capture?.();
                    }}
                  >
                    {snapState === "capturing"
                      ? labels.snapshotting
                      : snapState === "saved"
                      ? `✓ ${labels.snapshotted}`
                      : labels.snapshot}
                  </button>
                )}
                {onQuickLook && (
                  <button
                    type="button"
                    className="canvas-file-hud__btn"
                    onClick={(e) => {
                      e.currentTarget.blur();
                      onQuickLook(item.id);
                    }}
                  >
                    {labels.deck.quickLook}
                  </button>
                )}
              </>
            ) : controller.kind === "pdf" ? (
              <>
                <button
                  type="button"
                  className={
                    controller.interacting
                      ? "canvas-file-hud__btn canvas-file-hud__btn--exit"
                      : "canvas-file-hud__btn canvas-file-hud__btn--primary"
                  }
                  onClick={(e) => {
                    e.currentTarget.blur();
                    if (controller.interacting) controller.exitInteractive();
                    else if (preferFullscreen && onQuickLook)
                      onQuickLook(item.id);
                    else controller.enterInteractive(false);
                  }}
                >
                  {controller.interacting
                    ? labels.exitPdf
                    : labels.browsePdf}
                </button>
                {onQuickLook && (
                  <button
                    type="button"
                    className="canvas-file-hud__btn"
                    onClick={(e) => {
                      e.currentTarget.blur();
                      onQuickLook(item.id);
                    }}
                  >
                    {labels.deck.quickLook}
                  </button>
                )}
              </>
            ) : controller.kind === "markdown" ? (
              <>
                <button
                  type="button"
                  className="canvas-file-hud__btn canvas-file-hud__btn--primary"
                  onClick={(e) => {
                    e.currentTarget.blur();
                    controller.enterInteractive(false);
                  }}
                >
                  {copy.workbench.editMarkdown}
                </button>
                {onQuickLook && (
                  <button
                    type="button"
                    className="canvas-file-hud__btn"
                    onClick={(e) => {
                      e.currentTarget.blur();
                      onQuickLook(item.id);
                    }}
                  >
                    {labels.deck.quickLook}
                  </button>
                )}
              </>
            ) : onQuickLook && controller.kind !== "attachment" ? (
              <button
                type="button"
                className="canvas-file-hud__btn canvas-file-hud__btn--primary"
                onClick={(e) => {
                  e.currentTarget.blur();
                  onQuickLook(item.id);
                }}
              >
                {labels.deck.quickLook}
              </button>
            ) : null}
          </div>
        );
      })()}
    </div>
  );
}
