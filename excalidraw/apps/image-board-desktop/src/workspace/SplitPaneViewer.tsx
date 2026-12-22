import React, { useEffect, useState } from "react";
import type { KernelHttpClient } from "../client/kernelClient";
import {
  actualSizeIcon,
  closeIcon,
  fitImageIcon,
  locateImageIcon,
  quickLookIcon,
  refreshIcon,
} from "../shell/CoreStudioIcons";
import { renderSafeMarkdown } from "./markdownRender";

export type PreviewTarget =
  | {
      key: string;
      source: "canvas";
      kind: "image";
      elementId: string;
      fileId: string;
      title: string;
      meta?: string;
    }
  | {
      key: string;
      source: "canvas";
      kind: "html";
      elementId: string;
      assetRef: string;
      title: string;
    }
  | {
      key: string;
      source: "canvas";
      kind: "markdown";
      elementId: string;
      markdown: string;
      title: string;
    }
  | {
      key: string;
      source: "linked";
      kind: "image" | "html" | "markdown" | "text" | "other";
      fileId: string;
      title: string;
      relative: string;
    };

export interface SplitPaneViewerProps {
  client: KernelHttpClient;
  projectId: string;
  pane: PreviewTarget;
  onClose: () => void;
  onQuickLook: (target: PreviewTarget) => void;
  onLocate?: (elementId: string) => void;
  onPlaceLinked?: (fileId: string) => void;
}

export const SplitPaneViewer: React.FC<SplitPaneViewerProps> = ({
  client,
  projectId,
  pane,
  onClose,
  onQuickLook,
  onLocate,
  onPlaceLinked,
}) => {
  const [imageUrl, setImageUrl] = useState<string | null>(null);
  const [markdownHtml, setMarkdownHtml] = useState<string | null>(null);
  const [reloadNonce, setReloadNonce] = useState(0);
  const [zoomFull, setZoomFull] = useState(false);

  useEffect(() => {
    let revokedUrl: string | null = null;
    let cancelled = false;
    setImageUrl(null);
    setMarkdownHtml(null);
    setZoomFull(false);

    if (pane.kind === "image") {
      void (async () => {
        try {
          if (pane.source === "canvas") {
            const { blob } = await client.fetchAssetBlob(
              projectId,
              pane.fileId,
              "original",
            );
            if (cancelled) return;
            revokedUrl = URL.createObjectURL(blob);
            setImageUrl(revokedUrl);
          } else {
            const res = await fetch(client.linkedFileRawUrl(projectId, pane.fileId));
            if (!res.ok || cancelled) return;
            const blob = await res.blob();
            if (cancelled) return;
            revokedUrl = URL.createObjectURL(blob);
            setImageUrl(revokedUrl);
          }
        } catch {
          // Handled cleanly by empty fallback.
        }
      })();
    } else if (pane.kind === "markdown" || pane.kind === "text") {
      if (pane.source === "canvas") {
        setMarkdownHtml(renderSafeMarkdown(pane.markdown));
      } else {
        void client
          .fetchLinkedText(projectId, pane.fileId)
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
  }, [client, pane, projectId]);

  const htmlSrc =
    pane.kind === "html"
      ? pane.source === "canvas"
        ? client.presentationUrl(projectId, pane.assetRef)
        : client.linkedFileRawUrl(projectId, pane.fileId)
      : null;

  return (
    <section className="v2-split-pane" aria-label={pane.title}>
      <header className="v2-split-pane__header">
        <div className="v2-split-pane__title-wrap">
          <span className="v2-split-pane__badge">
            {pane.source === "linked" ? "目录引用" : "画布"}
          </span>
          <span className="v2-split-pane__title" title={pane.title}>
            {pane.title}
          </span>
        </div>
        <div className="v2-split-pane__actions">
          {pane.source === "linked" && onPlaceLinked && (
            <button
              type="button"
              className="v2-small-btn"
              onClick={() => onPlaceLinked(pane.fileId)}
            >
              放上画布
            </button>
          )}
          {pane.source === "canvas" && onLocate && (
            <button
              type="button"
              className="v2-icon-btn"
              title="在画布上定位"
              onClick={() => onLocate(pane.elementId)}
            >
              {locateImageIcon}
            </button>
          )}
          {pane.kind === "image" && (
            <button
              type="button"
              className="v2-icon-btn"
              title={zoomFull ? "适应窗口" : "100% 原始尺寸"}
              onClick={() => setZoomFull((z) => !z)}
            >
              {zoomFull ? fitImageIcon : actualSizeIcon}
            </button>
          )}
          {pane.kind === "html" && (
            <button
              type="button"
              className="v2-icon-btn"
              title="重新加载演示"
              onClick={() => setReloadNonce((n) => n + 1)}
            >
              {refreshIcon}
            </button>
          )}
          <button
            type="button"
            className="v2-icon-btn"
            title="全屏预览 (Quick Look)"
            onClick={() => onQuickLook(pane)}
          >
            {quickLookIcon}
          </button>
          <button
            type="button"
            className="v2-icon-btn"
            title="关闭分栏"
            onClick={onClose}
          >
            {closeIcon}
          </button>
        </div>
      </header>

      <div className="v2-split-pane__body">
        {pane.kind === "image" && (
          <div className={`v2-split-image-wrap ${zoomFull ? "is-full" : ""}`}>
            {imageUrl ? (
              <img
                src={imageUrl}
                alt={pane.title}
                onDoubleClick={() => setZoomFull((z) => !z)}
              />
            ) : (
              <span className="v2-muted">正在加载高清原图…</span>
            )}
          </div>
        )}
        {pane.kind === "html" && htmlSrc && (
          <iframe
            key={reloadNonce}
            title={pane.title}
            src={htmlSrc}
            sandbox="allow-scripts allow-forms allow-popups"
            className="v2-split-iframe"
          />
        )}
        {(pane.kind === "markdown" || pane.kind === "text") && (
          <article
            className="v2-markdown-body"
            dangerouslySetInnerHTML={{ __html: markdownHtml ?? "" }}
          />
        )}
      </div>
    </section>
  );
};
