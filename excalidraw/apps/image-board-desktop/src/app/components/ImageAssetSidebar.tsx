import {
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
  type Ref,
  type ReactNode,
  type UIEvent,
} from "react";

import {
  filterProjectAssets,
  projectAssetFilters,
  imageSourceFilters,
  type AssetView,
  type ProjectAssetItem,
  type FileAssetListItem,
  type AssetFilter,
} from "../projectAssetList";
import type { ImageAssetThumbnailStore } from "../imageAssetThumbnailStore";
import { getVirtualRange } from "../sidebarVirtualRange";
import { copy } from "../copy";
import { checkIcon, gridViewIcon } from "./CoreStudioIcons";
import type { DesktopBridgeApi } from "../../shared/desktopBridgeTypes";
import { previewKindForFile } from "../../shared/projectDocumentAsset";
import { PresentationThumbnail } from "./NativePresentationPage";
import { OpenAlongside } from "./Workspace";
import { SideDock } from "./SideDock";

import "./ImageAssetSidebar.css";

export type ContentTab = "assets" | "generate" | "directories";
interface ImageAssetSidebarProps {
  open: boolean;
  hideToggle?: boolean;
  contentDrawer?: {
    tab: ContentTab;
    onTabChange: (tab: ContentTab) => void;
    directories?: ReactNode;
    generation: ReactNode;
  };
  onOpenChange: (open: boolean) => void;
  records: readonly ProjectAssetItem[];
  onSelectPresentation?: (record: FileAssetListItem) => void;
  selectedFileId?: string | null;
  revealRequest?: { fileId: string; requestId: number } | null;
  presentationBridge?: DesktopBridgeApi;
  onBrowse?: (view: AssetView) => void;
  onStartDrag?: (data: DataTransfer, ids: string[]) => void;
  onEndDrag?: () => void;
  onPreview?: (
    record: ProjectAssetItem,
    items: readonly ProjectAssetItem[],
  ) => void;
  onSelectRecord?: (fileId: string) => void;
  onOpenAlongside?: (
    record: ProjectAssetItem,
    items: readonly ProjectAssetItem[],
  ) => void;
  onVisibleFileIdsChange?: (fileIds: string[]) => void;
  thumbnailProjectPath?: string | null;
  thumbnailStore?: ImageAssetThumbnailStore;
  rootRef?: Ref<HTMLElement>;
}

const IMAGE_ASSET_ROW_HEIGHT = 56;
const IMAGE_ASSET_DEFAULT_VISIBLE_ROWS = 12;
const EMPTY_THUMBNAIL_SNAPSHOT: {
  projectPath: null;
  dataUrls: Readonly<Record<string, string>>;
} = { projectPath: null, dataUrls: {} };
const subscribeToNoopStore = () => () => undefined;
const getEmptyThumbnailSnapshot = () => EMPTY_THUMBNAIL_SNAPSHOT;

export const ImageAssetSidebar = ({
  open,
  hideToggle,
  contentDrawer,
  onOpenChange,
  records,
  selectedFileId,
  revealRequest,
  presentationBridge,
  onBrowse,
  onStartDrag,
  onEndDrag,
  onPreview,
  onSelectRecord,
  onOpenAlongside,
  onSelectPresentation,
  onVisibleFileIdsChange,
  thumbnailProjectPath,
  thumbnailStore,
  rootRef,
}: ImageAssetSidebarProps) => {
  const showingGeneration = Boolean(
    contentDrawer?.generation && contentDrawer.tab === "generate",
  );
  const showingDirectories =
    contentDrawer?.tab === "directories" && !!contentDrawer.directories;
  const assetsVisible = open && !showingGeneration && !showingDirectories;
  const [filter, setFilter] = useState<AssetFilter>("all");
  const [filterMenuOpen, setFilterMenuOpen] = useState(false);
  const [imageSource, setImageSource] = useState<
    "all" | "generated" | "imported"
  >("all");
  const [searchQuery, setSearchQuery] = useState("");
  const filterMenuRef = useRef<HTMLDivElement | null>(null);
  const listRef = useRef<HTMLDivElement | null>(null);
  const revealTargetRef = useRef<HTMLButtonElement | null>(null);
  const revealRequestId = revealRequest?.requestId;
  const thumbnailSnapshot = useSyncExternalStore(
    thumbnailStore?.subscribe ?? subscribeToNoopStore,
    thumbnailStore?.getSnapshot ?? getEmptyThumbnailSnapshot,
  );
  const thumbnailDataUrls =
    thumbnailSnapshot.projectPath === thumbnailProjectPath
      ? thumbnailSnapshot.dataUrls
      : EMPTY_THUMBNAIL_SNAPSHOT.dataUrls;
  const [viewport, setViewport] = useState({
    scrollTop: 0,
    height: IMAGE_ASSET_ROW_HEIGHT * IMAGE_ASSET_DEFAULT_VISIBLE_ROWS,
  });
  const filteredRecords = useMemo(
    () => filterProjectAssets(records, filter, searchQuery, imageSource),
    [records, filter, searchQuery, imageSource],
  );
  const filters: readonly (readonly [AssetFilter, string])[] = contentDrawer
    ? projectAssetFilters
    : [
        ["all", copy.agentUi.imageAssetFilterAll],
        ["generated", copy.agentUi.imageAssetFilterGenerated],
        ["imported", copy.agentUi.imageAssetFilterImported],
      ];
  const searchLabel = contentDrawer
    ? copy.workbench.search
    : copy.agentUi.imageAssetSearch;
  const { startIndex, endIndex } = getVirtualRange({
    itemCount: filteredRecords.length,
    rowHeight: IMAGE_ASSET_ROW_HEIGHT,
    scrollTop: viewport.scrollTop,
    viewportHeight: viewport.height,
  });
  const visibleRecords = useMemo(
    () => filteredRecords.slice(startIndex, endIndex),
    [endIndex, filteredRecords, startIndex],
  );
  const visibleFileIds = useMemo(
    () =>
      visibleRecords.flatMap((record) =>
        "fileId" in record ? [record.fileId] : [],
      ),
    [visibleRecords],
  );

  useLayoutEffect(() => {
    if (assetsVisible && listRef.current) {
      listRef.current.scrollTop = viewport.scrollTop;
    }
  }, [assetsVisible]);

  useLayoutEffect(() => {
    const maxScrollTop = Math.max(
      0,
      filteredRecords.length * IMAGE_ASSET_ROW_HEIGHT - viewport.height,
    );
    if (viewport.scrollTop <= maxScrollTop) {
      return;
    }
    if (listRef.current) {
      listRef.current.scrollTop = maxScrollTop;
    }
    setViewport((current) => ({ ...current, scrollTop: maxScrollTop }));
  }, [filteredRecords.length, viewport.height, viewport.scrollTop]);

  useEffect(() => {
    const list = listRef.current;
    if (!assetsVisible || !list || typeof ResizeObserver === "undefined") {
      return;
    }
    const updateHeight = () => {
      if (list.clientHeight > 0) {
        setViewport((current) => ({
          ...current,
          height: list.clientHeight,
        }));
      }
    };
    updateHeight();
    const observer = new ResizeObserver(updateHeight);
    observer.observe(list);
    return () => observer.disconnect();
  }, [assetsVisible]);

  useEffect(() => {
    if (assetsVisible) {
      onVisibleFileIdsChange?.(visibleFileIds);
    }
  }, [onVisibleFileIdsChange, assetsVisible, visibleFileIds]);

  useEffect(() => {
    if (revealRequestId === undefined || !revealRequest) {
      return;
    }
    const index = filteredRecords.findIndex(
      (record) => "fileId" in record && record.fileId === revealRequest.fileId,
    );
    const list = listRef.current;
    if (index < 0 || !list) {
      return;
    }
    const nextScrollTop = Math.max(
      0,
      index * IMAGE_ASSET_ROW_HEIGHT - viewport.height / 2,
    );
    list.scrollTop = nextScrollTop;
    setViewport((current) => ({ ...current, scrollTop: nextScrollTop }));
  }, [filteredRecords, revealRequest, revealRequestId, viewport.height]);

  useEffect(() => {
    if (revealRequestId === undefined) {
      return;
    }
    revealTargetRef.current?.scrollIntoView?.({
      block: "nearest",
      inline: "nearest",
    });
  }, [revealRequestId, startIndex]);

  const handleListScroll = (event: UIEvent<HTMLDivElement>) => {
    const list = event.currentTarget;
    setViewport({
      scrollTop: list.scrollTop,
      height: list.clientHeight || viewport.height,
    });
  };

  useEffect(() => {
    if (!filterMenuOpen) {
      return;
    }
    const ownerDocument = filterMenuRef.current?.ownerDocument;
    if (!assetsVisible || !ownerDocument) {
      setFilterMenuOpen(false);
      return;
    }
    const handlePointerDown = (event: PointerEvent) => {
      const target = event.target as Node | null;
      if (target && filterMenuRef.current?.contains(target)) {
        return;
      }
      setFilterMenuOpen(false);
    };
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.stopPropagation();
        setFilterMenuOpen(false);
      }
    };
    ownerDocument.addEventListener("pointerdown", handlePointerDown, true);
    ownerDocument.addEventListener("keydown", handleKeyDown, true);
    return () => {
      ownerDocument.removeEventListener("pointerdown", handlePointerDown, true);
      ownerDocument.removeEventListener("keydown", handleKeyDown, true);
    };
  }, [assetsVisible, filterMenuOpen]);

  const activeFilterLabel =
    filters.find(([value]) => value === filter)?.[1] ??
    copy.agentUi.imageAssetFilterAll;

  const tabs: ContentTab[] = ["assets"];
  if (contentDrawer?.directories) tabs.push("directories");
  if (contentDrawer?.generation) tabs.push("generate");
  const hasDrawerTabs = tabs.length > 1;
  const hideHeader = Boolean(contentDrawer) && !hasDrawerTabs;

  return (
    <SideDock
      side={contentDrawer ? "right" : "left"}
      hideToggle={hideToggle}
      hideHeader={hideHeader}
      hideCloseButton={Boolean(contentDrawer)}
      title={
        contentDrawer ? copy.workbench.assets : copy.agentUi.imageAssetsTitle
      }
      headerContent={
        contentDrawer && hasDrawerTabs ? (
          <div
            className="workbench-tabs"
            role="tablist"
            aria-label={copy.workbench.content}
          >
            {tabs.map((tab, index) => (
              <button
                key={tab}
                type="button"
                role="tab"
                aria-selected={contentDrawer.tab === tab}
                tabIndex={contentDrawer.tab === tab ? 0 : -1}
                onClick={() => contentDrawer.onTabChange(tab)}
                onKeyDown={(event) => {
                  if (event.key === "ArrowLeft" || event.key === "ArrowRight") {
                    event.preventDefault();
                    const next =
                      (index +
                        (event.key === "ArrowRight" ? 1 : -1) +
                        tabs.length) %
                      tabs.length;
                    contentDrawer.onTabChange(tabs[next]);
                    event.currentTarget.parentElement
                      ?.querySelectorAll("button")
                      [next]?.focus();
                  }
                }}
              >
                {tab === "directories"
                  ? copy.linked.directories
                  : copy.workbench[tab]}
              </button>
            ))}
          </div>
        ) : undefined
      }
      open={open}
      onOpenChange={onOpenChange}
      rootRef={rootRef}
    >
      {showingDirectories ? (
        contentDrawer.directories
      ) : showingGeneration ? (
        contentDrawer?.generation
      ) : (
        <div className="image-asset-sidebar">
          <div className="image-asset-sidebar__controls">
            <div className="project-asset-search-row">
              <div className="project-asset-search">
                <input
                  type="search"
                  className="image-asset-sidebar__search"
                  aria-label={searchLabel}
                  placeholder={searchLabel}
                  value={searchQuery}
                  onChange={(event) => setSearchQuery(event.target.value)}
                />
              </div>
              {contentDrawer ? (
                <div className="project-asset-filter" ref={filterMenuRef}>
                  <button
                    type="button"
                    className={[
                      "project-asset-filter__trigger",
                      filter !== "all"
                        ? "project-asset-filter__trigger--active"
                        : "",
                    ]
                      .filter(Boolean)
                      .join(" ")}
                    aria-label={`${copy.workbench.type}：${activeFilterLabel}`}
                    aria-haspopup="menu"
                    aria-expanded={filterMenuOpen}
                    title={copy.workbench.type}
                    onClick={() => setFilterMenuOpen((current) => !current)}
                  >
                    <span className="project-asset-filter__label">
                      {activeFilterLabel}
                    </span>
                    <span
                      className="project-asset-filter__chevron"
                      aria-hidden="true"
                    />
                  </button>
                  {filterMenuOpen ? (
                    <div
                      className="project-asset-filter__menu"
                      role="menu"
                      aria-label={copy.workbench.type}
                    >
                      {filters.map(([value, label]) => {
                        const selected = filter === value;
                        return (
                          <button
                            key={value}
                            type="button"
                            role="menuitemradio"
                            aria-checked={selected}
                            className={[
                              "project-asset-filter__option",
                              selected
                                ? "project-asset-filter__option--selected"
                                : "",
                            ]
                              .filter(Boolean)
                              .join(" ")}
                            onClick={() => {
                              setFilter(value);
                              setFilterMenuOpen(false);
                            }}
                          >
                            <span>{label}</span>
                            {selected ? (
                              <span
                                className="project-asset-filter__check"
                                aria-hidden="true"
                              >
                                {checkIcon}
                              </span>
                            ) : null}
                          </button>
                        );
                      })}
                    </div>
                  ) : null}
                </div>
              ) : null}
              {onBrowse ? (
                <button
                  type="button"
                  className="image-asset-sidebar__browse"
                  aria-label={copy.browse.openGrid}
                  title={copy.browse.openGrid}
                  onClick={() =>
                    onBrowse({ filter, query: searchQuery, imageSource })
                  }
                >
                  {gridViewIcon}
                </button>
              ) : null}
            </div>
            {contentDrawer ? (
              filter === "image" ? (
                <div
                  className="image-asset-sidebar__segments"
                  role="group"
                  aria-label={copy.workbench.imageSource}
                >
                  {imageSourceFilters.map(([value, label]) => (
                    <button
                      key={value}
                      type="button"
                      aria-pressed={imageSource === value}
                      onClick={() => setImageSource(value)}
                    >
                      {label}
                    </button>
                  ))}
                </div>
              ) : null
            ) : (
              <div
                className="image-asset-sidebar__segments"
                aria-label={copy.agentUi.imageAssetFilter}
              >
                {filters.map(([value, label]) => (
                  <button
                    key={value}
                    type="button"
                    aria-pressed={filter === value}
                    onClick={() => setFilter(value)}
                  >
                    {label}
                  </button>
                ))}
              </div>
            )}
          </div>
          {filteredRecords.length ? (
            <div
              ref={listRef}
              className="image-asset-sidebar__list"
              aria-label={
                contentDrawer
                  ? copy.workbench.assets
                  : copy.agentUi.imageAssetsList
              }
              onScroll={handleListScroll}
            >
              <div
                className="image-asset-sidebar__virtual-spacer"
                style={{
                  height: filteredRecords.length * IMAGE_ASSET_ROW_HEIGHT,
                }}
              >
                <div
                  className="image-asset-sidebar__virtual-window"
                  style={{
                    transform: `translateY(${
                      startIndex * IMAGE_ASSET_ROW_HEIGHT
                    }px)`,
                  }}
                >
                  {visibleRecords.map((record) => (
                    <div
                      key={record.id}
                      className="workspace-asset-row"
                      data-source-row={record.id}
                    >
                      <button
                        title={[
                          record.title,
                          "asset" in record
                            ? record.asset
                            : record.sourceLabel + " / " + record.fileId,
                          record.timeLabel,
                          ...record.statusLabels,
                        ]
                          .filter(Boolean)
                          .join(" · ")}
                        type="button"
                        className={`image-asset-sidebar__item${
                          record.id === selectedFileId
                            ? " image-asset-sidebar__item--selected"
                            : ""
                        }`}
                        aria-current={
                          record.id === selectedFileId ? "true" : undefined
                        }
                        ref={
                          "fileId" in record &&
                          record.fileId === revealRequest?.fileId
                            ? revealTargetRef
                            : undefined
                        }
                        disabled={
                          !("fileId" in record)
                            ? !onSelectPresentation
                            : !onSelectRecord
                        }
                        draggable={!!onStartDrag}
                        onDragStart={(event) =>
                          onStartDrag?.(event.dataTransfer, [record.id])
                        }
                        onDragEnd={onEndDrag}
                        onKeyDown={(event) => {
                          if (
                            !onPreview ||
                            event.code !== "Space" ||
                            event.repeat
                          )
                            return;
                          event.preventDefault();
                          event.stopPropagation();
                          onPreview(record, filteredRecords);
                        }}
                        onClick={() =>
                          !("fileId" in record)
                            ? onSelectPresentation?.(record)
                            : onSelectRecord?.(record.fileId)
                        }
                      >
                        {!("fileId" in record) &&
                        record.kind === "html" &&
                        presentationBridge &&
                        thumbnailProjectPath ? (
                          <PresentationThumbnail
                            bridge={presentationBridge}
                            project={thumbnailProjectPath}
                            asset={record.asset}
                          />
                        ) : !("fileId" in record) ? (
                          <span
                            className="image-asset-sidebar__thumbnail image-asset-sidebar__file"
                            data-kind={
                              record.kind === "attachment"
                                ? previewKindForFile(record.title)
                                : record.kind
                            }
                            aria-hidden="true"
                          >
                            {record.kind === "markdown"
                              ? "MD"
                              : record.kind === "html"
                              ? "HTML"
                              : record.title
                                  .split(".")
                                  .pop()
                                  ?.slice(0, 5)
                                  .toUpperCase()}
                          </span>
                        ) : thumbnailDataUrls[record.fileId] ||
                          record.thumbnailDataUrl ? (
                          <img
                            src={
                              thumbnailDataUrls[record.fileId] ??
                              record.thumbnailDataUrl ??
                              undefined
                            }
                            alt=""
                            aria-hidden="true"
                            draggable={false}
                            loading="lazy"
                            decoding="async"
                            width={38}
                            height={38}
                          />
                        ) : (
                          <span
                            className="image-asset-sidebar__thumbnail"
                            aria-hidden="true"
                          />
                        )}
                        <span className="image-asset-sidebar__item-body">
                          <span className="image-asset-sidebar__item-heading">
                            <strong title={record.title}>{record.title}</strong>
                            <span className="image-asset-sidebar__badges">
                              {record.statusLabels
                                .filter(
                                  (label) =>
                                    !contentDrawer ||
                                    label !== copy.agentUi.imageAsset.onBoard,
                                )
                                .map((label) => (
                                  <span
                                    key={label}
                                    className="image-asset-sidebar__badge"
                                  >
                                    {label}
                                  </span>
                                ))}
                            </span>
                          </span>
                          <span className="image-asset-sidebar__meta">
                            <span className="image-asset-sidebar__meta-context">
                              {[
                                contentDrawer ? undefined : record.timeLabel,
                                record.sourceLabel,
                                record.providerLabel,
                              ]
                                .filter(Boolean)
                                .join(" · ")}
                            </span>
                            <span className="image-asset-sidebar__meta-size">
                              {record.sizeLabel}
                            </span>
                          </span>
                        </span>
                      </button>
                      {onOpenAlongside &&
                        (record.kind !== "attachment" ||
                          previewKindForFile(record.title) !==
                            "attachment") && (
                          <OpenAlongside
                            onOpen={() =>
                              onOpenAlongside(record, filteredRecords)
                            }
                          />
                        )}
                    </div>
                  ))}
                </div>
              </div>
            </div>
          ) : contentDrawer ? (
            <p className="image-asset-sidebar__empty" role="status">
              {records.length
                ? copy.workbench.noMatches
                : copy.workbench.noAssets}
            </p>
          ) : null}
        </div>
      )}
    </SideDock>
  );
};
