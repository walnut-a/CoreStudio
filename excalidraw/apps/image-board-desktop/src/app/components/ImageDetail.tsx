import {
  type CSSProperties,
  type ReactNode,
  useCallback,
  useEffect,
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { createPortal } from "react-dom";
import type { ImageRecordMap } from "../../shared/projectTypes";
import type { ProjectAssetPayload } from "../../shared/desktopBridgeTypes";
import { getImageAncestors, getImageDescendants } from "../imageRelationships";
import type { ImageBrowseItem } from "../imageBrowseModel";
import { ImagePalette } from "./ImagePalette";
import { ImageInspector } from "./ImageInspector";
import { copy } from "../copy";
import {
  closeIcon,
  browsePreviousIcon,
  browseNextIcon,
  locateImageIcon,
  openAlongsideIcon,
  rightDockIcon,
  zoomInIcon,
  zoomOutIcon,
  actualSizeIcon,
  fitImageIcon,
} from "./CoreStudioIcons";
import { DesktopButton } from "./DesktopButton";
import {
  CanvasPlacementButton,
  type CanvasPlacement,
} from "./CanvasPlacementButton";
import { usePreviewControlsIdle } from "./usePreviewControlsIdle";
import { useWorkspace } from "./Workspace";
import "./ImageInspector.css";
import "./ImageBrowseView.css";

export type ReadImage = (
  id: string,
) => Promise<ProjectAssetPayload | string | undefined>;
export type DetailOriginRect = Pick<
  DOMRect,
  "left" | "top" | "width" | "height"
>;

const OriginalImage = ({
  item,
  readOriginal,
  thumbnail,
  onReady,
  transform,
  panning,
}: {
  onReady: (fileId: string, image: HTMLImageElement) => void;
  item: ImageBrowseItem;
  readOriginal: ReadImage;
  thumbnail?: string;
  transform: DetailViewTransform;
  panning: boolean;
}) => {
  type LoadedImage = {
    fileId: string;
    revision?: string;
    src: string;
    title: string;
  };
  type PendingImage = LoadedImage & {
    loaded: (image: HTMLImageElement) => Promise<void>;
    failed: () => void;
  };
  const [displayed, setDisplayed] = useState<LoadedImage>();
  const [pending, setPending] = useState<PendingImage>();
  const [failed, setFailed] = useState(false);
  const [previewFailed, setPreviewFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    let current = true;
    setPending(undefined);
    setFailed(false);
    setPreviewFailed(false);
    if (
      item.unavailable ||
      (displayed?.fileId === item.fileId &&
        displayed.revision === item.revision)
    )
      return;
    const fail = () => {
      if (current) {
        setPending(undefined);
        setFailed(true);
      }
    };
    void readOriginal(item.fileId)
      .then((asset) => {
        if (!current) return;
        if (!asset) {
          fail();
          return;
        }
        const next = {
          fileId: item.fileId,
          title: item.title,
          revision: item.revision,
          src:
            typeof asset === "string"
              ? asset
              : "data:" + asset.mimeType + ";base64," + asset.dataBase64,
        };
        setPending({
          ...next,
          failed: fail,
          loaded: async (image) => {
            try {
              await image.decode?.();
              if (current) {
                // Keep the decoded DOM image mounted while replacing the old frame.
                onReady(item.fileId, image);
                setDisplayed(next);
                setPending(undefined);
              }
            } catch {
              fail();
            }
          },
        });
      })
      .catch(fail);
    return () => {
      current = false;
    };
  }, [item.fileId, item.revision, item.unavailable, readOriginal, attempt]);
  const problem = item.unavailable || (failed && copy.browse.loadFailed);
  const cached =
    displayed?.fileId === item.fileId || (thumbnail && !previewFailed);
  const frames = [
    displayed?.fileId === item.fileId ? displayed : undefined,
    pending?.fileId === item.fileId ? pending : undefined,
  ].filter((frame): frame is LoadedImage | PendingImage => Boolean(frame));
  return (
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
              "--image-aspect-ratio": String(Math.max(0.01, item.aspectRatio)),
            } as CSSProperties
          }
        >
          {displayed?.fileId !== item.fileId && thumbnail && !previewFailed && (
            <img
              className="image-browse-original__preview"
              src={thumbnail}
              alt=""
              draggable={false}
              onError={() => setPreviewFailed(true)}
            />
          )}
          {frames.map((frame) => {
            const isPending = "loaded" in frame;
            return (
              <img
                key={frame.fileId + ":" + (frame.revision ?? "")}
                className={`image-browse-original__full${
                  isPending
                    ? " image-browse-original__full--pending"
                    : " image-browse-original__full--ready"
                }`}
                src={frame.src}
                alt={frame.title}
                draggable={false}
                onLoad={
                  isPending
                    ? (event) => {
                        void frame.loaded(event.currentTarget);
                      }
                    : undefined
                }
                onError={isPending ? frame.failed : undefined}
              />
            );
          })}
        </div>
      </div>
      {problem && (
        <div className="image-browse-original__status" role="status">
          <span>
            {problem}
            {cached ? " · " + copy.linked.cached : ""}
          </span>
          {!item.unavailable && (
            <DesktopButton
              size="small"
              onClick={() => setAttempt((value) => value + 1)}
            >
              {copy.browse.retry}
            </DesktopButton>
          )}
        </div>
      )}
    </div>
  );
};

const MIN_DETAIL_ZOOM = 1;
const MAX_DETAIL_ZOOM = 8;
const DETAIL_ZOOM_STEP = 1.25;

interface DetailViewTransform {
  scale: number;
  x: number;
  y: number;
}

const DEFAULT_DETAIL_TRANSFORM: DetailViewTransform = {
  scale: MIN_DETAIL_ZOOM,
  x: 0,
  y: 0,
};

const clampDetailTransform = (
  transform: DetailViewTransform,
  bounds: Pick<DOMRect, "width" | "height">,
  aspectRatio: number,
): DetailViewTransform => {
  if (transform.scale <= MIN_DETAIL_ZOOM || !bounds.width || !bounds.height) {
    return { scale: transform.scale, x: 0, y: 0 };
  }
  const safeAspectRatio = Math.max(0.01, aspectRatio);
  const stageAspectRatio = bounds.width / bounds.height;
  const baseWidth =
    safeAspectRatio >= stageAspectRatio
      ? bounds.width
      : bounds.height * safeAspectRatio;
  const baseHeight =
    safeAspectRatio >= stageAspectRatio
      ? bounds.width / safeAspectRatio
      : bounds.height;
  const maxX = Math.max(0, (baseWidth * transform.scale - bounds.width) / 2);
  const maxY = Math.max(0, (baseHeight * transform.scale - bounds.height) / 2);
  return {
    scale: transform.scale,
    x: Math.max(-maxX, Math.min(maxX, transform.x)),
    y: Math.max(-maxY, Math.min(maxY, transform.y)),
  };
};

export const ImageDetail = ({
  projectPath,
  item,
  index,
  count,
  readOriginal,
  onClose,
  onNavigate,
  onOpenAlongside,
  onLocateImage,
  placement,
  thumbnail,
  imageRecords,
  onCopyText,
  onCopyColor,
  originRect,
  statusToast,
  onReady,
  initialZoom = 1,
  toolbarSlot,
}: {
  projectPath: string;
  imageRecords: ImageRecordMap;
  onCopyText: (text: string) => void;
  onCopyColor: (color: string) => void;
  item: ImageBrowseItem;
  index: number;
  count: number;
  readOriginal: ReadImage;
  onClose: () => void;
  onNavigate: (delta: -1 | 1) => void;
  onOpenAlongside?: (zoom: number) => void;
  onLocateImage?: (id: string) => void;
  placement?: CanvasPlacement;
  thumbnail?: string;
  originRect?: DetailOriginRect;
  onReady?: () => void;
  initialZoom?: number;
  toolbarSlot?: HTMLElement | null;
  statusToast?: ReactNode;
}) => {
  const embedded = !originRect;
  const dialogRef = useRef<HTMLDivElement>(null);
  const readyRef = useRef(onReady);
  readyRef.current = onReady;
  const imageStageRef = useRef<HTMLDivElement>(null);
  const [motion, setMotion] = useState<
    "preparing" | "opening" | "idle" | "closing"
  >(embedded ? "idle" : "preparing");
  const [viewTransform, setViewTransform] = useState<DetailViewTransform>({
    ...DEFAULT_DETAIL_TRANSFORM,
    scale: initialZoom,
  });
  const [panning, setPanning] = useState(false);
  const panGestureRef = useRef<{
    pointerId: number;
    startX: number;
    startY: number;
    originX: number;
    originY: number;
  } | null>(null);
  const [propertiesOpen, setPropertiesOpen] = useState(false);
  const propertiesId = useId();
  const [loadedImage, setLoadedImage] = useState<{
    fileId: string;
    image: HTMLImageElement;
  } | null>(null);
  const onImageReady = useCallback(
    (fileId: string, image: HTMLImageElement) => {
      setLoadedImage({ fileId, image });
      readyRef.current?.();
    },
    [],
  );

  const image = loadedImage?.fileId === item.fileId ? loadedImage.image : null;
  const aspect =
    image?.naturalWidth && image.naturalHeight
      ? image.naturalWidth / image.naturalHeight
      : item.aspectRatio;
  const [actual, setActual] = useState(1);
  useLayoutEffect(() => {
    const stage = imageStageRef.current;
    if (!stage || !image?.naturalWidth || !image.naturalHeight) {
      setActual(1);
      return;
    }
    const resize = () => {
      const bounds = stage.getBoundingClientRect();
      if (!bounds.width || !bounds.height) return;
      setActual(
        Math.max(
          image.naturalWidth / bounds.width,
          image.naturalHeight / bounds.height,
        ),
      );
      setViewTransform((previous) =>
        clampDetailTransform(previous, bounds, aspect),
      );
    };
    resize();
    const Observer = stage.ownerDocument.defaultView?.ResizeObserver;
    if (!Observer) return;
    const observer = new Observer(resize);
    observer.observe(stage);
    return () => observer.disconnect();
  }, [image, aspect]);
  const minZoom = Math.min(MIN_DETAIL_ZOOM, actual);
  const maxZoom = Math.max(MAX_DETAIL_ZOOM, actual);
  const actualSize =
    actual !== 1 && Math.abs(viewTransform.scale - actual) < 0.001;
  const sizeLabel = actualSize ? copy.browse.fit : copy.browse.actualSize;
  const colorProperties = (
    <ImagePalette
      fileId={item.fileId}
      projectPath={projectPath}
      image={image}
      onCopyColor={onCopyColor}
    />
  );
  const record = imageRecords[item.fileId] ?? null;
  const relationships = useMemo(
    () =>
      propertiesOpen
        ? {
            ancestors: getImageAncestors(imageRecords, record),
            descendants: getImageDescendants(imageRecords, record),
          }
        : null,
    [imageRecords, record, propertiesOpen],
  );
  useLayoutEffect(() => {
    if (embedded) return;
    const dialog = dialogRef.current!;
    const win = dialog.ownerDocument.defaultView!;
    dialog.focus({ preventScroll: true });
    const animationFrame = win.requestAnimationFrame(() => {
      setMotion((current) => (current === "preparing" ? "opening" : current));
    });
    return () => {
      win.cancelAnimationFrame(animationFrame);
    };
  }, []);
  useLayoutEffect(() => {
    if (!originRect) return;
    const dialog = dialogRef.current!;
    const bounds = imageStageRef.current!.getBoundingClientRect();
    if (bounds.width > 0 && bounds.height > 0) {
      const targetAspectRatio = Math.max(0.01, aspect);
      const stageAspectRatio = bounds.width / bounds.height;
      const targetWidth =
        targetAspectRatio >= stageAspectRatio
          ? bounds.width
          : bounds.height * targetAspectRatio;
      const targetHeight =
        targetAspectRatio >= stageAspectRatio
          ? bounds.width / targetAspectRatio
          : bounds.height;
      const originScale = Math.max(
        0.04,
        Math.min(
          1,
          originRect.width / targetWidth,
          originRect.height / targetHeight,
        ),
      );
      const originCenterX = originRect.left + originRect.width / 2;
      const originCenterY = originRect.top + originRect.height / 2;
      dialog.style.setProperty(
        "--image-browse-origin-x",
        `${originCenterX - (bounds.left + bounds.width / 2)}px`,
      );
      dialog.style.setProperty(
        "--image-browse-origin-y",
        `${originCenterY - (bounds.top + bounds.height / 2)}px`,
      );
      dialog.style.setProperty(
        "--image-browse-origin-scale-x",
        String(originScale),
      );
      dialog.style.setProperty(
        "--image-browse-origin-scale-y",
        String(originScale),
      );
    }
  }, [aspect, originRect]);
  useEffect(() => {
    if (motion !== "closing") return;
    const win = dialogRef.current!.ownerDocument.defaultView!;
    const fallback = win.setTimeout(onClose, 280);
    return () => win.clearTimeout(fallback);
  }, [motion, onClose]);
  useEffect(() => {
    setViewTransform({ ...DEFAULT_DETAIL_TRANSFORM, scale: initialZoom });
    setPanning(false);
    panGestureRef.current = null;
  }, [item.fileId, initialZoom]);
  const zoomBy = useCallback(
    (factor: number, clientPoint?: { x: number; y: number }) => {
      const stage = imageStageRef.current;
      if (!stage) return;
      const bounds = stage.getBoundingClientRect();
      setViewTransform((current) => {
        const scale = Math.max(
          minZoom,
          Math.min(maxZoom, current.scale * factor),
        );
        const ratio = scale / current.scale;
        const anchorX = clientPoint
          ? clientPoint.x - (bounds.left + bounds.width / 2)
          : 0;
        const anchorY = clientPoint
          ? clientPoint.y - (bounds.top + bounds.height / 2)
          : 0;
        return clampDetailTransform(
          {
            scale,
            x: anchorX - (anchorX - current.x) * ratio,
            y: anchorY - (anchorY - current.y) * ratio,
          },
          bounds,
          aspect,
        );
      });
    },
    [aspect, minZoom, maxZoom],
  );
  useEffect(() => {
    const stage = imageStageRef.current!;
    const wheel = (event: WheelEvent) => {
      event.preventDefault();
      event.stopPropagation();
      zoomBy(Math.exp(-event.deltaY * 0.002), {
        x: event.clientX,
        y: event.clientY,
      });
    };
    stage.addEventListener("wheel", wheel, { passive: false });
    return () => stage.removeEventListener("wheel", wheel);
  }, [zoomBy]);
  const requestClose = useCallback(() => {
    setMotion((current) => (current === "closing" ? current : "closing"));
  }, []);
  // In a workspace the local dialog handler owns Escape. A key pressed in
  // the canvas or another pane must not dismiss this grid's image detail.
  const inWorkspace = Boolean(useWorkspace());
  useEffect(() => {
    const win = dialogRef.current?.ownerDocument.defaultView;
    if (embedded || inWorkspace || !win) return;
    const onWindowKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        requestClose();
      }
    };
    win.addEventListener("keydown", onWindowKeyDown);
    return () => win.removeEventListener("keydown", onWindowKeyDown);
  }, [requestClose, inWorkspace, embedded]);
  const localToolbar = useRef<HTMLDivElement>(null);
  const idle = usePreviewControlsIdle(localToolbar, !toolbarSlot);
  const buttonClass = toolbarSlot ? undefined : "image-browse-detail__pill-btn";
  const buttons = (
    <>
      {onOpenAlongside && !item.unavailable && (
        <button
          type="button"
          className={buttonClass}
          aria-label={copy.workspace.add}
          title={copy.workspace.add}
          data-label={copy.workspace.add}
          onClick={() => onOpenAlongside(viewTransform.scale)}
        >
          {openAlongsideIcon}
        </button>
      )}
      {placement ? (
        <CanvasPlacementButton
          key={item.fileId}
          {...placement}
          className={buttonClass}
        />
      ) : (
        onLocateImage && (
          <button
            type="button"
            className={buttonClass}
            aria-label={copy.browse.locateOnCanvas}
            title={copy.browse.locateOnCanvas}
            data-label={copy.browse.locateOnCanvas}
            onClick={() => onLocateImage(item.fileId)}
          >
            {locateImageIcon}
          </button>
        )
      )}
      {!embedded && <span className="image-browse-detail__pill-sep" />}
      <button
        type="button"
        className={buttonClass}
        aria-label={copy.browse.zoomOut}
        title={copy.browse.zoomOut}
        data-label={copy.browse.zoomOut}
        disabled={viewTransform.scale <= minZoom}
        onClick={() => zoomBy(1 / DETAIL_ZOOM_STEP)}
      >
        {zoomOutIcon}
      </button>
      <button
        type="button"
        className={buttonClass}
        aria-label={sizeLabel}
        title={sizeLabel}
        data-label={sizeLabel}
        disabled={!image?.naturalWidth}
        onClick={() =>
          setViewTransform({
            ...DEFAULT_DETAIL_TRANSFORM,
            scale: actualSize ? 1 : actual,
          })
        }
      >
        {actualSize ? fitImageIcon : actualSizeIcon}
      </button>
      <button
        type="button"
        className={buttonClass}
        aria-label={copy.browse.zoomIn}
        title={copy.browse.zoomIn}
        data-label={copy.browse.zoomIn}
        disabled={viewTransform.scale >= maxZoom}
        onClick={() => zoomBy(DETAIL_ZOOM_STEP)}
      >
        {zoomInIcon}
      </button>
      {!embedded && <span className="image-browse-detail__pill-sep" />}
      {!embedded && (
        <span className="image-browse-detail__counter">
          {index + 1} / {count}
        </span>
      )}
      {!embedded && <span className="image-browse-detail__pill-sep" />}
      <button
        type="button"
        className={buttonClass}
        aria-label={copy.browse.properties}
        title={copy.browse.properties}
        data-label={copy.browse.properties}
        aria-expanded={propertiesOpen}
        aria-controls={propertiesId}
        aria-pressed={propertiesOpen}
        onClick={() => setPropertiesOpen((open) => !open)}
      >
        {rightDockIcon}
      </button>
    </>
  );
  return (
    <div
      className="image-browse-detail-backdrop"
      data-motion={motion}
      data-embedded={embedded}
      onPointerDown={(event) => {
        if (!embedded && event.target === event.currentTarget) {
          requestClose();
        }
      }}
    >
      <div
        ref={dialogRef}
        role={embedded ? "group" : "dialog"}
        tabIndex={embedded ? 0 : -1}
        className="image-browse-detail"
        style={{ overflow: "hidden" }}
        data-motion={motion}
        aria-label={item.title}
        onAnimationEnd={(event) => {
          if (event.target !== event.currentTarget) return;
          if (motion === "closing") onClose();
        }}
        onKeyDown={(event) => {
          event.stopPropagation();
          if (event.key === "Escape" && !embedded) {
            event.preventDefault();
            requestClose();
          }
          const navigationDelta =
            event.key === "ArrowLeft" || event.key === "ArrowUp"
              ? -1
              : event.key === "ArrowRight" || event.key === "ArrowDown"
              ? 1
              : 0;
          if (
            motion !== "closing" &&
            navigationDelta !== 0 &&
            !event.altKey &&
            !event.ctrlKey &&
            !event.metaKey &&
            !event.shiftKey
          ) {
            event.preventDefault();
            onNavigate(navigationDelta);
          }
          if (event.key === "+" || event.key === "=") {
            event.preventDefault();
            zoomBy(DETAIL_ZOOM_STEP);
          } else if (event.key === "-") {
            event.preventDefault();
            zoomBy(1 / DETAIL_ZOOM_STEP);
          } else if (event.key === "0") {
            event.preventDefault();
            setViewTransform(DEFAULT_DETAIL_TRANSFORM);
          }
        }}
      >
        <div className="image-browse-detail__body">
          <div
            className="image-browse-detail__stage"
            onClick={(event) => {
              if (
                embedded ||
                viewTransform.scale > MIN_DETAIL_ZOOM ||
                !(event.target instanceof Element)
              ) {
                return;
              }
              if (
                !event.target.closest(".image-browse-original__frame") &&
                !event.target.closest(".image-browse-detail__floating-close") &&
                !event.target.closest(".image-browse-detail__nav-arrow") &&
                !event.target.closest(".image-browse-detail__pill") &&
                !event.target.closest(".image-browse-original__status")
              ) {
                requestClose();
              }
            }}
          >
            {!embedded && (
              <button
                type="button"
                className="image-browse-detail__floating-close"
                aria-label={copy.browse.close}
                title={copy.browse.close}
                disabled={motion === "closing"}
                onClick={requestClose}
              >
                {closeIcon}
              </button>
            )}
            {!embedded && count > 1 && (
              <>
                <button
                  type="button"
                  className="image-browse-detail__nav-arrow image-browse-detail__nav-arrow--prev"
                  aria-label={copy.browse.previous}
                  title={copy.browse.previous}
                  disabled={index === 0}
                  onClick={() => onNavigate(-1)}
                >
                  {browsePreviousIcon}
                </button>
                <button
                  type="button"
                  className="image-browse-detail__nav-arrow image-browse-detail__nav-arrow--next"
                  aria-label={copy.browse.next}
                  title={copy.browse.next}
                  disabled={index === count - 1}
                  onClick={() => onNavigate(1)}
                >
                  {browseNextIcon}
                </button>
              </>
            )}
            <div
              ref={imageStageRef}
              className="image-browse-detail__image"
              data-panning={panning ? "true" : "false"}
              data-zoomed={
                viewTransform.scale > MIN_DETAIL_ZOOM ? "true" : "false"
              }
              onDoubleClick={(e) => {
                if (viewTransform.scale === 1)
                  zoomBy(2, { x: e.clientX, y: e.clientY });
                else setViewTransform(DEFAULT_DETAIL_TRANSFORM);
              }}
              onPointerDown={(event) => {
                dialogRef.current?.focus({ preventScroll: true });
                if (
                  (event.button ?? 0) !== 0 ||
                  (event.target as Element).closest("button") ||
                  viewTransform.scale <= MIN_DETAIL_ZOOM
                ) {
                  return;
                }
                panGestureRef.current = {
                  pointerId: event.pointerId,
                  startX: event.clientX,
                  startY: event.clientY,
                  originX: viewTransform.x,
                  originY: viewTransform.y,
                };
                event.currentTarget.setPointerCapture?.(event.pointerId);
                setPanning(true);
              }}
              onPointerMove={(event) => {
                const gesture = panGestureRef.current;
                if (!gesture || gesture.pointerId !== event.pointerId) return;
                const bounds = event.currentTarget.getBoundingClientRect();
                setViewTransform((current) =>
                  clampDetailTransform(
                    {
                      ...current,
                      x: gesture.originX + event.clientX - gesture.startX,
                      y: gesture.originY + event.clientY - gesture.startY,
                    },
                    bounds,
                    aspect,
                  ),
                );
              }}
              onPointerUp={(event) => {
                if (panGestureRef.current?.pointerId !== event.pointerId)
                  return;
                panGestureRef.current = null;
                event.currentTarget.releasePointerCapture?.(event.pointerId);
                setPanning(false);
              }}
              onPointerCancel={() => {
                panGestureRef.current = null;
                setPanning(false);
              }}
            >
              <div
                className="image-browse-detail__media"
                onAnimationEnd={(event) => {
                  if (event.target !== event.currentTarget) return;
                  if (motion === "closing") {
                    onClose();
                  } else if (motion === "opening") {
                    setMotion("idle");
                  }
                }}
              >
                <OriginalImage
                  item={{ ...item, aspectRatio: aspect }}
                  readOriginal={readOriginal}
                  thumbnail={thumbnail}
                  onReady={onImageReady}
                  transform={viewTransform}
                  panning={panning}
                />
              </div>
            </div>
            {toolbarSlot ? (
              createPortal(buttons, toolbarSlot)
            ) : (
              <div
                ref={localToolbar}
                className="image-browse-detail__pill"
                data-idle={idle}
                role="toolbar"
                aria-label={copy.browse.imageActions}
              >
                {buttons}
              </div>
            )}
          </div>
          {propertiesOpen && relationships && (
            <aside
              id={propertiesId}
              className="image-browse-detail__properties"
              data-open="true"
              aria-label={copy.browse.imageProperties}
            >
              <div className="inspector-sidebar image-browse-detail__inspector">
                {record ? (
                  <ImageInspector
                    colorProperties={colorProperties}
                    projectPath={projectPath}
                    key={record.fileId}
                    record={record}
                    ancestorRecords={relationships.ancestors}
                    descendantRecords={relationships.descendants}
                    task={null}
                    onCopyPrompt={() => onCopyText(record.prompt ?? "")}
                    onCopyImageId={() => onCopyText(record.fileId)}
                  />
                ) : (
                  <>
                    {colorProperties}
                    <div className="image-browse-detail__properties-empty">
                      <strong>{item.title}</strong>
                      {image?.naturalWidth ? (
                        <p>
                          {image.naturalWidth} × {image.naturalHeight} px
                        </p>
                      ) : (
                        item.sizeLabel && <p>{item.sizeLabel}</p>
                      )}
                      {item.source && <p>{item.source}</p>}
                    </div>
                  </>
                )}
              </div>
            </aside>
          )}
        </div>
        {statusToast}
      </div>
    </div>
  );
};
