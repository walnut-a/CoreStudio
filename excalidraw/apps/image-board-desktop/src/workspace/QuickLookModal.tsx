import React, { useEffect, useRef, useState } from "react";
import type { KernelHttpClient } from "../client/kernelClient";
import {
  actualSizeIcon,
  addToCanvasIcon,
  browseNextIcon,
  browsePreviousIcon,
  closeIcon,
  fitImageIcon,
  openAlongsideIcon,
  refreshIcon,
  zoomInIcon,
  zoomOutIcon,
} from "../ui/CoreStudioIcons";
import { copy } from "../ui/copy";
import { renderSafeMarkdown } from "./markdownRender";
import type { PreviewTarget } from "./SplitPaneViewer";
import { usePreviewControlsIdle } from "./usePreviewControlsIdle";
import "./FileToolbar.css";

export interface QuickLookModalProps {
  client: KernelHttpClient;
  projectId: string;
  items: PreviewTarget[];
  activeIndex: number;
  onIndexChange: (index: number) => void;
  onClose: () => void;
  onOpenInSplit?: (target: PreviewTarget) => void;
  onPlaceLinked?: (fileId: string) => void;
}

export const QuickLookModal: React.FC<QuickLookModalProps> = ({
  client,
  projectId,
  items,
  activeIndex,
  onIndexChange,
  onClose,
  onOpenInSplit,
  onPlaceLinked,
}) => {
  const item = items[activeIndex];
  const [imageUrl, setImageUrl] = useState<string | null>(null);
  const [markdownHtml, setMarkdownHtml] = useState<string | null>(null);
  const [zoomScale, setZoomScale] = useState<number | "fit">("fit");
  const [reloadNonce, setReloadNonce] = useState(0);
  const controlsRef = useRef<HTMLDivElement | null>(null);
  const idle = usePreviewControlsIdle(controlsRef, Boolean(item));

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        onClose();
      } else if (e.key === "ArrowLeft" && activeIndex > 0) {
        e.preventDefault();
        onIndexChange(activeIndex - 1);
      } else if (e.key === "ArrowRight" && activeIndex < items.length - 1) {
        e.preventDefault();
        onIndexChange(activeIndex + 1);
      } else if (e.key === "=" || e.key === "+") {
        e.preventDefault();
        setZoomScale((z) => Math.min(4, (z === "fit" ? 1 : z) * 1.25));
      } else if (e.key === "-") {
        e.preventDefault();
        setZoomScale((z) => Math.max(0.25, (z === "fit" ? 1 : z) / 1.25));
      } else if (e.key === "0") {
        e.preventDefault();
        setZoomScale("fit");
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
    let revokedUrl: string | null = null;
    let cancelled = false;
    setImageUrl(null);
    setMarkdownHtml(null);
    setZoomScale("fit");

    if (itemKind === "image" && itemFileId) {
      void (async () => {
        try {
          if (itemSource === "canvas") {
            const { blob } = await client.fetchAssetBlob(
              projectId,
              itemFileId,
              "original",
            );
            if (cancelled) return;
            revokedUrl = URL.createObjectURL(blob);
            setImageUrl(revokedUrl);
          } else {
            const res = await fetch(client.linkedFileRawUrl(projectId, itemFileId));
            if (!res.ok || cancelled) return;
            const blob = await res.blob();
            if (cancelled) return;
            revokedUrl = URL.createObjectURL(blob);
            setImageUrl(revokedUrl);
          }
        } catch {
          // Graceful fallback
        }
      })();
    } else if (itemKind === "markdown" || itemKind === "text") {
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
      if (revokedUrl) URL.revokeObjectURL(revokedUrl);
    };
  }, [client, itemFileId, itemKey, itemKind, itemMarkdown, itemSource, projectId]);

  if (!item) return null;

  const htmlSrc =
    item.kind === "html"
      ? item.source === "canvas"
        ? client.presentationUrl(projectId, item.assetRef)
        : client.linkedFileRawUrl(projectId, item.fileId)
      : null;

  return (
    <div
      className={`v2-quicklook-backdrop image-browse-detail ${
        idle ? "v2-quicklook--idle" : ""
      }`}
      role="dialog"
      aria-modal="true"
      aria-label={item.title}
      onClick={onClose}
    >
      <div
        className="v2-quicklook v2-quicklook--deck"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Authentic v1 FileToolbar top heading */}
        <div
          ref={controlsRef}
          className={`file-view-heading v2-quicklook__chrome ${
            idle ? "is-idle" : ""
          }`}
        >
          <span>
            {item.title}
            {items.length > 1 ? ` · ${activeIndex + 1} / ${items.length}` : ""}
          </span>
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
            title="关闭 (Esc)"
            aria-label="关闭"
            onClick={onClose}
          >
            {closeIcon}
          </button>
        </div>

        {/* Main stage */}
        <div className="v2-quicklook__stage image-browse-detail__stage">
          {item.kind === "image" && (
            <div
              className={`v2-ql-image-wrap ${
                zoomScale !== "fit" ? "is-zoomed" : ""
              }`}
            >
              {imageUrl ? (
                <img
                  src={imageUrl}
                  alt={item.title}
                  style={
                    zoomScale !== "fit"
                      ? { transform: `scale(${zoomScale})`, transformOrigin: "center" }
                      : undefined
                  }
                  onClick={() =>
                    setZoomScale((z) => (z === "fit" ? 1 : "fit"))
                  }
                />
              ) : (
                <span className="v2-muted">正在加载高清原图…</span>
              )}
            </div>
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
              className="v2-ql-markdown v2-markdown-body"
              dangerouslySetInnerHTML={{ __html: markdownHtml ?? "" }}
            />
          )}

          {/* Authentic v1 bottom floating FileToolbar pill */}
          <div
            className={`image-browse-detail__pill file-tools v2-quicklook__chrome ${
              idle ? "is-idle" : ""
            }`}
            role="toolbar"
            aria-label={copy.workspace.fileActions}
          >
            {items.length > 1 && (
              <div className="file-view-group">
                <button
                  type="button"
                  disabled={activeIndex <= 0}
                  title="上一项 (←)"
                  aria-label="上一项"
                  onClick={() => onIndexChange(activeIndex - 1)}
                >
                  {browsePreviousIcon}
                </button>
                <button
                  type="button"
                  disabled={activeIndex >= items.length - 1}
                  title="下一项 (→)"
                  aria-label="下一项"
                  onClick={() => onIndexChange(activeIndex + 1)}
                >
                  {browseNextIcon}
                </button>
              </div>
            )}

            {item.kind === "image" && (
              <div className="file-view-group">
                <button
                  type="button"
                  title="缩小 (-)"
                  aria-label="缩小"
                  onClick={() =>
                    setZoomScale((z) => Math.max(0.25, (z === "fit" ? 1 : z) / 1.25))
                  }
                >
                  {zoomOutIcon}
                </button>
                <button
                  type="button"
                  title={zoomScale === "fit" ? "1:1 原始尺寸" : "适应窗口 (0)"}
                  aria-pressed={zoomScale !== "fit"}
                  onClick={() => setZoomScale((z) => (z === "fit" ? 1 : "fit"))}
                >
                  {zoomScale === "fit" ? actualSizeIcon : fitImageIcon}
                </button>
                <button
                  type="button"
                  title="放大 (+)"
                  aria-label="放大"
                  onClick={() =>
                    setZoomScale((z) => Math.min(4, (z === "fit" ? 1 : z) * 1.25))
                  }
                >
                  {zoomInIcon}
                </button>
              </div>
            )}

            {item.kind === "html" && (
              <div className="file-view-group">
                <button
                  type="button"
                  title="重新加载"
                  aria-label="重新加载"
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
                  title="复制副本放上画布"
                  aria-label="放上画布"
                  onClick={() => onPlaceLinked(item.fileId)}
                >
                  {addToCanvasIcon}
                </button>
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
