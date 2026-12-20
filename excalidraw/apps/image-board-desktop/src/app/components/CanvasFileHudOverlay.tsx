import {
  useSyncExternalStore,
  type CSSProperties,
  type ReactElement,
} from "react";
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
  type CanvasCardController,
  type CanvasCardRuntimeKind,
} from "./canvasFileCardRegistry";
import { copy } from "../copy";
import { sourceIdFromLink, sourceKind } from "../../shared/linkedDirectories";
import { getElementsSceneBounds, type SceneBounds } from "../sceneGeometry";
import { deckSlides } from "./PresentationDeck";
import { OpenAlongside } from "./Workspace";
import {
  browsePagesIcon,
  checkIcon,
  closeIcon,
  playIcon,
  popoutIcon,
  quickLookIcon,
  refreshIcon,
  snapshotIcon,
  sourceLinkIcon,
  stopIcon,
  toolFreedrawIcon,
} from "./CoreStudioIcons";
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
  sourceId?: string;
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
    const sourceId = sourceIdFromLink(el.link);
    if (sourceId) {
      const name = String(el.customData?.presentationName ?? "");
      result.push({
        id: el.id,
        sourceId,
        kind: sourceKind(name),
        name,
        x: el.x,
        y: el.y,
        width: el.width,
        height: el.height,
      });
      continue;
    }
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

// A single embedded file already has a card controller. Native images and
// pairs share the same toolbar but need bounds from the actual selection.
export function getCanvasSelectionBounds(
  elements: readonly ExcalidrawElement[],
  selectedIds: readonly string[],
): SceneBounds | null {
  if (!selectedIds.length || selectedIds.length > 2) return null;
  const picked = elements.filter(
    (el) => selectedIds.includes(el.id) && !el.isDeleted,
  );
  if (picked.length !== selectedIds.length) return null;
  if (picked.length === 1) {
    if (picked[0].type !== "image" || !picked[0].fileId) return null;
  } else if (deckSlides(picked, (id) => id).length !== 2) {
    return null;
  }
  return getElementsSceneBounds(picked);
}

function kindShortLabel(kind: CanvasCardRuntimeKind) {
  switch (kind) {
    case "image":
      return "IMG";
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

interface FileActions {
  onQuickLook?: (ids: string[]) => void;
  onOpenAlongside?: (ids: string[]) => void;
  onInspectSource?: (id: string) => void;
}

export function CanvasFileHudOverlay({
  items,
  viewport,
  selectedIds,
  selectionBounds,
  disabled = false,
  ...actions
}: FileActions & {
  items: readonly CanvasFileOverlayItem[];
  viewport: CanvasViewportSnapshot | null;
  selectedIds: readonly string[];
  selectionBounds?: SceneBounds | null;
  disabled?: boolean;
}) {
  useSyncExternalStore(
    subscribeCanvasCardControllers,
    getCanvasCardControllersVersion,
    getCanvasCardControllersVersion,
  );

  if (disabled || !viewport || (!items.length && !selectionBounds)) return null;

  const { scrollX, scrollY, zoom, offsetLeft, offsetTop, width, height } =
    viewport;
  const viewLeft = offsetLeft;
  const viewTop = offsetTop;
  const viewRight = offsetLeft + width;
  const viewBottom = offsetTop + height;

  const project = (bounds: SceneBounds) => ({
    left: (bounds.x + scrollX) * zoom + offsetLeft,
    top: (bounds.y + scrollY) * zoom + offsetTop,
    w: bounds.width * zoom,
    h: bounds.height * zoom,
  });
  const visible = ({ left, top, w, h }: ReturnType<typeof project>) =>
    w > 0 &&
    h > 0 &&
    left + w > viewLeft &&
    left < viewRight &&
    top + h > viewTop &&
    top < viewBottom;

  const visibleEntries = items
    .map((item) => ({
      item,
      ...project(item),
      controller: getCanvasCardController(item.id),
    }))
    .filter((entry) => entry.w > 12 && entry.h > 12 && visible(entry));

  // Keep the active player in control while it has focus.
  const interactingEntry = visibleEntries.find(
    ({ controller }) => controller?.interacting,
  );
  const selectedEntry =
    interactingEntry ??
    (selectedIds.length === 1
      ? visibleEntries.find(({ item }) => item.id === selectedIds[0])
      : undefined);

  const target = selectedEntry?.controller
    ? selectedEntry
    : selectionBounds && project(selectionBounds);

  return (
    <div
      className="canvas-file-hud-layer"
      aria-hidden={false}
      style={
        {
          "--hud-left": `max(var(--workbench-left-inset, 0px), ${viewLeft}px)`,
          "--hud-right": `max(var(--workbench-right-inset, 0px), 100vw - ${viewRight}px)`,
          clipPath: `inset(${viewTop}px var(--hud-right) calc(100% - ${viewBottom}px) var(--hud-left))`,
        } as CSSProperties
      }
    >
      {/* Keep labels at a constant screen size as the canvas zooms. */}
      {visibleEntries.map(({ item, left, top, w, h, controller }) => {
        const isRunning = Boolean(controller?.running);
        const isInteracting = Boolean(controller?.interacting);
        const isSelected = selectedIds.includes(item.id);
        const labelTop = Math.max(viewTop + 6, top - 24);
        const labelLeft = Math.max(
          viewLeft + 8,
          Math.min(viewRight - 140, left),
        );
        const maxLabelWidth = Math.max(110, Math.min(280, w + 80));
        // Keep the top resize handles clear when the card reaches the pane edge.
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
                  transform: `translate3d(${Math.round(
                    labelLeft,
                  )}px, ${Math.round(labelTop)}px, 0)`,
                  maxWidth: `${Math.round(maxLabelWidth)}px`,
                }}
              >
                <span className="canvas-file-hud__kind">
                  {item.sourceId ? "↗ " : ""}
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
                  transform: `translate3d(${Math.round(left)}px, ${Math.round(
                    top,
                  )}px, 0)`,
                  width: `${Math.round(w)}px`,
                  height: `${Math.round(h)}px`,
                }}
                aria-hidden="true"
              />
            )}
          </div>
        );
      })}

      {target && visible(target) && (
        <CanvasFileToolbar
          {...actions}
          bounds={target}
          viewTop={viewTop}
          viewBottom={viewBottom}
          item={selectedEntry?.item}
          controller={selectedEntry?.controller}
          selectedIds={selectedIds}
        />
      )}
    </div>
  );
}

function FileTool({
  label,
  icon,
  onClick,
  active,
  snapshotState,
}: {
  label: string;
  icon: ReactElement;
  onClick: () => void;
  active?: boolean;
  snapshotState?: CanvasCardController["snapshotState"];
}) {
  const busy = snapshotState === "capturing";
  return (
    <button
      type="button"
      title={label}
      aria-label={label}
      aria-busy={busy || undefined}
      disabled={busy}
      data-active={active}
      data-snapshot-state={snapshotState}
      onClick={(event) => {
        if (event.detail) event.currentTarget.blur();
        onClick();
      }}
    >
      {busy ? refreshIcon : icon}
    </button>
  );
}

function CanvasFileToolbar({
  bounds,
  viewTop,
  viewBottom,
  item,
  controller,
  selectedIds,
  onQuickLook,
  onOpenAlongside,
  onInspectSource,
}: FileActions & {
  bounds: { left: number; top: number; w: number; h: number };
  viewTop: number;
  viewBottom: number;
  item?: CanvasFileOverlayItem;
  controller?: CanvasCardController;
  selectedIds: readonly string[];
}) {
  const { left, top, w, h } = bounds;
  // Clear the rotation handle above, or the resize handles below. A tall
  // selection can cover the entire pane, so keep the actions within reach.
  const above = top - 28 - 36;
  const below = top + h + 12;
  const barTop =
    above >= viewTop + 8
      ? above
      : below + 36 <= viewBottom - 8
      ? below
      : Math.max(viewTop, top) + 28;
  const ids = item ? [item.id] : [...selectedIds];
  const pair = ids.length === 2;
  const labels = copy.htmlPresentation;
  const snapState = controller?.snapshotState ?? "idle";
  const video = controller?.kind === "video";
  const pdf = controller?.kind === "pdf";
  const editNote = controller?.kind === "markdown" && !item?.sourceId;
  const canPreview = controller?.kind !== "attachment";

  return (
    <div
      className="canvas-file-hud__anchor"
      style={
        {
          "--selection-left": `${left}px`,
          "--selection-right": `${left + w}px`,
          top: Math.round(barTop),
        } as CSSProperties
      }
    >
      <div
        className="canvas-file-hud__bar"
        role="toolbar"
        aria-label={
          item?.name ?? (pair ? copy.workspace.pair : copy.workbench.image)
        }
        data-interacting={controller?.interacting}
        onPointerDown={(event) => event.stopPropagation()}
      >
        {onOpenAlongside && canPreview && (
          <OpenAlongside pair={pair} onOpen={() => onOpenAlongside(ids)} />
        )}
        {item?.sourceId && onInspectSource && (
          <FileTool
            label={copy.linked.sourceInfo}
            icon={sourceLinkIcon}
            onClick={() => onInspectSource(item.id)}
          />
        )}
        {controller?.kind === "html" && (
          <>
            <FileTool
              label={labels.enterInteract}
              icon={quickLookIcon}
              onClick={() => {
                if (onQuickLook) onQuickLook(ids);
                else controller.enterInteractive(true);
              }}
            />
            {controller.popout && (
              <FileTool
                label={labels.popout}
                icon={popoutIcon}
                onClick={controller.popout}
              />
            )}
          </>
        )}
        {video && (
          <FileTool
            label={
              controller.interacting ? labels.pauseMedia : labels.playMedia
            }
            icon={controller.interacting ? stopIcon : playIcon}
            active={controller.interacting}
            onClick={() => {
              if (controller.interacting) controller.exitInteractive();
              else controller.enterInteractive(false);
            }}
          />
        )}
        {pdf && (
          <FileTool
            label={controller.interacting ? labels.exitPdf : labels.browsePdf}
            icon={controller.interacting ? closeIcon : browsePagesIcon}
            active={controller.interacting}
            onClick={() => {
              if (controller.interacting) controller.exitInteractive();
              else if ((w < 420 || h < 280) && onQuickLook) onQuickLook(ids);
              else controller.enterInteractive(false);
            }}
          />
        )}
        {video && controller.capture && (
          <FileTool
            label={
              snapState === "capturing"
                ? labels.snapshotting
                : snapState === "saved"
                ? labels.snapshotted
                : labels.snapshot
            }
            icon={snapState === "saved" ? checkIcon : snapshotIcon}
            snapshotState={snapState}
            onClick={controller.capture}
          />
        )}
        {editNote && (
          <FileTool
            label={copy.workbench.editMarkdown}
            icon={toolFreedrawIcon}
            onClick={() => controller.enterInteractive(false)}
          />
        )}
        {onQuickLook && canPreview && controller?.kind !== "html" && (
          <FileTool
            label={labels.deck.quickLook}
            icon={quickLookIcon}
            onClick={() => onQuickLook(ids)}
          />
        )}
      </div>
    </div>
  );
}
