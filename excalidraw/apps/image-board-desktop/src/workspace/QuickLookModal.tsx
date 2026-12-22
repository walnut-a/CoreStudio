import React, { useEffect, useState } from "react";
import type { KernelHttpClient } from "../client/kernelClient";
import { renderSafeMarkdown } from "./markdownRender";
import type { PreviewTarget } from "./SplitPaneViewer";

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
  const target = items[activeIndex];
  const [imageUrl, setImageUrl] = useState<string | null>(null);
  const [markdownHtml, setMarkdownHtml] = useState<string | null>(null);
  const [zoomed, setZoomed] = useState(false);
  const [reloadNonce, setReloadNonce] = useState(0);

  // Keyboard navigation: Esc/Space close, ArrowLeft/ArrowRight step
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape" || e.key === " ") {
        e.preventDefault();
        onClose();
      } else if (e.key === "ArrowLeft" && items.length > 1) {
        e.preventDefault();
        onIndexChange((activeIndex - 1 + items.length) % items.length);
      } else if (e.key === "ArrowRight" && items.length > 1) {
        e.preventDefault();
        onIndexChange((activeIndex + 1) % items.length);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [activeIndex, items.length, onClose, onIndexChange]);

  useEffect(() => {
    if (!target) return;
    let revokedUrl: string | null = null;
    let cancelled = false;
    setImageUrl(null);
    setMarkdownHtml(null);
    setZoomed(false);

    if (target.kind === "image") {
      void (async () => {
        try {
          const blob =
            target.source === "canvas"
              ? (
                  await client.fetchAssetBlob(
                    projectId,
                    target.fileId,
                    "original",
                  )
                ).blob
              : await (
                  await fetch(client.linkedFileRawUrl(projectId, target.fileId))
                ).blob();
          if (cancelled) return;
          revokedUrl = URL.createObjectURL(blob);
          setImageUrl(revokedUrl);
        } catch {
          // Keep clean empty fallback.
        }
      })();
    } else if (target.kind === "markdown" || target.kind === "text") {
      if (target.source === "canvas") {
        setMarkdownHtml(renderSafeMarkdown(target.markdown));
      } else {
        void client
          .fetchLinkedText(projectId, target.fileId)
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
  }, [client, projectId, target]);

  if (!target) return null;

  const htmlSrc =
    target.kind === "html"
      ? target.source === "canvas"
        ? client.presentationUrl(projectId, target.assetRef)
        : client.linkedFileRawUrl(projectId, target.fileId)
      : null;

  return (
    <div
      className="v2-quicklook-backdrop"
      role="dialog"
      aria-modal="true"
      aria-label={target.title}
      onClick={onClose}
    >
      <div className="v2-quicklook" onClick={(e) => e.stopPropagation()}>
        <header className="v2-quicklook__bar">
          <div className="v2-quicklook__title-group">
            <strong>{target.title}</strong>
            {items.length > 1 && (
              <span className="v2-quicklook__counter">
                {activeIndex + 1} / {items.length}
              </span>
            )}
          </div>
          <div className="v2-quicklook__actions">
            {target.kind === "image" && (
              <button
                type="button"
                className="v2-ql-btn"
                onClick={() => setZoomed((z) => !z)}
              >
                {zoomed ? "适应屏幕" : "100% 细节"}
              </button>
            )}
            {target.kind === "html" && (
              <button
                type="button"
                className="v2-ql-btn"
                onClick={() => setReloadNonce((n) => n + 1)}
              >
                ↻ 重载
              </button>
            )}
            {onOpenInSplit && (
              <button
                type="button"
                className="v2-ql-btn"
                onClick={() => {
                  onOpenInSplit(target);
                  onClose();
                }}
              >
                ◫ 分栏打开
              </button>
            )}
            {target.source === "linked" && onPlaceLinked && (
              <button
                type="button"
                className="v2-ql-btn"
                onClick={() => onPlaceLinked(target.fileId)}
              >
                ＋ 放上画布
              </button>
            )}
            <button
              type="button"
              className="v2-ql-btn v2-ql-btn--close"
              onClick={onClose}
            >
              ✕ Esc
            </button>
          </div>
        </header>

        <div className="v2-quicklook__stage">
          {items.length > 1 && (
            <button
              type="button"
              className="v2-ql-nav v2-ql-nav--prev"
              title="上一张 (←)"
              onClick={() =>
                onIndexChange((activeIndex - 1 + items.length) % items.length)
              }
            >
              ‹
            </button>
          )}

          {target.kind === "image" && (
            <div className={`v2-ql-image-wrap ${zoomed ? "is-zoomed" : ""}`}>
              {imageUrl ? (
                <img
                  src={imageUrl}
                  alt={target.title}
                  onDoubleClick={() => setZoomed((z) => !z)}
                />
              ) : (
                <span className="v2-ql-loading">正在加载高清原图…</span>
              )}
            </div>
          )}

          {target.kind === "html" && htmlSrc && (
            <iframe
              key={reloadNonce}
              title={target.title}
              src={htmlSrc}
              sandbox="allow-scripts allow-forms allow-popups"
              className="v2-ql-iframe"
            />
          )}

          {(target.kind === "markdown" || target.kind === "text") && (
            <div className="v2-ql-markdown">
              <article
                className="v2-markdown-body"
                dangerouslySetInnerHTML={{ __html: markdownHtml ?? "" }}
              />
            </div>
          )}

          {items.length > 1 && (
            <button
              type="button"
              className="v2-ql-nav v2-ql-nav--next"
              title="下一张 (→)"
              onClick={() => onIndexChange((activeIndex + 1) % items.length)}
            >
              ›
            </button>
          )}
        </div>
      </div>
    </div>
  );
};
