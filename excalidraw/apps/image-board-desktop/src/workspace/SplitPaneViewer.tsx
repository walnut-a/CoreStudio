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
  addToCanvasIcon,
  closeIcon,
  fitImageIcon,
  locateImageIcon,
  quickLookIcon,
  refreshIcon,
  sourceLinkIcon,
  zoomInIcon,
  zoomOutIcon,
} from "../ui/CoreStudioIcons";
import { usePreviewControlsIdle } from "./usePreviewControlsIdle";
import { fittedSize, type Comparison } from "./comparison";
import { copy } from "../ui/copy";
import { isBehindModal } from "../ui/useModalFocus";
import { PresentationFrame } from "./PresentationFrame";
import { MarkdownBody, useDocumentView } from "./MarkdownBody";
import "./FileToolbar.css";
import "./ImageBrowseView.css";

const LazyImageInfoCard = lazy(async () => {
  const mod = await import("./InspectorPanel");
  return { default: mod.ImageInfoCard };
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
      kind: "markdown" | "text";
      elementId: string;
      markdown: string;
      documentBundle?: string;
      assetRef?: string;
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
 * - Optional image info card anchored above the toolbar
 */
export const ImageDetailStage: React.FC<{
  gallery?: import("./useGalleryImage").GalleryFrame;
  galleryNavigation?: React.ReactNode;
  galleryAspect?: number;
  comparison?: Comparison;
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
  gallery,
  galleryNavigation,
  galleryAspect,
  comparison,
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
  const originalHost = useRef<HTMLSpanElement>(null);
  const [thumbUrl, setThumbUrl] = useState<string | null>(null);
  const [decoded, setDecoded] = useState<HTMLImageElement | null>(null);
  const original = gallery ? gallery.original : decoded;
  const [naturalSize, setNaturalSize] = useState<{ w: number; h: number } | null>(
    imageRecord?.width && imageRecord?.height
      ? { w: imageRecord.width, h: imageRecord.height }
      : null,
  );
  const [transform, applyTransform] = useState<DetailTransform>(DEFAULT_TRANSFORM);
  const currentView = useRef(transform);
  const [linked, setLinked] = useState(false);
  const [actual, setActual] = useState(1);
  const [panning, setPanning] = useState(false);
  const splitIdle = usePreviewControlsIdle(stageRef, !!onHideToolbar && !toolbarHidden);
  const [propertiesOpen, setPropertiesOpen] = useState(false);
  useEffect(() => {
    if (toolbarHidden) setPropertiesOpen(false);
  }, [toolbarHidden]);
  const infoButton = useRef<HTMLButtonElement>(null);
  const infoPanel = useRef<HTMLElement>(null);
  useEffect(() => {
    const trigger = infoButton.current;
    if (!propertiesOpen || !trigger) return;
    const doc = trigger.ownerDocument;
    const escape = (event: KeyboardEvent) => {
      if (event.key !== "Escape" || event.isComposing || event.defaultPrevented || isBehindModal(trigger)) return;
      event.preventDefault();
      event.stopPropagation();
      setPropertiesOpen(false);
      infoButton.current?.focus({ preventScroll: true });
    };
    const dismiss = (event: PointerEvent) => {
      const target = event.target as Element;
      if (infoPanel.current?.contains(target) || infoButton.current?.contains(target)) return;
      if (target.closest(".v2-ql-nav, .v2-lightbox-nav")) return;
      setPropertiesOpen(false);
    };
    doc.addEventListener("keydown", escape, true);
    doc.addEventListener("pointerdown", dismiss, true);
    return () => {
      doc.removeEventListener("keydown", escape, true);
      doc.removeEventListener("pointerdown", dismiss, true);
    };
  }, [propertiesOpen]);
  const imagePress = useRef<{ x: number; y: number } | null>(null);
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
      : galleryAspect || 4 / 3;

  // Reset the previous transform before painting the incoming cached thumbnail.
  useLayoutEffect(() => {
    setThumbUrl(null);
    setDecoded(null);
    currentView.current = DEFAULT_TRANSFORM;
    applyTransform(DEFAULT_TRANSFORM);
    setPanning(false);
    dragRef.current = null;

    if (gallery) {
      if (!gallery.original) {
        setNaturalSize(imageRecord ? { w: imageRecord.width, h: imageRecord.height } : null);
      }
      return;
    }
    let cancelled = false;
    const controller = new AbortController();
    const urlsToRevoke: string[] = [];
    const owner = stageRef.current!.ownerDocument;
    const loadFull = async () => {
      try {
        const blob = source === "canvas"
          ? (await client.fetchAssetBlob(projectId, fileId, "original", controller.signal)).blob
          : await client.fetchLinkedImage(projectId, fileId, false, controller.signal);
        if (cancelled) return;
        const objUrl = URL.createObjectURL(blob);
        urlsToRevoke.push(objUrl);
        const probe = owner.createElement("img");
        probe.className = "image-browse-original__image";
        probe.draggable = false;
        probe.src = objUrl;
        try {
          await probe.decode();
        } catch {
          if (!probe.naturalWidth) return;
        }
        if (cancelled) return;
        setDecoded(probe);
      } catch {
        // Ignore load errors in split previews.
      }
    };

    if (source === "canvas") {
      void client
        .fetchAssetBlob(projectId, fileId, "thumb", controller.signal)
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
      controller.abort();
      for (const u of urlsToRevoke) URL.revokeObjectURL(u);
    };
  }, [client, fileId, projectId, source, gallery?.key]);

  useLayoutEffect(() => {
    if (!original || !originalHost.current) return;
    original.alt = title;
    originalHost.current.replaceChildren(original);
    if (original.naturalWidth && original.naturalHeight) {
      setNaturalSize({ w: original.naturalWidth, h: original.naturalHeight });
    }
    return () => original.remove();
  }, [original, title]);

  const publish = useCallback((view: DetailTransform) => {
    const box = stageRef.current?.getBoundingClientRect();
    if (!box?.width || !box.height) return;
    const { w, h } = fittedSize(box.width, box.height, aspect);
    comparison?.publish({ scale: view.scale, x: view.x / w, y: view.y / h });
  }, [comparison, aspect]);
  const setTransform = useCallback((change: React.SetStateAction<DetailTransform>) => {
    const next = typeof change === "function" ? change(currentView.current) : change;
    currentView.current = next;
    applyTransform(next);
    if (comparison?.snapshot()) publish(next);
  }, [comparison, publish]);

  // Incoming transforms never publish back to the other pane.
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
      const remote = comparison?.snapshot();
      const { w, h } = fittedSize(bounds.width, bounds.height, aspect);
      const next = clampDetailTransform(remote ? { scale: remote.scale, x: remote.x * w, y: remote.y * h } : currentView.current, bounds, aspect);
      currentView.current = next;
      applyTransform(next);
    };
    const sync = () => { setLinked(Boolean(comparison?.snapshot())); update(); };
    sync();
    const unsubscribe = comparison?.subscribe(sync);
    const obs = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(update);
    obs?.observe(stage);
    return () => { unsubscribe?.(); obs?.disconnect(); };
  }, [aspect, naturalSize?.h, naturalSize?.w, comparison]);
  useLayoutEffect(() => () => comparison?.publish(null), [comparison, fileId]);

  const step = gallery ? 1.25 : DETAIL_ZOOM_STEP;
  const minZoom = Math.min(gallery ? 1 : MIN_DETAIL_ZOOM, actual);
  const maxZoom = Math.max(gallery ? 8 : MAX_DETAIL_ZOOM, actual);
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
    [aspect, maxZoom, minZoom, setTransform],
  );

  // The dialog keeps focus while switching images, including from its header.
  const inGallery = !!gallery;
  useEffect(() => {
    const dialog = stageRef.current?.closest("dialog");
    if (!inGallery || !dialog) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.defaultPrevented || event.isComposing || event.metaKey || event.ctrlKey || event.altKey ||
          (event.target as Element).closest("input,textarea,select,[contenteditable=true]")) return;
      if (event.key === "+" || event.key === "=") zoomBy(step);
      else if (event.key === "-") zoomBy(1 / step);
      else if (event.key === "0") setTransform(DEFAULT_TRANSFORM);
      else return;
      event.preventDefault();
      event.stopPropagation();
    };
    dialog.addEventListener("keydown", onKey);
    return () => dialog.removeEventListener("keydown", onKey);
  }, [inGallery, setTransform, step, zoomBy]);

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
          onClick={gallery ? (e) => {
            const start = imagePress.current;
            imagePress.current = null;
            if (!start || e.detail > 1 || Math.hypot(e.clientX - start.x, e.clientY - start.y) > 4) return;
            if (transform.scale !== 1) setTransform(DEFAULT_TRANSFORM);
            else zoomBy(2, start);
          } : undefined}
          onDoubleClick={() =>
            setTransform({
              ...DEFAULT_TRANSFORM,
              scale: gallery ? actual : isActualSize ? 1 : actual > 1.05 ? actual : 2,
            })
          }
          onPointerDown={(e) => {
            if (gallery) {
              imagePress.current = e.button === 0 && (e.target as Element).closest(".image-browse-original__frame")
                ? { x: e.clientX, y: e.clientY } : null;
            }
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
            const start = imagePress.current;
            if (start && Math.hypot(e.clientX - start.x, e.clientY - start.y) > 4) imagePress.current = null;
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
                  {original && <span ref={originalHost} style={{ display: "contents" }} />}
                  {!original && (thumbUrl || gallery?.thumbnail) && (
                    <img
                      key={gallery?.key}
                      className="image-browse-original__preview"
                      src={thumbUrl || gallery?.thumbnail}
                      alt=""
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
              (controlsIdle || splitIdle) && !propertiesOpen ? "is-idle" : ""
            }`}
            role="toolbar"
            aria-label={copy.workspace.fileActions}
            onPointerDown={(e) => e.stopPropagation()}
          >
            {galleryNavigation}
            {!gallery && (
              <div className="file-view-group">
                <button
                  type="button"
                  className="image-browse-detail__pill-btn"
                  title={copy.browse.zoomOut}
                  aria-label={copy.browse.zoomOut}
                  data-label={copy.browse.zoomOut}
                  disabled={transform.scale <= minZoom + 0.01}
                  onClick={() => zoomBy(1 / step)}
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
                  onClick={() => zoomBy(step)}
                >
                  {zoomInIcon}
                </button>
                {comparison && <button type="button" className="image-browse-detail__pill-btn" aria-pressed={linked}
                  title={copy.assetLibrary.sync} aria-label={copy.assetLibrary.sync} data-label={copy.assetLibrary.sync}
                  onClick={() => linked ? comparison.publish(null) : publish(transform)}>{sourceLinkIcon}</button>}
              </div>
            )}
            <div className="file-view-group">
              {gallery && (
                <button type="button" className="image-browse-detail__pill-btn"
                  title={transform.scale === 1 ? copy.browse.zoomIn : copy.browse.fit}
                  aria-label={transform.scale === 1 ? copy.browse.zoomIn : copy.browse.fit}
                  data-label={transform.scale === 1 ? copy.browse.zoomIn : copy.browse.fit}
                  onClick={() => transform.scale === 1 ? zoomBy(2) : setTransform(DEFAULT_TRANSFORM)}>
                  {transform.scale === 1 ? zoomInIcon : fitImageIcon}
                </button>
              )}
              {source === "canvas" && elementId && (gallery || onLocate) && (
                <button
                  type="button"
                  className="image-browse-detail__pill-btn"
                  title={copy.browse.locateOnCanvas}
                  aria-label={copy.browse.locateOnCanvas}
                  data-label={copy.assetLibrary.locate}
                  disabled={!onLocate}
                  onClick={() => onLocate?.(elementId)}
                >
                  {locateImageIcon}
                </button>
              )}
              {source === "linked" && onPlaceLinked && (
                <button
                  type="button"
                  className="image-browse-detail__pill-btn"
                  title={copy.linked.place}
                  aria-label={copy.linked.place}
                  data-label={copy.linked.place}
                  onClick={() => onPlaceLinked(fileId)}
                >
                  {addToCanvasIcon}
                </button>
              )}
              {onQuickLook && (
                <button
                  type="button"
                  className="image-browse-detail__pill-btn"
                  title={copy.assetLibrary.preview}
                  aria-label={copy.assetLibrary.preview}
                  data-label={copy.assetLibrary.preview}
                  onClick={onQuickLook}
                >
                  {quickLookIcon}
                </button>
              )}
              {(gallery || canInspect) && (
                <button
                  type="button"
                  className="image-browse-detail__pill-btn"
                  ref={infoButton}
                  disabled={!canInspect}
                  title={copy.inspector.title}
                  aria-label={copy.inspector.title}
                  data-label={copy.inspector.title}
                  aria-expanded={propertiesOpen}
                  aria-pressed={propertiesOpen}
                  onClick={() => setPropertiesOpen((v) => !v)}
                >
                  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" aria-hidden="true">
                    <circle cx="12" cy="12" r="9"/><path d="M12 11v5m0-9v.2"/>
                  </svg>
                </button>
              )}
            </div>
            {onHideToolbar && (
              <div className="file-view-group">
                <button type="button" className="image-browse-detail__pill-btn"
                  aria-label={copy.workspace.hideToolbar} title={copy.assetLibrary.hideHint}
                  onClick={onHideToolbar}>
                  {closeIcon}
                </button>
              </div>
            )}
          </div>
        )}

        {!toolbarHidden && canInspect && propertiesOpen && imageRecord && allImageRecords && (
          <aside ref={infoPanel} className="selection-popover viewer-image-info" aria-label={copy.inspector.title}>
            <Suspense fallback={null}>
              <LazyImageInfoCard
                client={client}
                projectId={projectId}
                imageRecord={imageRecord}
                allImageRecords={allImageRecords}
                projectPath={projectPath}
                isDesktop={isDesktop}
                onCopyText={onCopyText ?? (() => {})}
                onRevealPath={onRevealPath}
                onLocateFileId={onLocateFileId}
                onReuseGeneration={onReuseGeneration}
              />
            </Suspense>
          </aside>
        )}
      </div>
    </div>
  );
};

export interface SplitPaneViewerProps {
  comparison?: Comparison;
  client: KernelHttpClient;
  projectId: string;
  pane: PreviewTarget;
  toolbarHidden?: boolean;
  onHideToolbar?: () => void;
  imageRecords?: ImageRecordMap;
  projectPath?: string;
  isDesktop?: boolean;
  onClose: () => void;
  onExitFullscreen?: () => void;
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
  comparison,
  onHideToolbar,
  imageRecords,
  projectPath,
  isDesktop,
  onExitFullscreen,
  onQuickLook,
  onLocate,
  onLocateFileId,
  onPlaceLinked,
  onCopyText,
  onRevealPath,
  onReuseGeneration,
}) => {
  const [reloadNonce, setReloadNonce] = useState(0);
  const documentView = useDocumentView(projectId, pane);
  const tools = useRef<HTMLDivElement>(null);
  const idle = usePreviewControlsIdle(tools, pane.kind === "html", pane.key);

  if (pane.kind === "image") {
    return (
      <section className="v2-split-pane" aria-label={pane.title}>
        <ImageDetailStage
          client={client}
          projectId={projectId}
          source={pane.source}
          toolbarHidden={toolbarHidden}
          comparison={comparison}
          onHideToolbar={onHideToolbar}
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

  return (
    <section className="v2-split-pane" aria-label={pane.title}>
      <div className="v2-split-pane__body">
        {pane.kind === "html" && idle && <div className="preview-wake" aria-hidden="true" />}
        {pane.kind === "html" && (
          <PresentationFrame
            key={`${documentView.key}:${reloadNonce}`}
            client={client}
            projectId={projectId}
            title={pane.title}
            asset={pane.source === "canvas" ? pane.assetRef : "linked_" + pane.fileId}
            onExit={onExitFullscreen}
            className="v2-split-iframe"
          />
        )}

        {(pane.kind === "markdown" || pane.kind === "text") && (
          <MarkdownBody
            key={documentView.key}
            plainText={documentView.plainText}
            className="v2-split-markdown"
            client={client}
            projectId={projectId}
            asset={pane.source === "linked" ? pane.fileId : pane.assetRef}
            inline={pane.source === "canvas" ? pane.markdown : undefined}
            documentBundle={pane.source === "canvas" ? pane.documentBundle : undefined}
          />
        )}

        {pane.kind === "other" && (
          <div className="v2-center-state">
            <p>{pane.relative}</p>
          </div>
        )}

        <div
          ref={tools}
          className={`image-browse-detail__pill file-tools v2-quicklook__chrome ${idle ? "is-idle" : ""}`}
          role="toolbar"
          aria-label={copy.workspace.fileActions}
        >
          {documentView.toggle}
          {pane.kind === "html" && (
            <div className="file-view-group">
              <button
                type="button"
                className="image-browse-detail__pill-btn"
                title={copy.assetLibrary.reloadHtml}
                aria-label={copy.assetLibrary.reloadHtml}
                data-label={copy.assetLibrary.reload}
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
                title={copy.browse.locateOnCanvas}
                aria-label={copy.browse.locateOnCanvas}
                data-label={copy.assetLibrary.locate}
                onClick={() => onLocate(pane.elementId)}
              >
                {locateImageIcon}
              </button>
            )}
            {pane.source === "linked" && onPlaceLinked && (
              <button
                type="button"
                className="image-browse-detail__pill-btn"
                title={copy.linked.place}
                aria-label={copy.linked.place}
                data-label={copy.linked.place}
                onClick={() => onPlaceLinked(pane.fileId)}
              >
                {addToCanvasIcon}
              </button>
            )}
            <button
              type="button"
              className="image-browse-detail__pill-btn"
              title={onExitFullscreen ? copy.htmlPresentation.exitFullScreen : copy.assetLibrary.preview}
              aria-label={onExitFullscreen ? copy.htmlPresentation.exitFullScreen : copy.assetLibrary.preview}
              data-label={onExitFullscreen ? copy.htmlPresentation.exitFullScreen : copy.assetLibrary.preview}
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
