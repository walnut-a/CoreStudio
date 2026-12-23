import React, {
  Suspense,
  lazy,
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type CSSProperties,
} from "react";
import type { KernelHttpClient } from "../client/kernelClient";
import type { ImageRecord, ImageRecordMap } from "../client/types";
import {
  actualSizeIcon,
  closeIcon,
  addToCanvasIcon,
  fitImageIcon,
  locateImageIcon,
  quickLookIcon,
  refreshIcon,
  rightDockIcon,
  zoomInIcon,
  zoomOutIcon,
} from "../ui/CoreStudioIcons";
import { copy } from "../ui/copy";
import { renderSafeMarkdown } from "./markdownRender";
import "./FileToolbar.css";
import "./ImageBrowseView.css";

const LazyInspectorPanel = lazy(async () => {
  const mod = await import("./InspectorPanel");
  return { default: mod.InspectorPanel };
});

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

export interface DetailTransform {
  scale: number;
  x: number;
  y: number;
}

const MIN_DETAIL_ZOOM = 0.5;
const MAX_DETAIL_ZOOM = 6;
const DETAIL_ZOOM_STEP = 1.35;
const DEFAULT_TRANSFORM: DetailTransform = { scale: 1, x: 0, y: 0 };

function clampDetailTransform(
  t: DetailTransform,
  bounds: { width: number; height: number },
  aspectRatio: number,
): DetailTransform {
  if (!bounds.width || !bounds.height || t.scale <= 1) {
    return { scale: t.scale, x: 0, y: 0 };
  }
  const stageAspect = bounds.width / bounds.height;
  const baseW =
    aspectRatio >= stageAspect ? bounds.width : bounds.height * aspectRatio;
  const baseH =
    aspectRatio >= stageAspect ? bounds.width / aspectRatio : bounds.height;
  const maxX = Math.max(0, (baseW * t.scale - bounds.width) / 2);
  const maxY = Math.max(0, (baseH * t.scale - bounds.height) / 2);
  return {
    scale: t.scale,
    x: Math.max(-maxX, Math.min(maxX, t.x)),
    y: Math.max(-maxY, Math.min(maxY, t.y)),
  };
}

/**
 * Shared authentic v1 ImageDetail interactive viewport:
 * - Thumbnail-first → decoded original swap (zero white flash)
 * - Cursor-anchored wheel zoom + clamped translate3d pan
 * - True 1:1 pixel ratio calculation & double-click Fit ↔ 1:1
 * - Authentic `.image-browse-detail__pill.file-tools` with `::before` tooltips
 * - Optional in-pane toggleable ImageInspector drawer
 */
export const ImageDetailStage: React.FC<{
  client: KernelHttpClient;
  projectId: string;
  source: "canvas" | "linked";
  fileId: string;
  title: string;
  elementId?: string;
  imageRecord?: ImageRecord | null;
  allImageRecords?: ImageRecordMap;
  projectPath?: string;
  isDesktop?: boolean;
  controlsIdle?: boolean;
  toolbarHidden?: boolean;
  onHideToolbar?: () => void;
  onQuickLook?: () => void;
  onLocate?: (elementId: string) => void;
  onLocateFileId?: (fileId: string) => void;
  onPlaceLinked?: (fileId: string) => void;
  onCopyText?: (text: string, label: string) => void;
  onRevealPath?: (fullPath: string) => void;
  onReuseGeneration?: (record: ImageRecord) => void;
}> = ({
  client,
  projectId,
  source,
  fileId,
  title,
  elementId,
  imageRecord,
  allImageRecords,
  projectPath,
  isDesktop = true,
  controlsIdle = false,
  toolbarHidden = false,
  onHideToolbar,
  onQuickLook,
  onLocate,
  onLocateFileId,
  onPlaceLinked,
  onCopyText,
  onRevealPath,
  onReuseGeneration,
}) => {
  const stageRef = useRef<HTMLDivElement | null>(null);
  const [thumbUrl, setThumbUrl] = useState<string | null>(null);
  const [fullUrl, setFullUrl] = useState<string | null>(null);
  const [naturalSize, setNaturalSize] = useState<{ w: number; h: number } | null>(
    imageRecord?.width && imageRecord?.height
      ? { w: imageRecord.width, h: imageRecord.height }
      : null,
  );
  const [transform, setTransform] = useState<DetailTransform>(DEFAULT_TRANSFORM);
  const [actual, setActual] = useState(1);
  const [panning, setPanning] = useState(false);
  const [propertiesOpen, setPropertiesOpen] = useState(false);
  useEffect(() => {
    if (toolbarHidden) setPropertiesOpen(false);
  }, [toolbarHidden]);
  const dragRef = useRef<{
    pointerId: number;
    startX: number;
    startY: number;
    originX: number;
    originY: number;
  } | null>(null);

  const aspect =
    naturalSize && naturalSize.w > 0 && naturalSize.h > 0
      ? naturalSize.w / naturalSize.h
      : imageRecord?.width && imageRecord?.height
      ? imageRecord.width / imageRecord.height
      : 4 / 3;

  // Load thumb immediately (if canvas) + decode full original offscreen → zero flash!
  useEffect(() => {
    let cancelled = false;
    const urlsToRevoke: string[] = [];
    setThumbUrl(null);
    setFullUrl(null);
    setTransform(DEFAULT_TRANSFORM);
    setPanning(false);
    dragRef.current = null;

    const loadFull = async () => {
      try {
        let blob: Blob;
        if (source === "canvas") {
          const res = await client.fetchAssetBlob(projectId, fileId, "original");
          blob = res.blob;
        } else {
          const res = await fetch(client.linkedFileRawUrl(projectId, fileId));
          if (!res.ok) return;
          blob = await res.blob();
        }
        if (cancelled) return;
        const objUrl = URL.createObjectURL(blob);
        urlsToRevoke.push(objUrl);
        const probe = new Image();
        probe.src = objUrl;
        try {
          await probe.decode();
        } catch {
          // Some SVGs don't support decode(); proceed
        }
        if (cancelled) return;
        if (probe.naturalWidth && probe.naturalHeight) {
          setNaturalSize({ w: probe.naturalWidth, h: probe.naturalHeight });
        }
        setFullUrl(objUrl);
      } catch {
        // Ignore load errors
      }
    };

    if (source === "canvas") {
      void client
        .fetchAssetBlob(projectId, fileId, "thumb")
        .then(({ blob }) => {
          if (cancelled) return;
          const u = URL.createObjectURL(blob);
          urlsToRevoke.push(u);
          setThumbUrl(u);
        })
        .catch(() => {});
    }

    void loadFull();

    return () => {
      cancelled = true;
      for (const u of urlsToRevoke) URL.revokeObjectURL(u);
    };
  }, [client, fileId, projectId, source]);

  // Compute true 1:1 zoom ratio whenever stage resizes or image decodes
  useLayoutEffect(() => {
    const stage = stageRef.current;
    if (!stage || !naturalSize?.w || !naturalSize?.h) {
      setActual(1);
      return;
    }
    const update = () => {
      const bounds = stage.getBoundingClientRect();
      if (!bounds.width || !bounds.height) return;
      setActual(Math.max(naturalSize.w / bounds.width, naturalSize.h / bounds.height));
      setTransform((prev) => clampDetailTransform(prev, bounds, aspect));
    };
    update();
    if (typeof ResizeObserver === "undefined") return;
    const obs = new ResizeObserver(update);
    obs.observe(stage);
    return () => obs.disconnect();
  }, [aspect, naturalSize?.h, naturalSize?.w]);

  const minZoom = Math.min(MIN_DETAIL_ZOOM, actual);
  const maxZoom = Math.max(MAX_DETAIL_ZOOM, actual);
  const isActualSize = actual !== 1 && Math.abs(transform.scale - actual) < 0.01;
  const sizeLabel = isActualSize ? copy.browse.fit : copy.browse.actualSize;

  const zoomBy = useCallback(
    (factor: number, clientPoint?: { x: number; y: number }) => {
      const stage = stageRef.current;
      if (!stage) return;
      const bounds = stage.getBoundingClientRect();
      setTransform((cur) => {
        const nextScale = Math.max(minZoom, Math.min(maxZoom, cur.scale * factor));
        const ratio = nextScale / cur.scale;
        const anchorX = clientPoint
          ? clientPoint.x - (bounds.left + bounds.width / 2)
          : 0;
        const anchorY = clientPoint
          ? clientPoint.y - (bounds.top + bounds.height / 2)
          : 0;
        return clampDetailTransform(
          {
            scale: nextScale,
            x: anchorX - (anchorX - cur.x) * ratio,
            y: anchorY - (anchorY - cur.y) * ratio,
          },
          bounds,
          aspect,
        );
      });
    },
    [aspect, maxZoom, minZoom],
  );

  // Cursor-anchored wheel zoom (passive: false)
  useEffect(() => {
    const stage = stageRef.current;
    if (!stage) return;
    const onWheel = (event: WheelEvent) => {
      event.preventDefault();
      event.stopPropagation();
      zoomBy(Math.exp(-event.deltaY * 0.002), {
        x: event.clientX,
        y: event.clientY,
      });
    };
    stage.addEventListener("wheel", onWheel, { passive: false });
    return () => stage.removeEventListener("wheel", onWheel);
  }, [zoomBy]);

  const canInspect = Boolean(source === "canvas" && imageRecord && allImageRecords);

  return (
    <div className="image-browse-detail" data-embedded="true">
      <div className="image-browse-detail__body">
        <div
          ref={stageRef}
          className="image-browse-detail__stage"
          data-zoomed={transform.scale > 1.01 ? "true" : "false"}
          data-panning={panning ? "true" : "false"}
          onDoubleClick={() =>
            setTransform({
              ...DEFAULT_TRANSFORM,
              scale: isActualSize ? 1 : actual > 1.05 ? actual : 2,
            })
          }
          onPointerDown={(e) => {
            if (e.button !== 0 || transform.scale <= 1.01) return;
            if ((e.target as HTMLElement).closest("button")) return;
            e.currentTarget.setPointerCapture(e.pointerId);
            setPanning(true);
            dragRef.current = {
              pointerId: e.pointerId,
              startX: e.clientX,
              startY: e.clientY,
              originX: transform.x,
              originY: transform.y,
            };
          }}
          onPointerMove={(e) => {
            const g = dragRef.current;
            const stage = stageRef.current;
            if (!g || !stage || g.pointerId !== e.pointerId) return;
            const bounds = stage.getBoundingClientRect();
            setTransform((cur) =>
              clampDetailTransform(
                {
                  scale: cur.scale,
                  x: g.originX + (e.clientX - g.startX),
                  y: g.originY + (e.clientY - g.startY),
                },
                bounds,
                aspect,
              ),
            );
          }}
          onPointerUp={(e) => {
            if (dragRef.current?.pointerId === e.pointerId) {
              dragRef.current = null;
              setPanning(false);
            }
          }}
          onPointerCancel={() => {
            dragRef.current = null;
            setPanning(false);
          }}
        >
          <div
            className="image-browse-detail__image"
            data-zoomed={transform.scale > 1.01 ? "true" : "false"}
            data-panning={panning ? "true" : "false"}
          >
            <div className="image-browse-original">
              <div
                className="image-browse-original__viewport"
                data-panning={panning ? "true" : "false"}
                data-zoom={transform.scale}
                style={{
                  transform: `translate3d(${transform.x}px, ${transform.y}px, 0) scale(${transform.scale})`,
                }}
              >
                <div
                  className="image-browse-original__frame"
                  style={
                    {
                      "--image-aspect-ratio": String(Math.max(0.01, aspect)),
                    } as CSSProperties
                  }
                >
                  {!fullUrl && thumbUrl && (
                    <img
                      className="image-browse-original__preview"
                      src={thumbUrl}
                      alt=""
                      draggable={false}
                    />
                  )}
                  {fullUrl && (
                    <img
                      className="image-browse-original__image"
                      src={fullUrl}
                      alt={title}
                      draggable={false}
                    />
                  )}
                </div>
              </div>
            </div>
          </div>

        </div>
        {!toolbarHidden && (
          <div
            className={`image-browse-detail__pill file-tools v2-quicklook__chrome ${
              controlsIdle ? "is-idle" : ""
            }`}
            role="toolbar"
            aria-label={copy.workspace.fileActions}
            onPointerDown={(e) => e.stopPropagation()}
          >
            <div className="file-view-group">
              <button
                type="button"
                className="image-browse-detail__pill-btn"
                title={copy.browse.zoomOut}
                aria-label={copy.browse.zoomOut}
                data-label={copy.browse.zoomOut}
                disabled={transform.scale <= minZoom + 0.01}
                onClick={() => zoomBy(1 / DETAIL_ZOOM_STEP)}
              >
                {zoomOutIcon}
              </button>
              <button
                type="button"
                className="image-browse-detail__pill-btn"
                title={sizeLabel}
                aria-label={sizeLabel}
                data-label={sizeLabel}
                disabled={!naturalSize}
                onClick={() =>
                  setTransform({
                    ...DEFAULT_TRANSFORM,
                    scale: isActualSize ? 1 : actual > 1.05 ? actual : 2,
                  })
                }
              >
                {isActualSize ? fitImageIcon : actualSizeIcon}
              </button>
              <button
                type="button"
                className="image-browse-detail__pill-btn"
                title={copy.browse.zoomIn}
                aria-label={copy.browse.zoomIn}
                data-label={copy.browse.zoomIn}
                disabled={transform.scale >= maxZoom - 0.01}
                onClick={() => zoomBy(DETAIL_ZOOM_STEP)}
              >
                {zoomInIcon}
              </button>
            </div>

            <div className="file-view-group">
              {source === "canvas" && elementId && onLocate && (
                <button
                  type="button"
                  className="image-browse-detail__pill-btn"
                  title="在画布中定位"
                  aria-label="在画布中定位"
                  data-label="定位"
                  onClick={() => onLocate(elementId)}
                >
                  {locateImageIcon}
                </button>
              )}
              {source === "linked" && onPlaceLinked && (
                <button
                  type="button"
                  className="image-browse-detail__pill-btn"
                  title="添加到画布"
                  aria-label="添加到画布"
                  data-label="添加到画布"
                  onClick={() => onPlaceLinked(fileId)}
                >
                  {addToCanvasIcon}
                </button>
              )}
              {onQuickLook && (
                <button
                  type="button"
                  className="image-browse-detail__pill-btn"
                  title="全屏预览"
                  aria-label="全屏预览"
                  data-label="全屏预览"
                  onClick={onQuickLook}
                >
                  {quickLookIcon}
                </button>
              )}
              {canInspect && (
                <button
                  type="button"
                  className="image-browse-detail__pill-btn"
                  title={copy.browse.properties}
                  aria-label={copy.browse.properties}
                  data-label={copy.browse.properties}
                  aria-pressed={propertiesOpen}
                  onClick={() => setPropertiesOpen((v) => !v)}
                >
                  {rightDockIcon}
                </button>
              )}
            </div>
            {onHideToolbar && (
              <div className="file-view-group">
                <button type="button" className="image-browse-detail__pill-btn"
                  aria-label="隐藏底部工具栏" title="隐藏底部工具栏（从右上角窗口菜单恢复）"
                  onClick={onHideToolbar}>
                  {closeIcon}
                </button>
              </div>
            )}
          </div>
        )}

        {/* Toggleable authentic v1 in-pane properties drawer */}
        {canInspect && propertiesOpen && imageRecord && allImageRecords && (
          <aside className="image-browse-detail__properties">
            <Suspense fallback={null}>
              <LazyInspectorPanel
                visible={true}
                client={client}
                projectId={projectId}
                element={{
                  id: elementId || fileId,
                  type: "image",
                  x: 0,
                  y: 0,
                  width: imageRecord.width,
                  height: imageRecord.height,
                  fileId,
                }}
                imageRecord={imageRecord}
                allImageRecords={allImageRecords}
                selectedCount={1}
                projectPath={projectPath}
                isDesktop={isDesktop}
                hideShapeTools={true}
                shapeSlotRef={() => {}}
                onCopyText={onCopyText ?? (() => {})}
                onRevealPath={onRevealPath}
                onLocateFileId={onLocateFileId}
                onReuseGeneration={onReuseGeneration}
                onSplitOpen={() => {}}
                onQuickLook={onQuickLook ?? (() => {})}
                onClose={() => setPropertiesOpen(false)}
              />
            </Suspense>
          </aside>
        )}
      </div>
    </div>
  );
};

export interface SplitPaneViewerProps {
  client: KernelHttpClient;
  projectId: string;
  pane: PreviewTarget;
  toolbarHidden?: boolean;
  onHideToolbar?: () => void;
  imageRecords?: ImageRecordMap;
  projectPath?: string;
  isDesktop?: boolean;
  onClose: () => void;
  onQuickLook: (target: PreviewTarget) => void;
  onLocate?: (elementId: string) => void;
  onLocateFileId?: (fileId: string) => void;
  onPlaceLinked?: (fileId: string) => void;
  onCopyText?: (text: string, label: string) => void;
  onRevealPath?: (fullPath: string) => void;
  onReuseGeneration?: (record: ImageRecord) => void;
}

export const SplitPaneViewer: React.FC<SplitPaneViewerProps> = ({
  client,
  projectId,
  pane,
  toolbarHidden,
  onHideToolbar,
  imageRecords,
  projectPath,
  isDesktop,
  onQuickLook,
  onLocate,
  onLocateFileId,
  onPlaceLinked,
  onCopyText,
  onRevealPath,
  onReuseGeneration,
}) => {
  const [markdownHtml, setMarkdownHtml] = useState<string | null>(null);
  const [reloadNonce, setReloadNonce] = useState(0);

  const paneKey = pane.key;
  const paneSource = pane.source;
  const paneKind = pane.kind;
  const paneFileId = "fileId" in pane ? pane.fileId : "";
  const paneMarkdown =
    pane.source === "canvas" && pane.kind === "markdown" ? pane.markdown : "";

  useEffect(() => {
    let cancelled = false;
    setMarkdownHtml(null);
    if (paneKind === "markdown" || paneKind === "text") {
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
    };
  }, [client, paneFileId, paneKey, paneKind, paneMarkdown, paneSource, projectId]);

  if (pane.kind === "image") {
    return (
      <section className="v2-split-pane" aria-label={pane.title}>
        <ImageDetailStage
          toolbarHidden={toolbarHidden}
          onHideToolbar={onHideToolbar}
          client={client}
          projectId={projectId}
          source={pane.source}
          fileId={pane.fileId}
          title={pane.title}
          elementId={pane.source === "canvas" ? pane.elementId : undefined}
          imageRecord={
            pane.source === "canvas" ? imageRecords?.[pane.fileId] ?? null : null
          }
          allImageRecords={imageRecords}
          projectPath={projectPath}
          isDesktop={isDesktop}
          onQuickLook={() => onQuickLook(pane)}
          onLocate={onLocate}
          onLocateFileId={onLocateFileId}
          onPlaceLinked={onPlaceLinked}
          onCopyText={onCopyText}
          onRevealPath={onRevealPath}
          onReuseGeneration={onReuseGeneration}
        />
      </section>
    );
  }

  const htmlSrc =
    pane.kind === "html"
      ? pane.source === "canvas"
        ? client.presentationUrl(projectId, pane.assetRef)
        : client.linkedFileRawUrl(projectId, pane.fileId)
      : null;

  return (
    <section className="v2-split-pane" aria-label={pane.title}>
      <div className="v2-split-pane__body">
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
            dangerouslySetInnerHTML={{
              __html: markdownHtml ?? "<p>读取中…</p>",
            }}
          />
        )}

        {pane.kind === "other" && (
          <div className="v2-center-state">
            <p>{pane.relative}</p>
          </div>
        )}

        <div
          className="image-browse-detail__pill file-tools"
          role="toolbar"
          aria-label={copy.workspace.fileActions}
        >
          {pane.kind === "html" && (
            <div className="file-view-group">
              <button
                type="button"
                className="image-browse-detail__pill-btn"
                title="重新加载 HTML"
                aria-label="重新加载 HTML"
                data-label="重新加载"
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
                className="image-browse-detail__pill-btn"
                title="在画布中定位"
                aria-label="在画布中定位"
                data-label="定位"
                onClick={() => onLocate(pane.elementId)}
              >
                {locateImageIcon}
              </button>
            )}
            {pane.source === "linked" && onPlaceLinked && (
              <button
                type="button"
                className="image-browse-detail__pill-btn"
                title="添加到画布"
                aria-label="添加到画布"
                data-label="添加到画布"
                onClick={() => onPlaceLinked(pane.fileId)}
              >
                {addToCanvasIcon}
              </button>
            )}
            <button
              type="button"
              className="image-browse-detail__pill-btn"
              title="全屏预览"
              aria-label="全屏预览"
              data-label="全屏预览"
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
