import React, { useEffect, useRef, useState } from "react";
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
import { renderSafeMarkdown } from "./markdownRender";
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
  isMacDesktop?: boolean;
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
 * - Authentic `.file-view-heading` bar + auto-hiding `.file-tools` bottom pill
 * - Reuses `ImageDetailStage` for smooth zero-flash image zoom/pan & toggleable Inspector drawer
 */
export const QuickLookModal: React.FC<QuickLookModalProps> = ({
  client,
  projectId,
  items,
  activeIndex,
  imageRecords,
  projectPath,
  isDesktop = true,
  isMacDesktop = false,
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
  const [markdownHtml, setMarkdownHtml] = useState<string | null>(null);
  const [reloadNonce, setReloadNonce] = useState(0);
  const deckRef = useRef<HTMLDivElement | null>(null);
  const idle = usePreviewControlsIdle(deckRef, Boolean(item));

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        onClose();
      } else if (e.key === " " && !(e.target as HTMLElement)?.closest("button,input,textarea")) {
        e.preventDefault();
        onClose();
      } else if (e.key === "ArrowLeft" && activeIndex > 0) {
        e.preventDefault();
        onIndexChange(activeIndex - 1);
      } else if (e.key === "ArrowRight" && activeIndex < items.length - 1) {
        e.preventDefault();
        onIndexChange(activeIndex + 1);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [activeIndex, items.length, onClose, onIndexChange]);

  const itemKey = item?.key ?? "";
  const itemSource = item?.source ?? "canvas";
  const itemKind = item?.kind ?? "image";
  const itemFileId = item && "fileId" in item ? item.fileId : "";
  const itemMarkdown =
    item && item.source === "canvas" && item.kind === "markdown"
      ? item.markdown
      : "";

  useEffect(() => {
    if (!itemKey) return;
    let cancelled = false;
    setMarkdownHtml(null);
    if (itemKind === "markdown" || itemKind === "text") {
      if (itemSource === "canvas") {
        setMarkdownHtml(renderSafeMarkdown(itemMarkdown));
      } else if (itemFileId) {
        void client
          .fetchLinkedText(projectId, itemFileId)
          .then((text) => {
            if (!cancelled) setMarkdownHtml(renderSafeMarkdown(text));
          })
          .catch(() => {});
      }
    }
    return () => {
      cancelled = true;
    };
  }, [client, itemFileId, itemKey, itemKind, itemMarkdown, itemSource, projectId]);

  if (!item) return null;

  const htmlSrc =
    item.kind === "html"
      ? item.source === "canvas"
        ? client.presentationUrl(projectId, item.assetRef)
        : client.linkedFileRawUrl(projectId, item.fileId)
      : null;

  const titleLabel =
    items.length > 1
      ? `${item.title} (${activeIndex + 1} / ${items.length})`
      : item.title;

  return (
    <div
      ref={deckRef}
      className="presentation-deck v2-presentation-deck-overlay"
      role="dialog"
      aria-modal="true"
      aria-label={item.title}
      data-window-controls={isMacDesktop ? "true" : undefined}
    >
      {/* Authentic v1 `.file-view-heading` bar respecting macOS traffic lights */}
      <div className="file-view-heading">
        <span title={item.title}>{titleLabel}</span>
        {onOpenInSplit && (
          <button
            type="button"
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
          title={copy.htmlPresentation.deck.exit}
          aria-keyshortcuts="Escape"
          aria-label={copy.htmlPresentation.deck.exit}
          onClick={onClose}
        >
          {closeIcon}
        </button>
      </div>

      <div className="presentation-deck__stage">
        {activeIndex > 0 && (
          <button
            type="button"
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

        {item.kind === "html" && htmlSrc && (
          <iframe
            key={reloadNonce}
            title={item.title}
            src={htmlSrc}
            sandbox="allow-scripts allow-forms allow-popups"
            className="v2-ql-iframe"
          />
        )}

        {(item.kind === "markdown" || item.kind === "text") && (
          <article
            className="v2-markdown-body"
            dangerouslySetInnerHTML={{
              __html: markdownHtml ?? "<p>读取中…</p>",
            }}
          />
        )}

        {activeIndex < items.length - 1 && (
          <button
            type="button"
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
