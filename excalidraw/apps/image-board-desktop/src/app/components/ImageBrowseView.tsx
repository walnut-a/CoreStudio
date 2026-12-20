import {
  type ReactNode,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import type { ImageRecordMap } from "../../shared/projectTypes";
import {
  ImageDetail,
  type DetailOriginRect,
  type ReadImage,
} from "./ImageDetail";
import type { ImageAssetThumbnailStore } from "../imageAssetThumbnailStore";
import {
  buildBrowseLayout,
  buildListLayout,
  adjacentTile,
  getBrowseWindow,
  type ImageBrowseItem,
} from "../imageBrowseModel";
import { copy } from "../copy";
import { browsePreviousIcon, browseUpIcon } from "./CoreStudioIcons";
import { DesktopButton } from "./DesktopButton";
import { OpenAlongside, useWorkspace } from "./Workspace";
import "./ImageBrowseView.css";

import { useGallery, type BrowseCollection } from "./Gallery";
export type { BrowseCollection } from "./Gallery";

interface ImageBrowseViewProps {
  collection?: BrowseCollection;
  items: readonly ImageBrowseItem[];
  imageRecords: ImageRecordMap;
  onCopyText: (text: string) => void;
  onCopyColor: (hex: string) => void;
  projectPath: string;
  thumbnailStore: ImageAssetThumbnailStore;
  onVisibleFileIdsChange: (fileIds: string[]) => unknown;
  readOriginal: ReadImage;
  onBackToCanvas: () => void;
  onLocateImage: (fileId: string) => void;
  statusToast?: ReactNode;
  initialScrollTop?: number;
  onScrollTopChange?: (scrollTop: number) => void;
  embeddedInTopbar?: boolean;
}

export const ImageBrowseView = ({
  collection,
  items,
  imageRecords,
  onCopyText,
  onCopyColor,
  projectPath,
  thumbnailStore,
  onVisibleFileIdsChange,
  readOriginal,
  onBackToCanvas,
  onLocateImage,
  statusToast,
  initialScrollTop = 0,
  onScrollTopChange,
  embeddedInTopbar = false,
}: ImageBrowseViewProps) => {
  const workspace = useWorkspace();
  const [selectedId, setDetail] = useState<string | null>(null);
  const gallery = useGallery(items, collection, setDetail);
  const list = !!collection?.list;
  const [ratios, setRatios] = useState(
    () => new Map<string, { value: number; revision?: string }>(),
  );
  const measuredItems = useMemo(
    () =>
      !ratios.size
        ? items
        : items.map((item) => {
            const ratio = ratios.get(item.fileId);
            return ratio && ratio.revision === item.revision
              ? { ...item, aspectRatio: ratio.value }
              : item;
          }),
    [items, ratios],
  );
  const viewKey = collection?.scroll.key;
  const initialTop = useMemo(
    () => collection?.scroll.initialTop ?? initialScrollTop,
    [viewKey, projectPath],
  );
  const gridRef = useRef<HTMLDivElement>(null);
  const scrollIdleTimerRef = useRef<(() => void) | undefined>(undefined);
  const restoreFocus = useRef<string | null>(null);
  const nextFocus = useRef<string | null>(null);
  const tileRefs = useRef(new Map<string, HTMLElement>());
  const [detailOrigin, setDetailOrigin] = useState<DetailOriginRect | null>(
    null,
  );
  const [viewport, setViewport] = useState({
    width: 900,
    height: 600,
    scrollTop: initialTop,
  });
  const [scrolling, setScrolling] = useState(false);
  const thumbnails = useSyncExternalStore(
    thumbnailStore.subscribe,
    thumbnailStore.getSnapshot,
  );
  useLayoutEffect(() => {
    const grid = gridRef.current!;
    const win = grid.ownerDocument.defaultView!;
    grid.scrollTop = initialTop;
    setViewport((value) => ({ ...value, scrollTop: initialTop }));
    const resize = () => {
      if (!grid.clientWidth || !grid.clientHeight) return;
      const style = win.getComputedStyle(grid);
      const padding =
        (parseFloat(style.paddingLeft) || 0) +
        (parseFloat(style.paddingRight) || 0);
      setViewport((value) => ({
        ...value,
        scrollTop: grid.scrollTop,
        width: grid.clientWidth ? grid.clientWidth - padding : 900,
        height: grid.clientHeight || 600,
      }));
    };
    resize();
    const observer = new win.ResizeObserver(resize);
    observer.observe(grid);
    return () => observer.disconnect();
  }, [initialTop, viewKey]);
  useLayoutEffect(() => {
    setDetail(null);
    setDetailOrigin(null);
  }, [viewKey, list]);
  useEffect(() => () => scrollIdleTimerRef.current?.(), []);
  const layout = useMemo(
    () =>
      list
        ? buildListLayout(measuredItems, viewport.width)
        : buildBrowseLayout(measuredItems, viewport.width),
    [measuredItems, viewport.width, list],
  );
  const previousLayout = useRef<{
    layout: typeof layout;
    items: typeof items;
    viewKey?: string;
    list: boolean;
  } | null>(null);
  // Absolute-positioned rows cannot use native scroll anchoring. Anchor to
  // the first visible file, even if its neighbors change after decoding.
  useLayoutEffect(() => {
    const before = previousLayout.current;
    previousLayout.current = { layout, items, viewKey, list };
    const grid = gridRef.current;
    if (!grid || !before || before.viewKey !== viewKey || selectedId) return;
    const current = gallery.current.current;
    const index = current
      ? before.items.findIndex((i) => i.fileId === current)
      : -1;
    const active = before.layout.tiles[index];
    const useCurrent =
      active &&
      active.top < viewport.scrollTop + viewport.height &&
      active.top + active.height > viewport.scrollTop;
    const row = useCurrent
      ? active
      : before.layout.rows.find((r) => r.top + r.height > viewport.scrollTop);
    if (!row) return;
    const id = useCurrent
      ? current
      : before.items["start" in row ? row.start : 0]?.fileId;
    const tile = layout.tiles[items.findIndex((i) => i.fileId === id)];
    if (!tile || (tile.top === row.top && before.list === list)) return;
    const delta = Math.min(
      Math.max(0, viewport.height - tile.height),
      Math.max(0, row.top - viewport.scrollTop),
    );
    const target =
      before.list !== list
        ? tile.top - delta
        : viewport.scrollTop + tile.top - row.top;
    grid.scrollTop = Math.max(0, target);
    const top = grid.scrollTop;
    setViewport((v) => ({ ...v, scrollTop: top }));
    collection?.scroll.remember(top);
  }, [layout, viewKey]);
  const range = getBrowseWindow(layout, viewport.height, viewport.scrollTop);
  const visibleItems = useMemo(
    () => items.slice(range.start, range.end),
    [items, range.start, range.end],
  );
  useEffect(() => {
    if (!collection?.readImage)
      void onVisibleFileIdsChange(
        visibleItems
          .filter((i) => !i.kind || i.kind === "image")
          .map((item) => item.fileId),
      );
  }, [!!collection?.readImage, visibleItems, onVisibleFileIdsChange]);
  const selectedIndex = measuredItems.findIndex(
    (item) => item.fileId === selectedId,
  );
  // Roving focus also works when the next row is outside the virtual window.
  useLayoutEffect(() => {
    const id = nextFocus.current;
    if (!id) return;
    const tile = tileRefs.current.get(id);
    if (!tile) return;
    nextFocus.current = null;
    tile.focus({ preventScroll: true });
  }, [visibleItems, viewport.scrollTop]);
  const moveFocus = (key: string, id?: string) => {
    const from = items.findIndex(
      (item) => item.fileId === (id ?? gallery.current.current),
    );
    const next = adjacentTile(layout, from, key);
    const grid = gridRef.current;
    if (next < 0 || !grid) return;
    const tile = layout.tiles[next],
      targetId = items[next].fileId;
    const insets = list ? 8 : 20;
    const bottom = tile.top + tile.height + insets * 2;
    const top =
      tile.top < viewport.scrollTop
        ? tile.top
        : bottom > viewport.scrollTop + viewport.height
        ? Math.min(tile.top, bottom - viewport.height)
        : viewport.scrollTop;
    if (top !== viewport.scrollTop) {
      grid.scrollTop = top;
      setViewport((v) => ({ ...v, scrollTop: grid.scrollTop }));
      collection?.scroll.remember(grid.scrollTop);
    }
    const target = tileRefs.current.get(targetId);
    if (target) target.focus({ preventScroll: true });
    else nextFocus.current = targetId;
  };
  useLayoutEffect(() => {
    if (!selectedId || selectedIndex < 0) return;
    const grid = gridRef.current;
    const tile = layout.tiles[selectedIndex];
    if (!grid || !tile) return;
    const viewportTop = viewport.scrollTop;
    const viewportBottom = viewportTop + viewport.height;
    let nextScrollTop = viewportTop;
    if (tile.top < viewportTop) {
      nextScrollTop = Math.max(0, tile.top);
    } else if (tile.top + tile.height > viewportBottom) {
      nextScrollTop = Math.min(
        tile.top,
        Math.max(0, layout.totalHeight - viewport.height),
      );
    }
    if (nextScrollTop !== viewportTop) {
      grid.scrollTop = nextScrollTop;
      setViewport((value) => ({ ...value, scrollTop: nextScrollTop }));
      collection?.scroll.remember(nextScrollTop);
      onScrollTopChange?.(nextScrollTop);
      return;
    }
    const currentTile = tileRefs.current.get(selectedId);
    if (!currentTile) return;
    const { left, top, width, height } = currentTile.getBoundingClientRect();
    setDetailOrigin((current) =>
      current &&
      current.left === left &&
      current.top === top &&
      current.width === width &&
      current.height === height
        ? current
        : { left, top, width, height },
    );
  }, [
    layout,
    onScrollTopChange,
    selectedId,
    selectedIndex,
    viewport.height,
    viewport.scrollTop,
  ]);
  const close = () => {
    restoreFocus.current = selectedId;
    setDetail(null);
    setDetailOrigin(null);
  };
  // The closing animation can finish before React removes inert. Restore
  // focus after the grid has committed and its visible tiles have refs.
  useLayoutEffect(() => {
    const pending = restoreFocus.current;
    if (selectedId || !pending) return;
    restoreFocus.current = null;
    const tile = tileRefs.current.get(pending);
    (tile ?? gridRef.current)?.focus({ preventScroll: true });
  }, [selectedId]);
  useEffect(() => {
    if (selectedId && selectedIndex < 0) {
      close();
    }
  }, [selectedId, selectedIndex]);
  return (
    <section
      className="image-browse-view"
      data-list={list}
      onKeyDown={(event) => {
        if (event.key !== "Escape") event.stopPropagation();
        if (
          collection &&
          !selectedId &&
          !event.altKey &&
          !event.metaKey &&
          !event.ctrlKey &&
          [
            "ArrowUp",
            "ArrowDown",
            "ArrowLeft",
            "ArrowRight",
            "Home",
            "End",
          ].includes(event.key) &&
          !(event.target as Element).closest("input,button,textarea,select")
        ) {
          event.preventDefault();
          moveFocus(event.key, (event.target as HTMLElement).dataset.sourceRow);
          return;
        }
        gallery.keyDown(event);
      }}
    >
      {!embeddedInTopbar ? (
        <header className="image-browse-navigation">
          <DesktopButton size="small" onClick={onBackToCanvas}>
            {browsePreviousIcon}
            {copy.browse.backToCanvas}
          </DesktopButton>
          {selectedIndex < 0 && viewport.scrollTop > 160 && (
            <DesktopButton
              size="small"
              onClick={() => {
                const grid = gridRef.current;
                if (!grid) return;
                const reduceMotion =
                  grid.ownerDocument.defaultView?.matchMedia?.(
                    "(prefers-reduced-motion: reduce)",
                  )?.matches ?? false;
                grid.scrollTo({
                  top: 0,
                  behavior: reduceMotion ? "auto" : "smooth",
                });
              }}
            >
              {browseUpIcon}
              {copy.browse.backToTop}
            </DesktopButton>
          )}
        </header>
      ) : (
        selectedIndex < 0 &&
        viewport.scrollTop > 160 && (
          <DesktopButton
            size="small"
            className="image-browse-back-to-top"
            aria-label={copy.browse.backToTop}
            title={copy.browse.backToTop}
            onClick={() => {
              const grid = gridRef.current;
              if (!grid) return;
              const reduceMotion =
                grid.ownerDocument.defaultView?.matchMedia?.(
                  "(prefers-reduced-motion: reduce)",
                )?.matches ?? false;
              grid.scrollTo({
                top: 0,
                behavior: reduceMotion ? "auto" : "smooth",
              });
            }}
          >
            {browseUpIcon}
          </DesktopButton>
        )
      )}
      {collection?.toolbar}
      <div
        ref={gridRef}
        inert={selectedIndex >= 0 && detailOrigin !== null}
        className="image-browse-grid"
        data-scrolling={scrolling ? "true" : "false"}
        role={collection ? "listbox" : "region"}
        aria-multiselectable={collection ? true : undefined}
        onLoadCapture={(event) => {
          const image = event.target as HTMLImageElement;
          const id =
            image.closest<HTMLElement>(".gallery-image")?.dataset.sourceRow;
          if (!id || !image.naturalWidth || !image.naturalHeight) return;
          const item = visibleItems.find((i) => i.fileId === id);
          if (!item) return;
          const value = image.naturalWidth / image.naturalHeight;
          if (!collection?.readImage && item.aspectRatio > 0) return;
          setRatios((prev) =>
            prev.get(id)?.value === value &&
            prev.get(id)?.revision === item.revision
              ? prev
              : new Map(prev).set(id, { value, revision: item.revision }),
          );
        }}
        aria-label={list ? copy.workspace.assets : copy.browse.grid}
        tabIndex={0}
        onScroll={(event) => {
          const scrollTop = event.currentTarget.scrollTop;
          setViewport((value) => ({ ...value, scrollTop }));
          collection?.scroll.remember(scrollTop);
          onScrollTopChange?.(scrollTop);
          setScrolling(true);
          const win = event.currentTarget.ownerDocument.defaultView!;
          scrollIdleTimerRef.current?.();
          const timer = win.setTimeout(() => setScrolling(false), 650);
          scrollIdleTimerRef.current = () => win.clearTimeout(timer);
        }}
      >
        {items.length === 0 ? (
          <div className="image-browse-message">
            {collection?.empty ?? copy.browse.empty}
          </div>
        ) : (
          <div
            className="image-browse-grid__items"
            style={{ height: layout.totalHeight }}
          >
            {visibleItems.map((item, index) => {
              const register = (element: HTMLElement | null) => {
                if (element) tileRefs.current.set(item.fileId, element);
                else tileRefs.current.delete(item.fileId);
              };
              const thumbnail =
                thumbnails.projectPath === projectPath
                  ? thumbnails.dataUrls[item.fileId]
                  : undefined;
              if (collection)
                return gallery.renderTile(
                  item,
                  layout.tiles[range.start + index],
                  register,
                  thumbnail,
                );
              return (
                <div
                  className="workspace-image-tile"
                  key={item.fileId}
                  style={layout.tiles[range.start + index]}
                >
                  <button
                    ref={register}
                    type="button"
                    className="image-browse-tile"
                    aria-label={item.title}
                    title={item.title}
                    onClick={(event) => {
                      const { left, top, width, height } =
                        event.currentTarget.getBoundingClientRect();
                      setDetailOrigin({ left, top, width, height });
                      setDetail(item.fileId);
                    }}
                  >
                    <span className="image-browse-tile__image">
                      {thumbnail ? (
                        <img src={thumbnail} alt="" draggable={false} />
                      ) : (
                        <span className="image-browse-tile__placeholder">
                          {copy.browse.previewUnavailable}
                        </span>
                      )}
                    </span>
                  </button>
                  {workspace && (
                    <OpenAlongside
                      onOpen={() => gallery.openSide([item.fileId])}
                    />
                  )}
                </div>
              );
            })}
          </div>
        )}
      </div>
      {collection && !selectedId && statusToast}
      {selectedId && selectedIndex >= 0 && detailOrigin && (
        <ImageDetail
          projectPath={projectPath}
          imageRecords={collection?.readImage ? {} : imageRecords}
          onCopyText={onCopyText}
          onCopyColor={onCopyColor}
          originRect={detailOrigin}
          item={measuredItems[selectedIndex]}
          readOriginal={collection?.readImage ?? readOriginal}
          thumbnail={
            collection?.readImage
              ? tileRefs.current.get(selectedId)?.querySelector("img")?.src
              : thumbnails.projectPath === projectPath
              ? thumbnails.dataUrls[selectedId]
              : undefined
          }
          onClose={() => close()}
          onOpenAlongside={
            workspace
              ? (zoom) => {
                  close();
                  gallery.openSide([selectedId], zoom);
                }
              : undefined
          }
          placement={
            collection
              ? gallery.placement([measuredItems[selectedIndex]], () =>
                  setDetail(null),
                )
              : {
                  onBoard: true,
                  add: async () => false,
                  locate: () => {
                    setDetail(null);
                    onLocateImage(selectedId);
                  },
                }
          }
          statusToast={statusToast}
        />
      )}
    </section>
  );
};
