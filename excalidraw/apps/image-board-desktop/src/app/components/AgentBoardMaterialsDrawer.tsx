import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
  type Ref,
} from "react";

import type {
  LinkedDirectorySnapshot,
  LinkedFile,
} from "../../shared/linkedDirectories";
import { sourceName } from "../../shared/linkedDirectories";
import type { ProjectAssetItem } from "../projectAssetList";
import type { ImageAssetThumbnailStore } from "../imageAssetThumbnailStore";
import { copy, formatFileSize } from "../copy";
import { paneExpandIcon, refreshIcon } from "./CoreStudioIcons";
import { SideDock } from "./SideDock";
import "./AgentBoardMaterialsDrawer.css";

interface AgentBoardMaterialsDrawerProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  rootRef?: Ref<HTMLElement>;
  items: readonly ProjectAssetItem[];
  onBoardImageFileIds: ReadonlySet<string>;
  selectedFileId?: string | null;
  selectedElementIds?: Readonly<Record<string, boolean>>;
  thumbnailProjectPath?: string | null;
  thumbnailStore?: ImageAssetThumbnailStore;
  onVisibleFileIdsChange?: (fileIds: string[]) => void;
  onLocateItem: (item: ProjectAssetItem) => void;
  onQuickLookItem?: (item: ProjectAssetItem) => void;
  readLinkedDirectories?: () => Promise<LinkedDirectorySnapshot>;
  onPlaceLinkedFile?: (file: LinkedFile) => Promise<void>;
  refreshKey?: number;
}

const EMPTY_THUMBNAIL_SNAPSHOT: {
  projectPath: null;
  dataUrls: Readonly<Record<string, string>>;
} = { projectPath: null, dataUrls: {} };
const subscribeToNoopStore = () => () => undefined;
const getEmptyThumbnailSnapshot = () => EMPTY_THUMBNAIL_SNAPSHOT;

const isPlaceableKind = (kind: LinkedFile["kind"]) =>
  kind === "image" ||
  kind === "html" ||
  kind === "markdown" ||
  kind === "text";

const badgeForLinkedKind = (kind: LinkedFile["kind"]) => {
  if (kind === "image") return copy.agentBoard.materials.imageBadge;
  if (kind === "html") return copy.agentBoard.materials.htmlBadge;
  if (kind === "markdown" || kind === "text") {
    return copy.agentBoard.materials.markdownBadge;
  }
  return copy.agentBoard.materials.fileBadge;
};

const badgeForCanvasItem = (item: ProjectAssetItem) => {
  if ("fileId" in item) return copy.agentBoard.materials.imageBadge;
  if (item.kind === "html") return copy.agentBoard.materials.htmlBadge;
  if (item.kind === "markdown") return copy.agentBoard.materials.markdownBadge;
  return copy.agentBoard.materials.fileBadge;
};

export const AgentBoardMaterialsDrawer = ({
  open,
  onOpenChange,
  rootRef,
  items,
  onBoardImageFileIds,
  selectedFileId,
  selectedElementIds,
  thumbnailProjectPath,
  thumbnailStore,
  onVisibleFileIdsChange,
  onLocateItem,
  onQuickLookItem,
  readLinkedDirectories,
  onPlaceLinkedFile,
  refreshKey = 0,
}: AgentBoardMaterialsDrawerProps) => {
  const [tab, setTab] = useState<"canvas" | "linked">("canvas");
  const [query, setQuery] = useState("");
  const [linkedSnapshot, setLinkedSnapshot] =
    useState<LinkedDirectorySnapshot | null>(null);
  const [linkedLoading, setLinkedLoading] = useState(false);
  const [linkedError, setLinkedError] = useState<string | null>(null);
  const [placingId, setPlacingId] = useState<string | null>(null);

  const thumbnailSnapshot = useSyncExternalStore(
    thumbnailStore?.subscribe ?? subscribeToNoopStore,
    thumbnailStore?.getSnapshot ?? getEmptyThumbnailSnapshot,
  );
  const thumbnailDataUrls =
    thumbnailSnapshot.projectPath === thumbnailProjectPath
      ? thumbnailSnapshot.dataUrls
      : EMPTY_THUMBNAIL_SNAPSHOT.dataUrls;

  // Strictly 1:1 with live elements currently on the canvas.
  const onBoardItems = useMemo(
    () =>
      items.filter((item) =>
        "fileId" in item
          ? onBoardImageFileIds.has(item.fileId)
          : item.elementIds.length > 0,
      ),
    [items, onBoardImageFileIds],
  );

  const normalizedQuery = query.trim().toLocaleLowerCase();

  const filteredCanvasItems = useMemo(() => {
    if (!normalizedQuery) return onBoardItems;
    return onBoardItems.filter((item) =>
      item.searchText.includes(normalizedQuery),
    );
  }, [normalizedQuery, onBoardItems]);

  const [loadedCanvasLimit, setLoadedCanvasLimit] = useState(40);
  const linkedRequestSeqRef = useRef(0);
  const lastLinkedRefreshKeyRef = useRef(0);
  const hasLoadedLinkedRef = useRef(false);
  const lastLinkedReaderRef = useRef(readLinkedDirectories);
  const prevOpenRef = useRef(false);
  const prevTabRef = useRef(tab);
  const mountedRef = useRef(true);
  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  useEffect(() => {
    setLoadedCanvasLimit(40);
  }, [normalizedQuery]);

  const visibleImageFileIds = useMemo(
    () =>
      filteredCanvasItems
        .filter(
          (item): item is Extract<ProjectAssetItem, { fileId: string }> =>
            "fileId" in item,
        )
        .slice(0, loadedCanvasLimit)
        .map((item) => item.fileId),
    [filteredCanvasItems, loadedCanvasLimit],
  );

  useEffect(() => {
    if (open && tab === "canvas" && visibleImageFileIds.length > 0) {
      onVisibleFileIdsChange?.(visibleImageFileIds);
    }
  }, [onVisibleFileIdsChange, open, tab, visibleImageFileIds]);

  const loadLinkedDirectories = useCallback(async () => {
    if (!readLinkedDirectories) return;
    hasLoadedLinkedRef.current = true;
    const seq = ++linkedRequestSeqRef.current;
    setLinkedLoading(true);
    setLinkedError(null);
    try {
      const snapshot = await readLinkedDirectories();
      if (!mountedRef.current || seq !== linkedRequestSeqRef.current) return;
      setLinkedSnapshot(snapshot);
    } catch (error) {
      if (!mountedRef.current || seq !== linkedRequestSeqRef.current) return;
      setLinkedError(
        error instanceof Error && error.message
          ? error.message
          : copy.agentBoard.materials.loadError,
      );
    } finally {
      if (mountedRef.current && seq === linkedRequestSeqRef.current) {
        setLinkedLoading(false);
      }
    }
  }, [readLinkedDirectories]);

  useEffect(() => {
    const readerChanged = lastLinkedReaderRef.current !== readLinkedDirectories;
    if (readerChanged) {
      lastLinkedReaderRef.current = readLinkedDirectories;
      hasLoadedLinkedRef.current = false;
    }
    const wasOpen = prevOpenRef.current;
    const wasTab = prevTabRef.current;
    prevOpenRef.current = open;
    prevTabRef.current = tab;

    if (!open || !readLinkedDirectories) return;
    const refreshAdvanced = refreshKey > lastLinkedRefreshKeyRef.current;
    const enteredLinkedTab =
      tab === "linked" && (wasTab !== "linked" || !wasOpen);
    if (
      !hasLoadedLinkedRef.current ||
      enteredLinkedTab ||
      refreshAdvanced
    ) {
      if (refreshAdvanced) {
        lastLinkedRefreshKeyRef.current = refreshKey;
      }
      void loadLinkedDirectories();
    }
  }, [loadLinkedDirectories, open, readLinkedDirectories, refreshKey, tab]);

  // Silently refresh linked folders when the user switches back from another window.
  useEffect(() => {
    if (!open || tab !== "linked" || !readLinkedDirectories) return;
    const handleFocus = () => {
      void loadLinkedDirectories();
    };
    window.addEventListener("focus", handleFocus);
    return () => window.removeEventListener("focus", handleFocus);
  }, [loadLinkedDirectories, open, readLinkedDirectories, tab]);

  const linkedGroups = useMemo(() => {
    const roots = (linkedSnapshot?.roots ?? []).filter((root) => root.linked);
    const files = (linkedSnapshot?.files ?? []).filter(
      (file) => file.listed && file.status === "ready",
    );
    return roots.map((root) => {
      const matching = files.filter((file) => {
        if (file.rootId !== root.id) return false;
        if (!normalizedQuery) return true;
        return (
          file.relative.toLocaleLowerCase().includes(normalizedQuery) ||
          root.name.toLocaleLowerCase().includes(normalizedQuery)
        );
      });
      return { root, files: matching };
    });
  }, [linkedSnapshot, normalizedQuery]);

  const linkedRootCount = (linkedSnapshot?.roots ?? []).filter(
    (root) => root.linked,
  ).length;

  const handlePlace = async (file: LinkedFile) => {
    if (!onPlaceLinkedFile || placingId) return;
    setPlacingId(file.id);
    setLinkedError(null);
    try {
      await onPlaceLinkedFile(file);
    } catch (error) {
      setLinkedError(
        error instanceof Error && error.message
          ? error.message
          : copy.agentBoard.materials.loadError,
      );
    } finally {
      setPlacingId(null);
    }
  };

  return (
    <SideDock
      side="left"
      title={copy.agentBoard.materials.title}
      open={open}
      onOpenChange={onOpenChange}
      rootRef={rootRef}
    >
      <div className="agent-board-materials">
        <div className="agent-board-materials__controls">
          <div
            className="agent-board-materials__tabs"
            role="tablist"
            aria-label={copy.agentBoard.materials.title}
          >
            <button
              type="button"
              role="tab"
              aria-selected={tab === "canvas"}
              onClick={() => setTab("canvas")}
            >
              <span>{copy.agentBoard.materials.canvasTab}</span>
              <span className="agent-board-materials__tab-count">
                {onBoardItems.length}
              </span>
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={tab === "linked"}
              onClick={() => setTab("linked")}
            >
              <span>{copy.agentBoard.materials.linkedTab}</span>
              {linkedRootCount > 0 ? (
                <span className="agent-board-materials__tab-count">
                  {linkedRootCount}
                </span>
              ) : null}
            </button>
          </div>
          <div className="agent-board-materials__search-row">
            <input
              type="search"
              className="agent-board-materials__search"
              aria-label={copy.agentBoard.materials.searchPlaceholder}
              placeholder={copy.agentBoard.materials.searchPlaceholder}
              value={query}
              onChange={(event) => setQuery(event.target.value)}
            />
            {tab === "linked" && readLinkedDirectories ? (
              <button
                type="button"
                className="agent-board-materials__refresh"
                aria-label={copy.agentBoard.materials.refresh}
                title={copy.agentBoard.materials.refresh}
                disabled={linkedLoading}
                onClick={() => void loadLinkedDirectories()}
              >
                {refreshIcon}
              </button>
            ) : null}
          </div>
        </div>

        <div
          className="agent-board-materials__list"
          role="tabpanel"
          onScroll={(event) => {
            if (tab !== "canvas") return;
            const el = event.currentTarget;
            if (
              el.scrollHeight - el.scrollTop - el.clientHeight < 240 &&
              loadedCanvasLimit < filteredCanvasItems.length
            ) {
              setLoadedCanvasLimit((current) =>
                Math.min(filteredCanvasItems.length, current + 40),
              );
            }
          }}
        >
          {tab === "canvas" ? (
            filteredCanvasItems.length > 0 ? (
              filteredCanvasItems.map((item) => {
                const isImage = "fileId" in item;
                const isSelected = isImage
                  ? item.fileId === selectedFileId
                  : item.elementIds.some((id) => selectedElementIds?.[id]);
                const thumbUrl = isImage
                  ? thumbnailDataUrls[item.fileId] ??
                    item.thumbnailDataUrl ??
                    null
                  : null;
                const canQuickLook =
                  Boolean(onQuickLookItem) &&
                  (isImage || item.kind === "html" || item.kind === "markdown");
                return (
                  <div
                    key={item.id}
                    className={`agent-board-materials__row-wrap${
                      isSelected
                        ? " agent-board-materials__row-wrap--selected"
                        : ""
                    }`}
                  >
                    <button
                      type="button"
                      className="agent-board-materials__row"
                      aria-current={isSelected ? "true" : undefined}
                      title={`${item.title} · ${copy.agentBoard.materials.locate}`}
                      onClick={() => onLocateItem(item)}
                    >
                      <span className="agent-board-materials__thumb">
                        {thumbUrl ? (
                          <img
                            src={thumbUrl}
                            alt=""
                            aria-hidden="true"
                            draggable={false}
                            loading="lazy"
                            decoding="async"
                          />
                        ) : (
                          badgeForCanvasItem(item)
                        )}
                      </span>
                      <span className="agent-board-materials__body">
                        <span className="agent-board-materials__name">
                          {item.title}
                        </span>
                        <span className="agent-board-materials__meta">
                          {[item.sourceLabel, item.sizeLabel, item.timeLabel]
                            .filter(Boolean)
                            .join(" · ")}
                        </span>
                      </span>
                    </button>
                    {canQuickLook ? (
                      <button
                        type="button"
                        className="agent-board-materials__quicklook"
                        aria-label={`${copy.agentBoard.materials.quickLook}: ${item.title}`}
                        title={copy.agentBoard.materials.quickLook}
                        onClick={() => onQuickLookItem?.(item)}
                      >
                        {paneExpandIcon}
                      </button>
                    ) : null}
                  </div>
                );
              })
            ) : (
              <div className="agent-board-materials__empty">
                {normalizedQuery
                  ? copy.agentBoard.materials.emptyCanvasFiltered
                  : copy.agentBoard.materials.emptyCanvas}
              </div>
            )
          ) : (
            <>
              {linkedError ? (
                <div className="agent-board-materials__error" role="alert">
                  {linkedError}
                </div>
              ) : null}
              {linkedGroups.length > 0 ? (
                linkedGroups.map(({ root, files }) => (
                  <div key={root.id} className="agent-board-materials__group">
                    <div className="agent-board-materials__group-header">
                      <span
                        className="agent-board-materials__group-name"
                        title={root.name}
                      >
                        {root.name}
                      </span>
                      <span>{files.length}</span>
                    </div>
                    {files.length > 0 ? (
                      files.map((file) => {
                        const fileName = sourceName(file);
                        const placeable =
                          isPlaceableKind(file.kind) &&
                          Boolean(onPlaceLinkedFile);
                        const isPlacing = placingId === file.id;
                        return (
                          <div
                            key={file.id}
                            className="agent-board-materials__linked-row"
                          >
                            <span className="agent-board-materials__linked-badge">
                              {badgeForLinkedKind(file.kind)}
                            </span>
                            <span className="agent-board-materials__body">
                              <span
                                className="agent-board-materials__name"
                                title={file.relative}
                              >
                                {fileName}
                              </span>
                              <span className="agent-board-materials__meta">
                                {formatFileSize(file.size)}
                              </span>
                            </span>
                            <button
                              type="button"
                              className="agent-board-materials__action"
                              disabled={!placeable || placingId !== null}
                              onClick={() => void handlePlace(file)}
                            >
                              {isPlacing
                                ? copy.agentBoard.materials.placing
                                : placeable
                                ? copy.agentBoard.materials.placeAction
                                : copy.agentBoard.materials.unsupportedType}
                            </button>
                          </div>
                        );
                      })
                    ) : (
                      <div className="agent-board-materials__empty">
                        {copy.agentBoard.materials.emptyLinkedFiles}
                      </div>
                    )}
                  </div>
                ))
              ) : (
                <div className="agent-board-materials__empty">
                  <div>{copy.agentBoard.materials.emptyLinked}</div>
                  <div className="agent-board-materials__empty-hint">
                    {copy.agentBoard.materials.emptyLinkedHint}
                  </div>
                </div>
              )}
            </>
          )}
        </div>
      </div>
    </SideDock>
  );
};
