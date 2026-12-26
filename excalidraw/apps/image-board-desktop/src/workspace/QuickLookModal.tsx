import React, { useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import type { CanvasHost, LivePresentation } from "../canvas/host";
import type { KernelHttpClient } from "../client/kernelClient";
import type { ImageRecord, ImageRecordMap } from "../client/types";
import {
  addToCanvasIcon,
  browseNextIcon,
  browsePreviousIcon,
  closeIcon,
  openAlongsideIcon,
  refreshIcon,
} from "../ui/CoreStudioIcons";
import { copy } from "../ui/copy";
import { PresentationFrame } from "./PresentationFrame";
import { MarkdownBody, useDocumentView } from "./MarkdownBody";
import { ImageDetailStage, type PreviewTarget } from "./SplitPaneViewer";
import { usePreviewControlsIdle } from "./usePreviewControlsIdle";
import "./FileToolbar.css";
import "./PresentationDeck.css";

// Tab inside a cross-origin iframe never sends a key event to the parent.
// Bracket the live frame and the controls without moving either one.
function keepPreviewFocus(surface: HTMLElement) {
  const boundary = (index: number) => {
    const edge = surface.ownerDocument.createElement("span");
    edge.tabIndex = 0;
    edge.style.position = "absolute";
    edge.onfocus = () => {
      const targets = surface.querySelectorAll<HTMLElement>(
        'iframe, button:enabled, input:enabled, a[href]',
      );
      Array.from(targets).at(index)?.focus({ preventScroll: true });
    };
    return edge;
  };
  const first = boundary(-1), last = boundary(0);
  surface.prepend(first);
  surface.append(last);
  return () => {
    first.remove();
    last.remove();
  };
}

export interface QuickLookModalProps {
  canvasHost?: React.RefObject<CanvasHost | null>;
  client: KernelHttpClient;
  projectId: string;
  items: PreviewTarget[];
  activeIndex: number;
  imageRecords?: ImageRecordMap;
  projectPath?: string;
  isDesktop?: boolean;
  onIndexChange: (index: number) => void;
  onClose: () => void;
  onOpenInSplit?: (target: PreviewTarget) => void;
  onPlaceLinked?: (fileId: string) => void;
  onLocate?: (elementId: string) => void;
  onLocateFileId?: (fileId: string) => void;
  onCopyText?: (text: string, label: string) => void;
  onRevealPath?: (fullPath: string) => void;
  onReuseGeneration?: (record: ImageRecord) => void;
}

/**
 * Authentic v1 Full-Bleed PresentationDeck Quick Look:
 * - Edge-to-edge full window surface respecting macOS traffic lights (`data-window-controls`)
 * - Floating actions and bottom controls share the preview idle state.
 * - Reuses `ImageDetailStage` for smooth zero-flash image zoom/pan & inline image information
 */
export const QuickLookModal: React.FC<QuickLookModalProps> = ({
  canvasHost,
  client,
  projectId,
  items,
  activeIndex,
  imageRecords,
  projectPath,
  isDesktop = true,
  onIndexChange,
  onClose,
  onOpenInSplit,
  onPlaceLinked,
  onLocate,
  onLocateFileId,
  onCopyText,
  onRevealPath,
  onReuseGeneration,
}) => {
  const item = items[activeIndex];
  const documentView = useDocumentView(projectId, item);
  const [reloadNonce, setReloadNonce] = useState(0);
  const deckRef = useRef<HTMLDivElement | null>(null);
  const placement = item?.source === "canvas" && item.kind === "html" ? item.elementId : undefined;
  const [active, setActive] = useState<{ id: string; live?: LivePresentation }>();
  const close = useRef(onClose);
  close.current = onClose;
  useLayoutEffect(() => {
    const previous = deckRef.current?.ownerDocument.activeElement as HTMLElement | null;
    return () => previous?.focus?.({ preventScroll: true });
  }, []);
  useLayoutEffect(() => {
    if (!placement || !canvasHost) {
      setActive(undefined);
      return;
    }
    const live = canvasHost.current?.present?.(placement, () => close.current());
    setActive({ id: placement, live });
    return () => live?.release();
  }, [canvasHost, placement]);
  const live = active?.id === placement ? active?.live : undefined;
  // Don't start a second document while the surface is being resolved.
  const pending = !!placement && !!canvasHost && active?.id !== placement;
  const idle = usePreviewControlsIdle(deckRef, !!item && !pending, item?.key);
  useLayoutEffect(() => {
    const deck = deckRef.current;
    if (!deck || pending) return;
    deck.focus({ preventScroll: true });
    return keepPreviewFocus(live?.surface ?? deck);
  }, [live, pending, item?.key]);

  const onKeyDown = (e: React.KeyboardEvent) => {
    const target = e.target as HTMLElement;
    if (e.defaultPrevented || e.nativeEvent.isComposing ||
        target.closest("input,textarea,select,[contenteditable=true]")) return;
    if (e.key === "Escape" || (e.key === " " && !target.closest("button"))) {
      onClose();
    } else if (e.key === "ArrowLeft" && activeIndex > 0) {
      onIndexChange(activeIndex - 1);
    } else if (e.key === "ArrowRight" && activeIndex < items.length - 1) {
      onIndexChange(activeIndex + 1);
    } else {
      return;
    }
    e.preventDefault();
    e.stopPropagation();
  };

  if (!item) return null;

  const titleLabel =
    items.length > 1
      ? `${item.title} (${activeIndex + 1} / ${items.length})`
      : item.title;

  const overlay = (
    <div
      data-live={live ? "true" : undefined}
      ref={deckRef}
      tabIndex={-1}
      onKeyDown={onKeyDown}
      className="presentation-deck v2-presentation-deck-overlay"
      role="dialog"
      aria-modal="true"
      aria-label={titleLabel}
    >
      <div className={`v2-lightbox-top-actions v2-quicklook__chrome ${idle ? "is-idle" : ""}`}>
        {onOpenInSplit && (
          <button
            type="button"
            className="v2-lightbox-circle-btn"
            title={copy.workspace.add}
            aria-label={copy.workspace.add}
            onClick={() => {
              onOpenInSplit(item);
              onClose();
            }}
          >
            {openAlongsideIcon}
          </button>
        )}
        <button
          type="button"
          className="v2-lightbox-circle-btn"
          title={copy.htmlPresentation.deck.exit}
          aria-keyshortcuts="Escape"
          aria-label={copy.htmlPresentation.deck.exit}
          onClick={onClose}
        >
          {closeIcon}
        </button>
      </div>

      {item.kind === "html" && idle && <div className="preview-wake" aria-hidden="true" />}
      <div className="presentation-deck__stage">
        {items.length > 1 && (
          <button
            type="button"
            disabled={activeIndex === 0}
            className={`v2-ql-nav v2-ql-nav--prev v2-quicklook__chrome ${
              idle ? "is-idle" : ""
            }`}
            aria-label={copy.assetLibrary.previousItem}
            title={copy.assetLibrary.previousItem}
            onClick={() => onIndexChange(activeIndex - 1)}
          >
            {browsePreviousIcon}
          </button>
        )}

        {item.kind === "image" && (
          <ImageDetailStage
            client={client}
            projectId={projectId}
            source={item.source}
            fileId={item.fileId}
            title={item.title}
            elementId={item.source === "canvas" ? item.elementId : undefined}
            imageRecord={
              item.source === "canvas" ? imageRecords?.[item.fileId] ?? null : null
            }
            allImageRecords={imageRecords}
            projectPath={projectPath}
            isDesktop={isDesktop}
            controlsIdle={idle}
            onLocate={
              onLocate
                ? (elId) => {
                    onLocate(elId);
                    onClose();
                  }
                : undefined
            }
            onLocateFileId={
              onLocateFileId
                ? (fid) => {
                    onLocateFileId(fid);
                    onClose();
                  }
                : undefined
            }
            onPlaceLinked={onPlaceLinked}
            onCopyText={onCopyText}
            onRevealPath={onRevealPath}
            onReuseGeneration={
              onReuseGeneration
                ? (rec) => {
                    onReuseGeneration(rec);
                    onClose();
                  }
                : undefined
            }
          />
        )}

        {item.kind === "html" && !live && !pending && (
          <PresentationFrame
            key={`${documentView.key}:${reloadNonce}`}
            client={client}
            projectId={projectId}
            title={item.title}
            asset={item.source === "canvas" ? item.assetRef : "linked_" + item.fileId}
            onExit={onClose}
            className="v2-ql-iframe"
          />
        )}

        {(item.kind === "markdown" || item.kind === "text") && (
          <MarkdownBody
            key={documentView.key}
            plainText={documentView.plainText}
            client={client}
            projectId={projectId}
            asset={item.source === "linked" ? item.fileId : item.assetRef}
            inline={item.source === "canvas" ? item.markdown : undefined}
            documentBundle={item.source === "canvas" ? item.documentBundle : undefined}
          />
        )}

        {items.length > 1 && (
          <button
            type="button"
            disabled={activeIndex === items.length - 1}
            className={`v2-ql-nav v2-ql-nav--next v2-quicklook__chrome ${
              idle ? "is-idle" : ""
            }`}
            aria-label={copy.assetLibrary.nextItem}
            title={copy.assetLibrary.nextItem}
            onClick={() => onIndexChange(activeIndex + 1)}
          >
            {browseNextIcon}
          </button>
        )}
      </div>

      {/* Bottom FileToolbar for non-image deck items (HTML/Markdown) */}
      {item.kind !== "image" && (
        <div
          className={`image-browse-detail__pill file-tools v2-quicklook__chrome ${
            idle ? "is-idle" : ""
          }`}
          role="toolbar"
          aria-label={copy.workspace.fileActions}
        >
          {documentView.toggle}
          {item.kind === "html" && (
            <div className="file-view-group">
              <button
                type="button"
                className="image-browse-detail__pill-btn"
                title={copy.assetLibrary.reload}
                aria-label={copy.assetLibrary.reload}
                data-label={copy.assetLibrary.reload}
                onClick={() => live ? live.reload() : setReloadNonce((n) => n + 1)}
              >
                {refreshIcon}
              </button>
            </div>
          )}
          {item.source === "linked" && onPlaceLinked && (
            <div className="file-view-group">
              <button
                type="button"
                className="image-browse-detail__pill-btn"
                title={copy.linked.place}
                aria-label={copy.linked.place}
                data-label={copy.linked.place}
                onClick={() => onPlaceLinked(item.fileId)}
              >
                {addToCanvasIcon}
              </button>
            </div>
          )}
        </div>
      )}
    </div>
  );
  return live ? createPortal(overlay, live.surface) : overlay;
};
