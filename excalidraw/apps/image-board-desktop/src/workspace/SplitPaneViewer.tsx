import React, { useEffect, useRef, useState } from "react";
import type { KernelHttpClient } from "../client/kernelClient";
import {
  actualSizeIcon,
  addToCanvasIcon,
  fitImageIcon,
  locateImageIcon,
  quickLookIcon,
  refreshIcon,
  zoomInIcon,
  zoomOutIcon,
} from "../ui/CoreStudioIcons";
import { copy } from "../ui/copy";
import { renderSafeMarkdown } from "./markdownRender";
import "./FileToolbar.css";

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
  onQuickLook,
  onLocate,
  onPlaceLinked,
}) => {
  const [imageUrl, setImageUrl] = useState<string | null>(null);
  const [markdownHtml, setMarkdownHtml] = useState<string | null>(null);
  const [reloadNonce, setReloadNonce] = useState(0);
  const [zoomScale, setZoomScale] = useState<number | "fit">("fit");
  const [pan, setPan] = useState<{ x: number; y: number }>({ x: 0, y: 0 });
  const [panning, setPanning] = useState(false);
  const dragRef = useRef<{ startX: number; startY: number; origX: number; origY: number } | null>(
    null,
  );

  const paneKey = pane.key;
  const paneSource = pane.source;
  const paneKind = pane.kind;
  const paneFileId = "fileId" in pane ? pane.fileId : "";
  const paneMarkdown =
    pane.source === "canvas" && pane.kind === "markdown" ? pane.markdown : "";

  useEffect(() => {
    let revokedUrl: string | null = null;
    let cancelled = false;
    setImageUrl(null);
    setMarkdownHtml(null);
    setZoomScale("fit");
    setPan({ x: 0, y: 0 });

    if (paneKind === "image" && paneFileId) {
      void (async () => {
        try {
          if (paneSource === "canvas") {
            const { blob } = await client.fetchAssetBlob(
              projectId,
              paneFileId,
              "original",
            );
            if (cancelled) return;
            revokedUrl = URL.createObjectURL(blob);
            setImageUrl(revokedUrl);
          } else {
            const res = await fetch(client.linkedFileRawUrl(projectId, paneFileId));
            if (!res.ok || cancelled) return;
            const blob = await res.blob();
            if (cancelled) return;
            revokedUrl = URL.createObjectURL(blob);
            setImageUrl(revokedUrl);
          }
        } catch {
          // Graceful empty state
        }
      })();
    } else if (paneKind === "markdown" || paneKind === "text") {
      if (paneSource === "canvas") {
        setMarkdownHtml(renderSafeMarkdown(paneMarkdown));
      } else if (paneFileId) {
        void client
          .fetchLinkedText(projectId, paneFileId)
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
  }, [client, paneFileId, paneKey, paneKind, paneMarkdown, paneSource, projectId]);

  const htmlSrc =
    pane.kind === "html"
      ? pane.source === "canvas"
        ? client.presentationUrl(projectId, pane.assetRef)
        : client.linkedFileRawUrl(projectId, pane.fileId)
      : null;

  const isZoomed = zoomScale !== "fit";

  const resetView = () => {
    setZoomScale("fit");
    setPan({ x: 0, y: 0 });
  };

  const stepZoom = (factor: number) => {
    setZoomScale((cur) => {
      const base = cur === "fit" ? 1 : cur;
      const next = Math.max(0.25, Math.min(5, Math.round(base * factor * 100) / 100));
      return next;
    });
  };

  return (
    <section className="v2-split-pane image-browse-detail" aria-label={pane.title}>
      <div className="v2-split-pane__body">
        {pane.kind === "image" && (
          <div
            className={`v2-split-image-wrap ${isZoomed ? "is-pan-ready" : ""} ${
              panning ? "is-panning" : ""
            }`}
            onWheel={(e) => {
              if (e.ctrlKey || e.metaKey) {
                e.preventDefault();
                stepZoom(e.deltaY < 0 ? 1.15 : 1 / 1.15);
              }
            }}
            onPointerDown={(e) => {
              if (!isZoomed || e.button !== 0) return;
              e.currentTarget.setPointerCapture(e.pointerId);
              setPanning(true);
              dragRef.current = {
                startX: e.clientX,
                startY: e.clientY,
                origX: pan.x,
                origY: pan.y,
              };
            }}
            onPointerMove={(e) => {
              if (!dragRef.current) return;
              setPan({
                x: dragRef.current.origX + (e.clientX - dragRef.current.startX),
                y: dragRef.current.origY + (e.clientY - dragRef.current.startY),
              });
            }}
            onPointerUp={() => {
              dragRef.current = null;
              setPanning(false);
            }}
            onPointerCancel={() => {
              dragRef.current = null;
              setPanning(false);
            }}
          >
            {imageUrl ? (
              <img
                src={imageUrl}
                alt={pane.title}
                draggable={false}
                style={
                  isZoomed
                    ? {
                        transform: `translate3d(${pan.x}px, ${pan.y}px, 0) scale(${zoomScale})`,
                        maxWidth: "none",
                        maxHeight: "none",
                      }
                    : undefined
                }
                onDoubleClick={() => {
                  if (isZoomed) resetView();
                  else setZoomScale(1);
                }}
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
            className="v2-markdown-body v2-split-markdown"
            dangerouslySetInnerHTML={{ __html: markdownHtml ?? "" }}
          />
        )}

        {/* Authentic v1 Bottom Floating FileToolbar inside Split Pane */}
        <div
          className="image-browse-detail__pill file-tools"
          role="toolbar"
          aria-label={copy.workspace.fileActions}
        >
          {pane.kind === "image" && (
            <div className="file-view-group">
              <button
                type="button"
                title="缩小"
                aria-label="缩小"
                onClick={() => stepZoom(1 / 1.25)}
              >
                {zoomOutIcon}
              </button>
              <button
                type="button"
                title={isZoomed ? "适应窗口" : "1:1 原始尺寸"}
                aria-pressed={isZoomed}
                onClick={() => (isZoomed ? resetView() : setZoomScale(1))}
              >
                {isZoomed ? fitImageIcon : actualSizeIcon}
              </button>
              <button
                type="button"
                title="放大"
                aria-label="放大"
                onClick={() => stepZoom(1.25)}
              >
                {zoomInIcon}
              </button>
            </div>
          )}

          {pane.kind === "html" && (
            <div className="file-view-group">
              <button
                type="button"
                title="重新加载演示"
                aria-label="重新加载演示"
                onClick={() => setReloadNonce((n) => n + 1)}
              >
                {refreshIcon}
              </button>
            </div>
          )}

          <div className="file-view-group">
            {pane.source === "canvas" && onLocate && (
              <button
                type="button"
                title="在画布上定位"
                aria-label="在画布上定位"
                onClick={() => onLocate(pane.elementId)}
              >
                {locateImageIcon}
              </button>
            )}
            {pane.source === "linked" && onPlaceLinked && (
              <button
                type="button"
                title="复制副本放上画布"
                aria-label="放上画布"
                onClick={() => onPlaceLinked(pane.fileId)}
              >
                {addToCanvasIcon}
              </button>
            )}
            <button
              type="button"
              title="全屏预览 (Quick Look)"
              aria-label="全屏预览"
              onClick={() => onQuickLook(pane)}
            >
              {quickLookIcon}
            </button>
          </div>
        </div>
      </div>
    </section>
  );
};
