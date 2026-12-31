import React, { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { gallerySection, type GalleryImage, type GallerySection } from "../../kernel/gallery";
import type { useWorkspace } from "../client/useWorkspace";
import { GalleryControls } from "./GalleryControls";
import { DesktopButton } from "../ui/DesktopButton";
import { copy } from "../ui/copy";
import {
  gridViewIcon,
  imageAssetsIcon,
  browseUpIcon,
  browsePreviousIcon,
  browseNextIcon,
} from "../ui/CoreStudioIcons";
import { AssetThumb } from "./AssetThumb";
import { adjacentTile } from "./browseLayout";
import {
  wallZoom,
  layoutGallery,
  galleryAnchor,
  restoreGalleryTop,
  visibleTiles,
  type GalleryPosition,
} from "./galleryWall";
import { animateGalleryPage, bindGallerySwipe, pageOffset } from "./galleryPageMotion";
import { bindGalleryPinch } from "./galleryPinch";
import { useGalleryImage } from "./useGalleryImage";
import { ImageDetailStage } from "./SplitPaneViewer";
import "./ImmersiveGallery.css";

export type { GalleryPosition } from "./galleryWall";
type Props = {
  ws: ReturnType<typeof useWorkspace>;
  initial: "canvas" | "project";
  selected?: string;
  memory: Map<string, GalleryPosition>;
  onCopyText: (text: string, label: string) => void;
  onClose: () => void;
};

// Follow the lifetime of the window's gallery position memory, across both scopes.
const windowZoom = new WeakMap<Props["memory"], number>();

export default function ImmersiveGallery({ ws, initial, selected, memory, onCopyText, onClose }: Props) {
  const labels = copy.gallery;
  const snapshot = ws.snapshot!;
  const client = ws.client!;
  const { projectId, meta } = snapshot;
  const workspaceId = meta.workspaceId;
  const dialog = useRef<HTMLDialogElement>(null);
  const wall = useRef<HTMLDivElement>(null);
  const tint = useRef<HTMLCanvasElement>(null);
  const detail = useRef<HTMLDivElement>(null);
  const tiles = useRef(new Map<string, HTMLButtonElement>());
  const [scope, setScope] = useState(initial === "project" ? "all" : projectId);
  const memoryKey = (id: string) => (id === "all" ? "project:" + (workspaceId ?? projectId) : id);
  const [zoom, setZoom] = useState(() => windowZoom.get(memory) ?? wallZoom.initial);
  const zoomAnchor = useRef<{ position: GalleryPosition; top: number; scope: string } | undefined>(
    undefined,
  );
  const [width, setWidth] = useState(0);
  const { view, show, cancel, close, failure } = useGalleryImage(client, projectId);
  const [height, setHeight] = useState(0);
  const [top, setTop] = useState(0);
  const [focusKey, setFocusKey] = useState<string>();
  const scrollTimer = useRef<number | undefined>(undefined);
  const previousLayout = useRef<ReturnType<typeof layoutGallery> | undefined>(undefined);
  const [error, setError] = useState("");
  const [refresh, reload] = useState(0);
  const [sections, setSections] = useState<GallerySection[]>();
  const [loading, setLoading] = useState(initial === "project" && !!workspaceId);

  const pendingKey = useRef<string | undefined>(undefined);
  const current = useMemo(
    () =>
      gallerySection(
        projectId,
        meta.name,
        (ws.getLocalScene() ?? snapshot.scene).elements,
        snapshot.imageRecords,
      ),
    [snapshot.scene, snapshot.imageRecords, refresh, projectId, meta.name],
  );
  const [local, setLocal] = useState(current);
  const [needProject, setNeedProject] = useState(scope === "all");
  const anchor = useRef<GalleryPosition | undefined>(memory.get(memoryKey(scope)));
  const first = useRef(true);
  const opening = useRef<DOMRect | undefined>(undefined);
  const closing = useRef(false);
  const backdropPress = useRef<{ x: number; y: number } | null>(null);
  const restoreFocus = useRef<string | undefined>(undefined);
  useLayoutEffect(() => {
    if (!view && restoreFocus.current) {
      tiles.current.get(restoreFocus.current)?.focus({ preventScroll: true });
      restoreFocus.current = undefined;
    }
  }, [view, focusKey]);

  useLayoutEffect(() => {
    const root = dialog.current!;
    root.showModal();
    root.focus({ preventScroll: true });
    const win = root.ownerDocument.defaultView!;
    const measure = () => {
      const node = wall.current!;
      const inset = parseFloat(win.getComputedStyle(node).paddingLeft) || 24;
      setWidth(Math.max(1, node.clientWidth - 2 * inset));
      setHeight(wall.current!.clientHeight);
    };
    measure();
    const observer = new win.ResizeObserver(measure);
    observer.observe(wall.current!);
    return () => {
      observer.disconnect();
      root.close();
      win.clearTimeout(scrollTimer.current);
    };
  }, []);

  useEffect(() => {
    if (!workspaceId || !needProject) return;
    const controller = new AbortController();
    setLoading(true);
    client
      .workspace<GallerySection[]>({ action: "gallery", workspaceId }, controller.signal)
      .then((data) => {
        if (!controller.signal.aborted) setSections(data);
      })
      .catch((e) => {
        if (!controller.signal.aborted) setError(String(e));
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false);
      });
    return () => controller.abort();
  }, [client, workspaceId, needProject, refresh]);

  const boards = useMemo(
    () => (sections ?? [local]).map((s) => (s.id === projectId ? local : s)),
    [sections, local],
  );
  const visible = useMemo(
    () => boards.filter((s) => s.images.length && (scope === "all" || scope === s.id)),
    [boards, scope],
  );
  const layout = useMemo(
    () => layoutGallery(visible, width, scope === "all", zoom),
    [visible, width, scope, zoom],
  );
  const { images } = layout;
  const index = layout.byKey.get(view?.key ?? "") ?? -1;
  const focusIndex = layout.byKey.get(focusKey ?? "") ?? -1;
  // Render the destination window immediately so reflow never unmounts the photo under the pointer.
  const renderTop =
    anchor.current && previousLayout.current !== layout ? restoreGalleryTop(layout, anchor.current) : top;
  const mounted = width ? visibleTiles(layout, renderTop, height, index >= 0 ? index : focusIndex) : [];
  useLayoutEffect(() => {
    pendingKey.current = undefined;
  }, [view]);
  const active = images[index];
  const previousPage = useRef<{ key: string; image: HTMLImageElement } | undefined>(undefined);
  const stopPageMotion = useRef<(() => void) | undefined>(undefined);
  const advanceRef = useRef(advance);
  useLayoutEffect(() => {
    advanceRef.current = advance;
  });
  const viewing = !!active;
  useLayoutEffect(() => {
    if (viewing && detail.current)
      return bindGallerySwipe(detail.current, (delta) => advanceRef.current(delta));
  }, [viewing]);
  const offset = useRef(0);
  useLayoutEffect(() => {
    const previous = previousPage.current;
    const stage = detail.current;
    const image =
      view?.original ?? stage?.querySelector<HTMLImageElement>(".image-browse-original__preview");
    previousPage.current = view && image ? { key: view.key, image } : undefined;
    if (!stage || !view) return;
    if (previous && previous.key !== view.key) {
      const from = layout.byKey.get(previous.key);
      if (from != null) {
        const direction = Math.sign(index - from);
        const start = offset.current * direction < 0 ? offset.current : 0;
        stopPageMotion.current = animateGalleryPage(stage, previous.image, direction, start);
      }
    }
    offset.current = 0;
    return () => {
      offset.current = pageOffset(stage);
      stopPageMotion.current?.();
      stopPageMotion.current = undefined;
    };
  }, [view?.key, layout, index]);
  // Upgrading a preview to its decoded original must not restart the slide.
  useLayoutEffect(() => {
    if (view?.original) previousPage.current = { key: view.key, image: view.original };
  }, [view]);

  // Sample the already decoded image, including when its blob URL has been revoked.
  useLayoutEffect(() => {
    if (!active || !tint.current) return;
    const image = view?.original ?? tiles.current.get(active.key)?.querySelector("img");
    if (!image?.naturalWidth) return;
    const canvas = tint.current;
    const context = canvas.getContext("2d");
    context?.clearRect(0, 0, canvas.width, canvas.height);
    context?.drawImage(image, 0, 0, canvas.width, canvas.height);
  }, [view, active]);
  const stripSize = width > 0 && width < 610 ? 5 : 7;
  const stripStart = Math.max(0, Math.min(index - Math.floor(stripSize / 2), images.length - stripSize));
  const lastStripStart = useRef(stripStart);
  useLayoutEffect(() => {
    const delta = stripStart - lastStripStart.current;
    lastStripStart.current = stripStart;
    const strip = detail.current?.querySelector<HTMLElement>(".cs-gallery-strip");
    if (
      !strip ||
      Math.abs(delta) !== 1 ||
      strip.ownerDocument.defaultView!.matchMedia("(prefers-reduced-motion: reduce)").matches
    )
      return;
    const buttons = Array.from(strip.querySelectorAll("button"));
    if (buttons.length < 2 || !buttons[0].animate) return;
    const shift = delta * (buttons[1].offsetLeft - buttons[0].offsetLeft);
    const animations = buttons.map((button) =>
      button.animate([{ translate: shift + "px" }, { translate: "0px" }], {
        duration: 175,
        easing: "cubic-bezier(.22,.68,.24,1)",
      }),
    );
    return () => animations.forEach((animation) => animation.cancel());
  }, [stripStart]);
  const records = useMemo(
    () => Object.fromEntries(images.filter((i) => i.record).map((i) => [i.fileId, i.record!])),
    [images],
  );
  const localKeys = useMemo(() => new Set(local.images.map((i) => i.key)), [local]);
  const changed = current.images.some((i) => !localKeys.has(i.key));

  const resizeRef = useRef(resizeWall);
  useLayoutEffect(() => {
    resizeRef.current = resizeWall;
  });
  useLayoutEffect(() => {
    if (viewing || !wall.current) return;
    return bindGalleryPinch(
      wall.current,
      tiles.current,
      () => windowZoom.get(memory) ?? wallZoom.initial,
      (value, position) => resizeRef.current(value, position),
    );
  }, [viewing, scope, memory]);

  function resizeWall(value: number, pinch?: GalleryPosition) {
    const next = Math.max(wallZoom.min, Math.min(wallZoom.max, value));
    if (zoom === next) return;
    const scrollTop = wall.current!.scrollTop;
    const saved = zoomAnchor.current;
    const position =
      pinch ??
      (saved && saved.position.fraction == null && saved.scope === scope && saved.top === scrollTop
        ? saved.position
        : galleryAnchor(layout, scrollTop));
    zoomAnchor.current = { position, top: scrollTop, scope };
    anchor.current = position;
    windowZoom.set(memory, next);
    setZoom(next);
  }

  function remember() {
    const node = wall.current!;
    const position = galleryAnchor(layout, node.scrollTop, active?.key);
    memory.set(memoryKey(scope), position);
    return position;
  }

  useLayoutEffect(() => {
    if (!width || (scope === "all" && workspaceId && !sections)) return;
    const selectedFile =
      first.current && initial === "canvas" && selected
        ? snapshot.scene.elements.find((el) => el.id === selected)?.fileId
        : undefined;
    const chosen = selectedFile && images.find((i) => i.fileId === selectedFile);
    first.current = false;
    const node = wall.current!;
    const old = previousLayout.current;
    const focused = wall.current?.ownerDocument.activeElement;
    const previousTile = old?.tiles[focusIndex];
    const pinned =
      focusKey &&
      tiles.current.get(focusKey) === focused &&
      previousTile &&
      previousTile.top < top + height &&
      previousTile.top + previousTile.height > top
        ? focusKey
        : undefined;
    const position = chosen
      ? { key: chosen.key }
      : anchor.current ?? (old && galleryAnchor(old, top, pinned));
    if (position) node.scrollTop = restoreGalleryTop(layout, position);
    setTop(node.scrollTop);
    if (zoomAnchor.current && zoomAnchor.current.position === position)
      zoomAnchor.current.top = node.scrollTop;
    else zoomAnchor.current = undefined;
    previousLayout.current = layout;
    anchor.current = undefined;
  }, [layout]);

  function moveFocus(key: string) {
    const from = focusIndex >= 0 ? focusIndex : layout.byKey.get(galleryAnchor(layout, top).key ?? "") ?? 0;
    const next = adjacentTile(layout, from, key);
    if (next < 0) return;
    setFocusKey(images[next].key);
    restoreFocus.current = images[next].key;
    const tile = layout.tiles[next];
    const node = wall.current!;
    if (tile.top < node.scrollTop) node.scrollTop = tile.top;
    else if (tile.top + tile.height > node.scrollTop + height)
      node.scrollTop = tile.top + tile.height - height;
    setTop(node.scrollTop);
    if (images[next].key === focusKey) {
      restoreFocus.current = undefined;
      tiles.current.get(focusKey)?.focus({ preventScroll: true });
    }
  }

  function switchScope(next: string, focus?: GalleryImage) {
    if (scope === next) return;
    if (pendingKey.current && failure?.key !== active?.key) cancel();
    pendingKey.current = undefined;
    setFocusKey(undefined);
    const previous = remember();
    anchor.current = focus
      ? { key: focus.key }
      : next === "all"
      ? previous
      : memory.get(memoryKey(next)) ?? {};
    if (next === "all") setNeedProject(true);
    setScope(next);
  }

  function animate(rect: DOMRect, reverse: boolean) {
    const stage = detail.current!;
    if (
      !stage.animate ||
      stage.ownerDocument.defaultView!.matchMedia("(prefers-reduced-motion: reduce)").matches
    )
      return;
    // Keep the wall stationary. Only the image travels between its two real bounds.
    const frame = stage.querySelector<HTMLElement>(".image-browse-original__frame");
    if (!frame) return;
    // Capture the current pose before cancelling an unfinished opening animation.
    const running = stage.getAnimations({ subtree: true }).filter((a) => a.id === "gallery-travel");
    const win = stage.ownerDocument.defaultView!;
    const current = reverse && running.length ? win.getComputedStyle(frame).transform : "none";
    const layers = Array.from(
      stage.querySelectorAll(".cs-gallery-backdrop, .v2-ql-nav, .image-browse-detail__pill"),
    );
    const opacity = layers.map((el) => (reverse ? Number(win.getComputedStyle(el).opacity) : 0));
    running.forEach((a) => a.cancel());
    const box = frame.getBoundingClientRect();
    if (!box.width || !box.height || !rect.width) return;
    // The pan/zoom viewport scales its descendants, including our translation.
    const viewport = frame.parentElement!;
    // Freeze a zoom still settling so the return lands on the thumbnail.
    if (reverse && viewport.getAnimations().length) {
      const transform = win.getComputedStyle(viewport).transform;
      viewport.style.transition = "none";
      viewport.style.transform = transform;
    }
    const zoom = viewport.getBoundingClientRect().width / viewport.offsetWidth || 1;
    const scale = rect.width / box.width;
    const x = rect.left + rect.width / 2 - box.left - box.width / 2;
    const y = rect.top + rect.height / 2 - box.top - box.height / 2;
    const timing: KeyframeAnimationOptions = {
      id: "gallery-travel",
      duration: reverse ? 195 : 260,
      easing: reverse ? "cubic-bezier(.4,0,.2,1)" : "cubic-bezier(.16,1,.3,1)",
      fill: reverse ? "forwards" : "none",
    };
    const from = { transform: `translate3d(${x / zoom}px,${y / zoom}px,0) scale(${scale})` };
    const to = { transform: current };
    layers.forEach((el, i) => {
      const backdrop = el.classList.contains("cs-gallery-backdrop");
      el.animate(
        { opacity: [opacity[i], reverse ? 0 : 1] },
        {
          ...timing,
          duration: backdrop ? (reverse ? 195 : 220) : reverse ? 95 : 155,
          delay: !backdrop && !reverse ? 65 : 0,
          fill: reverse ? "forwards" : "backwards",
          easing: "ease-out",
        },
      );
    });
    return frame.animate(reverse ? [to, from] : [from, to], timing);
  }

  useLayoutEffect(() => {
    if (!active || !detail.current) return;
    const strip = detail.current.querySelector(".cs-gallery-strip");
    const focused = detail.current.ownerDocument.activeElement;
    if (!detail.current.contains(focused) || focused?.matches(":disabled")) {
      detail.current.focus({ preventScroll: true });
    } else if (strip?.contains(focused)) {
      strip.querySelector<HTMLButtonElement>('[aria-current="true"]')?.focus({ preventScroll: true });
    }
    const tile = tiles.current.get(active.key)!;
    tile.scrollIntoView({ block: "nearest" });
    setTop(wall.current!.scrollTop);
    if (opening.current) {
      animate(opening.current, false);
      opening.current = undefined;
      detail.current.focus({ preventScroll: true });
    }
  }, [active, scope, layout]);

  function open(image: GalleryImage, tile: HTMLButtonElement) {
    opening.current = tile.getBoundingClientRect();
    setFocusKey(image.key);
    void show(image, tile.ownerDocument, { thumbnail: tile.querySelector("img")?.src });
  }

  function advance(delta: number) {
    selectImage((layout.byKey.get(pendingKey.current ?? "") ?? index) + delta);
  }

  function selectImage(next: number) {
    const target = images[next];
    if (closing.current || !target) return;
    if (next === index) {
      if (pendingKey.current) {
        pendingKey.current = undefined;
        cancel();
      }
      return;
    }
    const strip = detail.current?.querySelector(".cs-gallery-strip");
    const preview = strip?.children[next - stripStart]?.querySelector("img");
    pendingKey.current = target.key;
    void show(
      target,
      dialog.current!.ownerDocument,
      preview?.naturalWidth ? { thumbnail: preview.src } : undefined,
    );
  }

  function back() {
    if (closing.current) {
      onClose();
      return;
    }
    cancel();
    pendingKey.current = undefined;
    remember();
    if (!active) return onClose();
    const tile = tiles.current.get(active.key)!;
    stopPageMotion.current?.();
    closing.current = true;
    const finish = () => {
      closing.current = false;
      restoreFocus.current = active.key;
      setFocusKey(active.key);
      close();
    };
    const animation = animate(tile.getBoundingClientRect(), true);
    if (animation) void animation.finished.then(finish, finish);
    else finish();
  }

  async function locate(image: GalleryImage) {
    remember();
    if (
      image.boardId !== projectId &&
      !(await ws.openWorkspace({ action: "board", workspaceId, boardId: image.boardId }))
    )
      return;
    onClose();
    ws.triggerLocate({ elementId: image.elementId });
  }

  function update() {
    anchor.current = remember();
    setError("");
    setLocal(current);
    reload((v) => v + 1);
  }

  return (
    <dialog
      ref={dialog}
      className="cs-gallery"
      data-detail={!!active}
      aria-label={scope === "all" ? labels.project : labels.canvas}
      onCancel={(e) => {
        e.preventDefault();
        back();
      }}
      onKeyDown={(e) => {
        e.stopPropagation();
        if (e.defaultPrevented || e.nativeEvent.isComposing) return;
        if (e.key === "Escape") {
          e.preventDefault();
          back();
          return;
        }
        if (
          e.altKey ||
          e.metaKey ||
          e.ctrlKey ||
          (e.target as HTMLElement).closest("select,input,textarea,[contenteditable=true]")
        )
          return;
        if (!active && ["+", "=", "-", "0"].includes(e.key)) {
          e.preventDefault();
          resizeWall(
            e.key === "0" ? wallZoom.initial : zoom + (e.key === "-" ? -wallZoom.step : wallZoom.step),
          );
          return;
        }
        if (!active && ["Home", "End", "ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown"].includes(e.key)) {
          e.preventDefault();
          moveFocus(e.key);
          return;
        }
        if (active && ["ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown"].includes(e.key)) {
          e.preventDefault();
          advance(e.key === "ArrowLeft" || e.key === "ArrowUp" ? -1 : 1);
        }
      }}
    >
      {!active && (
        <GalleryControls
          zoom={zoom}
          onZoom={resizeWall}
          scope={scope}
          current={projectId}
          boards={boards}
          changed={changed}
          loading={loading}
          onBrowse={() => setNeedProject(true)}
          onScope={switchScope}
          onRefresh={update}
          onBack={back}
        />
      )}
      <div
        ref={wall}
        className="cs-gallery-wall"
        inert={!!active}
        onScroll={(e) => {
          const el = e.currentTarget;
          setTop(el.scrollTop);
          const win = el.ownerDocument.defaultView!;
          el.dataset.scrolling = "true";
          win.clearTimeout(scrollTimer.current);
          scrollTimer.current = win.setTimeout(() => delete el.dataset.scrolling, 700);
        }}
      >
        {error && <p role="alert">{error}</p>}
        {loading && !images.length && <p role="status">{labels.loading}</p>}
        {!images.length && !loading && (
          <div className="cs-gallery-empty">
            <span aria-hidden="true">{imageAssetsIcon}</span>
            <div>{scope === "all" ? labels.none : labels.empty}</div>
            {scope === "all" ? (
              <DesktopButton size="small" onClick={back}>
                {labels.back}
              </DesktopButton>
            ) : (
              <DesktopButton size="small" onClick={() => switchScope("all")}>
                {labels.all}
              </DesktopButton>
            )}
          </div>
        )}
        <div className="cs-gallery-content" style={{ height: layout.totalHeight, position: "relative" }}>
          {layout.headings
            .filter((h) => h.top + 52 >= top - height && h.top < top + height * 2)
            .map(({ board, top }) => (
              <button
                key={board.id}
                style={{ top }}
                className="cs-gallery-heading"
                onClick={() => switchScope(board.id, board.images[0])}
              >
                <span className="cs-gallery-name">{board.name}</span>
                <small>{board.images.length}</small>
                {browseNextIcon}
              </button>
            ))}
          {mounted.map((i) => {
            const image = images[i];
            return (
              <button
                className="cs-gallery-tile"
                key={image.key}
                data-viewing={active?.key === image.key || undefined}
                style={layout.tiles[i]}
                tabIndex={i === (focusIndex >= 0 ? focusIndex : mounted[0]) ? 0 : -1}
                onFocus={() => setFocusKey(image.key)}
                ref={(node) => {
                  if (node) tiles.current.set(image.key, node);
                  else tiles.current.delete(image.key);
                }}
                aria-label={image.title}
                onClick={(e) => open(image, e.currentTarget)}
              >
                <AssetThumb
                  client={client}
                  source="canvas"
                  projectId={projectId}
                  fileId={image.fileId}
                  revision={image.revision}
                  alt={image.title}
                />
              </button>
            );
          })}
        </div>
      </div>
      {!active && top > 160 && (
        <button
          className="cs-gallery-top v2-lightbox-circle-btn"
          aria-label={copy.browse.backToTop}
          title={copy.browse.backToTop}
          onClick={() => {
            const node = wall.current!;
            setFocusKey(undefined);
            dialog.current?.focus({ preventScroll: true });
            node.scrollTo({
              top: 0,
              behavior: node.ownerDocument.defaultView!.matchMedia("(prefers-reduced-motion: reduce)")
                .matches
                ? "instant"
                : "smooth",
            });
          }}
        >
          {browseUpIcon}
        </button>
      )}
      {active && (
        <div
          ref={detail}
          onPointerDownCapture={(e) => {
            // The zoom stage captures the pointer, so a click alone loses its original target.
            const protectedTarget = (e.target as Element).closest(
              ".image-browse-original__frame, button, [role=toolbar], .viewer-image-info, .cs-gallery-failure",
            );
            backdropPress.current =
              e.isPrimary && e.button === 0 && !protectedTarget ? { x: e.clientX, y: e.clientY } : null;
          }}
          onPointerMoveCapture={(e) => {
            const start = backdropPress.current;
            if (start && Math.hypot(e.clientX - start.x, e.clientY - start.y) > 4) {
              backdropPress.current = null;
            }
          }}
          onPointerCancelCapture={() => {
            backdropPress.current = null;
          }}
          onClick={(e) => {
            const start = backdropPress.current;
            backdropPress.current = null;
            if (start && !closing.current && Math.hypot(e.clientX - start.x, e.clientY - start.y) <= 4) {
              back();
            }
          }}
          tabIndex={-1}
          className="cs-gallery-detail v2-gallery-detail-body v2-gallery-detail-body--immersive"
        >
          <div className="cs-gallery-backdrop" aria-hidden="true">
            <div className="cs-gallery-tint">
              <canvas ref={tint} width={32} height={24} />
            </div>
          </div>
          <ImageDetailStage
            client={client}
            projectId={projectId}
            source="canvas"
            title={active.title}
            gallery={view}
            galleryAspect={active.ratio}
            galleryNavigation={
              <>
                <div className="cs-gallery-position">
                  <button type="button" onClick={back} aria-label={labels.wall} title={labels.wall}>
                    {gridViewIcon}
                  </button>
                  <span className="cs-gallery-count" aria-live="polite">
                    <strong>{String(index + 1).padStart(2, "0")}</strong>
                    {" / "}
                    {String(images.length).padStart(2, "0")}
                  </span>
                </div>
                <div
                  className="cs-gallery-strip"
                  style={{ "--selected": index - stripStart } as React.CSSProperties}
                >
                  {images.slice(stripStart, stripStart + stripSize).map((image, offset) => {
                    const selected = image.key === active.key;
                    return (
                      <button
                        type="button"
                        key={image.key}
                        title={image.title}
                        aria-label={image.title}
                        aria-current={selected || undefined}
                        tabIndex={selected ? 0 : -1}
                        onClick={() => selectImage(stripStart + offset)}
                      >
                        <AssetThumb
                          client={client}
                          source="canvas"
                          projectId={projectId}
                          fileId={image.fileId}
                          revision={image.revision}
                          alt=""
                        />
                      </button>
                    );
                  })}
                </div>
              </>
            }
            fileId={active.fileId}
            elementId={active.elementId}
            imageRecord={active.record}
            allImageRecords={records}
            onCopyText={onCopyText}
            onLocate={
              active.boardId !== projectId || current.images.some((i) => i.elementId === active.elementId)
                ? () => void locate(active)
                : undefined
            }
          />
          {failure && (
            <div className="cs-gallery-failure" role="status">
              <span>
                {failure.title} · {copy.browse.loadFailed}
              </span>
              <DesktopButton size="small" onClick={() => void show(failure, dialog.current!.ownerDocument)}>
                {copy.browse.retry}
              </DesktopButton>
            </div>
          )}
          {[-1, 1].map((delta) => {
            const next = images[(failure ? layout.byKey.get(failure.key) ?? index : index) + delta];
            return (
              images.length > 1 && (
                <button
                  key={delta}
                  disabled={!next}
                  className={delta > 0 ? "v2-ql-nav v2-ql-nav--next" : "v2-ql-nav v2-ql-nav--prev"}
                  aria-label={delta > 0 ? labels.next : labels.prev}
                  onClick={() => advance(delta)}
                >
                  {delta > 0 ? browseNextIcon : browsePreviousIcon}
                </button>
              )
            );
          })}
        </div>
      )}
    </dialog>
  );
}
