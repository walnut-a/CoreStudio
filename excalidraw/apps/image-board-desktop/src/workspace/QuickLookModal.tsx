import React, { useLayoutEffect, useRef, useState } from "react";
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

export interface QuickLookModalProps {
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
  const idle = usePreviewControlsIdle(deckRef, Boolean(item));

  useLayoutEffect(() => {
    const deck = deckRef.current;
    const previous = deck?.ownerDocument.activeElement as HTMLElement | null;
    deck?.focus({ preventScroll: true });
    return () => previous?.focus?.({ preventScroll: true });
  }, []);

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

  return (
    <div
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

      <div className="presentation-deck__stage">
        {items.length > 1 && (
          <button
            type="button"
            disabled={activeIndex === 0}
            className={`v2-ql-nav v2-ql-nav--prev v2-quicklook__chrome ${
              idle ? "is-idle" : ""
            }`}
            aria-label="上一项"
            title="上一项"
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

        {item.kind === "html" && (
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
            aria-label="下一项"
            title="下一项"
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
                title="重新加载"
                aria-label="重新加载"
                data-label="重新加载"
                onClick={() => setReloadNonce((n) => n + 1)}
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
                title="添加到画布"
                aria-label="添加到画布"
                data-label="添加到画布"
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
};
