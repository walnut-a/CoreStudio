import React, {
  Suspense,
  lazy,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import type { KernelHttpClient } from "../client/kernelClient";
import type {
  ImageRecord,
  ImageRecordMap,
  LinkedDirectorySnapshot,
  LinkedFileEntry,
} from "../client/types";
import {
  addToCanvasIcon,
  browseNextIcon,
  browsePreviousIcon,
  browseUpIcon,
  checkIcon,
  closeIcon,
  fileIcon,
  gridViewIcon,
  openAlongsideIcon,
  playIcon,
  plusIcon,
  projectFolderIcon,
  quickLookIcon,
  toolImageIcon,
  toolTextIcon,
} from "../ui/CoreStudioIcons";
import { DesktopButton } from "../ui/DesktopButton";
import { WorkspacePanel, useWorkspace } from "../ui/Workspace";
import { copy } from "../ui/copy";
import type { GridPane } from "../ui/workspaceState";
import { AssetThumb } from "./AssetThumb";
import {
  adjacentTile,
  buildBrowseLayout,
  getBrowseWindow,
} from "./browseLayout";
import { MaterialsHeader, type MaterialSource } from "./MaterialsHeader";
import "./MaterialsBrowser.css";
import "./ImageBrowseView.css";

const LazyImageDetailStage = lazy(async () => {
  const mod = await import("./SplitPaneViewer");
  return { default: mod.ImageDetailStage };
});

export interface CanvasMaterialItem {
  id: string;
  elementId: string;
  fileId?: string;
  assetRef?: string;
  markdown?: string;
  kind: "image" | "html" | "markdown";
  sourceType?: "generated" | "imported";
  title: string;
  meta: string;
  revision?: string;
  aspectRatio?: number;
}

export interface MaterialsBrowserProps {
  pane: GridPane;
  client: KernelHttpClient;
  projectId: string;
  isDesktop: boolean;
  navigationToggle?: React.ReactNode;
  canvasItems: CanvasMaterialItem[];
  imageRecords?: ImageRecordMap;
  projectPath?: string;
  selectedIds: string[];
  linked: LinkedDirectorySnapshot;
  onLocateCanvasItem: (item: CanvasMaterialItem) => void;
  onLocateFileId?: (fileId: string) => void;
  onSplitCanvasItems: (items: CanvasMaterialItem[]) => void;
  onQuickLookCanvasItem: (item: CanvasMaterialItem) => void;
  onLinkDirectory: () => void;
  onLinkFolderPath: (folderPath: string) => void;
  onUnlinkDirectory: (rootId: string) => void;
  onRefreshLinked: () => void;
  onPlaceLinkedFiles: (files: LinkedFileEntry[]) => void;
  onSplitLinkedFiles: (files: LinkedFileEntry[]) => void;
  onQuickLookLinkedFile: (file: LinkedFileEntry) => void;
  onManageLinked: () => void;
  onCopyText?: (text: string, label: string) => void;
  onRevealPath?: (fullPath: string) => void;
  onReuseGeneration?: (record: ImageRecord) => void;
}

type AssetKindFilter = "all" | "image" | "html" | "markdown";
type ImageOriginFilter = "all" | "generated" | "imported";
type LinkedSortMode = "time" | "name";

export const MaterialsBrowser: React.FC<MaterialsBrowserProps> = ({
  pane,
  client,
  projectId,
  isDesktop,
  navigationToggle,
  canvasItems,
  imageRecords,
  projectPath,
  selectedIds,
  linked,
  onLocateCanvasItem,
  onLocateFileId,
  onSplitCanvasItems,
  onQuickLookCanvasItem,
  onLinkDirectory,
  onLinkFolderPath,
  onRefreshLinked,
  onPlaceLinkedFiles,
  onSplitLinkedFiles,
  onQuickLookLinkedFile,
  onManageLinked,
  onCopyText,
  onRevealPath,
  onReuseGeneration,
}) => {
  const workspace = useWorkspace()!;
  const [source, setSource] = useState<string>("project");
  const [query, setQuery] = useState("");
  const [kindFilter, setKindFilter] = useState<AssetKindFilter>("all");
  const [imageOrigin, setImageOrigin] = useState<ImageOriginFilter>("all");
  const [linkedKindFilter, setLinkedKindFilter] = useState<string>("all");
  const [linkedSort, setLinkedSort] = useState<LinkedSortMode>("time");
  const [subDir, setSubDir] = useState<string>("");
  const [dragOver, setDragOver] = useState(false);
  const [chosenIds, setChosenIds] = useState<string[]>([]);
  const [detailTarget, setDetailTarget] = useState<
    | { source: "canvas"; item: CanvasMaterialItem }
    | { source: "linked"; file: LinkedFileEntry }
    | null
  >(null);
  const anchorRef = useRef<string | null>(null);
  const galleryScrollRef = useRef<HTMLDivElement | null>(null);
  const [galleryViewport, setGalleryViewport] = useState({
    width: 600,
    height: 600,
    scrollTop: 0,
  });

  const isLocal = source === "project";
  const isList = !pane.gallery;

  // Close in-pane gallery detail when switching back to List mode or changing source
  useEffect(() => {
    if (isList) setDetailTarget(null);
  }, [isList, source]);

  // Measure authentic v1 Gallery container width/height for justified horizontal rows
  useLayoutEffect(() => {
    if (isList) return;
    const el = galleryScrollRef.current;
    if (!el) return;
    const measure = () => {
      const style = window.getComputedStyle(el);
      const padX =
        (parseFloat(style.paddingLeft) || 0) +
        (parseFloat(style.paddingRight) || 0);
      const w = Math.max(180, el.clientWidth - padX);
      const h = Math.max(200, el.clientHeight);
      setGalleryViewport((prev) =>
        Math.abs(prev.width - w) < 1 && Math.abs(prev.height - h) < 1
          ? prev
          : { ...prev, width: w, height: h },
      );
    };
    measure();
    if (typeof ResizeObserver === "undefined") return;
    const obs = new ResizeObserver(measure);
    obs.observe(el);
    return () => obs.disconnect();
  }, [isList, source]);
  const activeRoots = useMemo(
    () => linked.roots.filter((r) => r.linked),
    [linked.roots],
  );

  const sources = useMemo<MaterialSource[]>(() => {
    const out: MaterialSource[] = [
      { id: "project", label: `${copy.workspace.project} (${canvasItems.length})` },
      { id: "all", label: `${copy.linked.all} (${linked.files.length})` },
      { id: "recent", label: copy.linked.recent },
      ...activeRoots.map((r) => ({
        id: r.id,
        label: `${r.name} (${r.fileCount})`,
        path: r.path,
      })),
    ];
    return out;
  }, [activeRoots, canvasItems.length, linked.files.length]);

  const q = query.trim().toLocaleLowerCase();

  const filteredCanvas = useMemo(() => {
    return canvasItems.filter((item) => {
      if (kindFilter !== "all" && item.kind !== kindFilter) return false;
      if (
        kindFilter === "image" &&
        imageOrigin !== "all" &&
        item.sourceType !== imageOrigin
      ) {
        return false;
      }
      if (q && !item.title.toLocaleLowerCase().includes(q)) return false;
      return true;
    });
  }, [canvasItems, imageOrigin, kindFilter, q]);

  const scopedLinkedFiles = useMemo(() => {
    let files = linked.files;
    if (source !== "all" && source !== "recent") {
      files = files.filter((f) => f.rootId === source);
    }
    if (linkedKindFilter !== "all") {
      files = files.filter((f) => f.kind === linkedKindFilter);
    }
    if (q) {
      files = files.filter(
        (f) =>
          f.name.toLocaleLowerCase().includes(q) ||
          f.relative.toLocaleLowerCase().includes(q),
      );
    }
    const sorted = [...files];
    if (source === "recent" || linkedSort === "time") {
      sorted.sort((a, b) => (b.modifiedAt || 0) - (a.modifiedAt || 0));
    } else {
      sorted.sort((a, b) => a.name.localeCompare(b.name));
    }
    return sorted;
  }, [linked.files, linkedKindFilter, linkedSort, q, source]);

  const { folders, directFiles } = useMemo(() => {
    if (isLocal || source === "all" || source === "recent" || q) {
      return { folders: [] as string[], directFiles: scopedLinkedFiles };
    }
    const prefix = subDir ? `${subDir}/` : "";
    const folderSet = new Set<string>();
    const filesHere: LinkedFileEntry[] = [];
    for (const f of scopedLinkedFiles) {
      const rel = f.relative.replace(/\\/g, "/");
      if (prefix && !rel.startsWith(prefix)) continue;
      const rest = prefix ? rel.slice(prefix.length) : rel;
      const slash = rest.indexOf("/");
      if (slash >= 0) {
        folderSet.add(rest.slice(0, slash));
      } else {
        filesHere.push(f);
      }
    }
    return {
      folders: Array.from(folderSet).sort((a, b) => a.localeCompare(b)),
      directFiles: filesHere,
    };
  }, [isLocal, q, scopedLinkedFiles, source, subDir]);

  const filteredActive = isLocal
    ? kindFilter !== "all" || imageOrigin !== "all"
    : linkedKindFilter !== "all" || linkedSort !== "time";

  const chooseSource = (next: string) => {
    setSource(next);
    setSubDir("");
    setChosenIds([]);
    anchorRef.current = null;
    if (next !== "project") onRefreshLinked();
  };

  const applySelection = (
    allIds: string[],
    id: string,
    e: React.MouseEvent,
  ): boolean => {
    if (!e.metaKey && !e.ctrlKey && !e.shiftKey) {
      setChosenIds([]);
      anchorRef.current = id;
      return false;
    }
    e.preventDefault();
    if (e.shiftKey && anchorRef.current) {
      const a = allIds.indexOf(anchorRef.current);
      const b = allIds.indexOf(id);
      if (a >= 0 && b >= 0) {
        const [lo, hi] = a <= b ? [a, b] : [b, a];
        setChosenIds(allIds.slice(lo, hi + 1));
        return true;
      }
    }
    setChosenIds((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id],
    );
    anchorRef.current = id;
    return true;
  };

  const handleDrop = (e: React.DragEvent) => {
    e.preventDefault();
    setDragOver(false);
    if (!isDesktop) return;
    const files = Array.from(e.dataTransfer.files);
    for (const file of files) {
      const filePath = (file as File & { path?: string }).path;
      if (filePath) onLinkFolderPath(filePath);
    }
  };

  const chosenCanvasItems = useMemo(
    () => filteredCanvas.filter((i) => chosenIds.includes(i.id)),
    [chosenIds, filteredCanvas],
  );
  const chosenLinkedFiles = useMemo(
    () => directFiles.filter((f) => chosenIds.includes(f.id)),
    [chosenIds, directFiles],
  );
  const activeChosenCount = isLocal
    ? chosenCanvasItems.length
    : chosenLinkedFiles.length;

  useEffect(() => {
    if (!detailTarget) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.isComposing || e.defaultPrevented) return;
      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === "INPUT" ||
          target.tagName === "TEXTAREA" ||
          target.isContentEditable)
      ) {
        return;
      }
      if (e.key === "Escape") {
        e.preventDefault();
        e.stopPropagation();
        setDetailTarget(null);
        return;
      }
      if (e.key === "ArrowLeft" || e.key === "ArrowRight") {
        const delta = e.key === "ArrowLeft" ? -1 : 1;
        if (detailTarget.source === "canvas") {
          const imgs = filteredCanvas.filter(
            (i) => i.kind === "image" && Boolean(i.fileId),
          );
          const idx = imgs.findIndex((i) => i.id === detailTarget.item.id);
          const next = idx + delta;
          if (idx >= 0 && next >= 0 && next < imgs.length) {
            e.preventDefault();
            e.stopPropagation();
            setDetailTarget({ source: "canvas", item: imgs[next]! });
          }
        } else {
          const imgs = directFiles.filter((f) => f.kind === "image");
          const idx = imgs.findIndex((f) => f.id === detailTarget.file.id);
          const next = idx + delta;
          if (idx >= 0 && next >= 0 && next < imgs.length) {
            e.preventDefault();
            e.stopPropagation();
            setDetailTarget({ source: "linked", file: imgs[next]! });
          }
        }
      }
    };
    window.addEventListener("keydown", onKeyDown, true);
    return () => window.removeEventListener("keydown", onKeyDown, true);
  }, [detailTarget, directFiles, filteredCanvas]);

  const headerNode = (
    <>
      {navigationToggle}
      <MaterialsHeader
      sources={sources}
      source={source}
      choose={chooseSource}
      manage={isDesktop ? onManageLinked : undefined}
      query={query}
      search={setQuery}
      filtered={filteredActive}
      list={isList}
      toggle={() => workspace.dispatch({ type: "toggleView" })}
      filters={(dismiss) =>
        isLocal ? (
          <>
            {(
              [
                ["all", "全部素材", gridViewIcon],
                ["image", "图片", toolImageIcon],
                ["html", "HTML 演示", playIcon],
                ["markdown", "Markdown 笔记", toolTextIcon],
              ] as const
            ).map(([val, label, icon]) => (
              <button
                key={val}
                type="button"
                aria-pressed={kindFilter === val}
                onClick={() => {
                  setKindFilter(val);
                  if (val !== "image") {
                    setImageOrigin("all");
                    dismiss();
                  }
                }}
              >
                {icon}
                <span>{label}</span>
                {kindFilter === val && checkIcon}
              </button>
            ))}
            {kindFilter === "image" && (
              <label>
                {copy.workbench.imageSource}
                <select
                  value={imageOrigin}
                  onChange={(e) =>
                    setImageOrigin(e.currentTarget.value as ImageOriginFilter)
                  }
                >
                  <option value="all">全部来源</option>
                  <option value="generated">AI 生成</option>
                  <option value="imported">本地导入</option>
                </select>
              </label>
            )}
          </>
        ) : (
          <>
            <label>
              {copy.linked.type}
              <select
                value={linkedKindFilter}
                onChange={(e) => setLinkedKindFilter(e.currentTarget.value)}
              >
                <option value="all">{copy.linked.allTypes}</option>
                <option value="image">图片</option>
                <option value="html">HTML</option>
                <option value="markdown">Markdown</option>
                <option value="text">文本</option>
              </select>
            </label>
            <label>
              {copy.linked.sort}
              <select
                value={linkedSort}
                onChange={(e) =>
                  setLinkedSort(e.currentTarget.value as LinkedSortMode)
                }
              >
                <option value="time">{copy.linked.time}</option>
                <option value="name">{copy.linked.name}</option>
              </select>
            </label>
          </>
        )
      }
    />
    </>
  );

  const galleryRatios = useMemo(() => {
    if (isList) return [];
    if (isLocal) {
      return filteredCanvas.map((item) =>
        item.kind === "image" ? item.aspectRatio ?? 1 : 4 / 3,
      );
    }
    return [
      ...folders.map(() => 4 / 3),
      ...directFiles.map(() => 4 / 3),
    ];
  }, [directFiles, filteredCanvas, folders, isList, isLocal]);

  const galleryLayout = useMemo(
    () =>
      isList
        ? null
        : buildBrowseLayout(galleryRatios, galleryViewport.width),
    [galleryRatios, galleryViewport.width, isList],
  );

  const galleryWindow = useMemo(
    () =>
      galleryLayout
        ? getBrowseWindow(
            galleryLayout,
            galleryViewport.height,
            galleryViewport.scrollTop,
          )
        : { start: 0, end: 0 },
    [galleryLayout, galleryViewport.height, galleryViewport.scrollTop],
  );

  const breadcrumbs = subDir ? subDir.split("/") : [];
  const canvasIdList = filteredCanvas.map((i) => i.id);
  const linkedIdList = directFiles.map((f) => f.id);

  return (
    <WorkspacePanel pane={pane} label={copy.workspace.assets} actions={headerNode}>
      <div
        className="linked-browser v2-materials-browser"
        data-drop={dragOver || undefined}
        onDragOver={(e) => {
          if (isDesktop && e.dataTransfer.types.includes("Files")) {
            e.preventDefault();
            setDragOver(true);
          }
        }}
        onDragLeave={() => setDragOver(false)}
        onDrop={handleDrop}
      >
        {!isLocal && breadcrumbs.length > 0 && (
          <div className="v2-breadcrumbs">
            <button type="button" onClick={() => setSubDir("")}>
              根目录
            </button>
            {breadcrumbs.map((seg, idx) => {
              const target = breadcrumbs.slice(0, idx + 1).join("/");
              return (
                <React.Fragment key={target}>
                  <span className="v2-breadcrumbs__sep">/</span>
                  <button type="button" onClick={() => setSubDir(target)}>
                    {seg}
                  </button>
                </React.Fragment>
              );
            })}
          </div>
        )}

        {!isList && galleryLayout ? (
          <div
            ref={galleryScrollRef}
            className="image-browse-grid v2-gallery-wall"
            onScroll={(e) => {
              const top = e.currentTarget.scrollTop;
              setGalleryViewport((prev) =>
                Math.abs(prev.scrollTop - top) < 2 ? prev : { ...prev, scrollTop: top },
              );
            }}
            onKeyDown={(e) => {
              if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "a") {
                if ((e.target as HTMLElement)?.closest("input,textarea,select")) return;
                e.preventDefault();
                setChosenIds(isLocal ? canvasIdList : linkedIdList);
                return;
              }
              if (e.key === "Escape" && chosenIds.length > 0) {
                e.preventDefault();
                setChosenIds([]);
                return;
              }
              if (
                ["ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight", "Home", "End"].includes(
                  e.key,
                )
              ) {
                const active = document.activeElement as HTMLElement | null;
                const idxAttr = active?.dataset?.galleryIndex;
                if (idxAttr == null) return;
                const nextIdx = adjacentTile(galleryLayout, Number(idxAttr), e.key);
                if (nextIdx >= 0) {
                  e.preventDefault();
                  const tile = galleryLayout.tiles[nextIdx];
                  if (tile && galleryScrollRef.current) {
                    const top = galleryScrollRef.current.scrollTop;
                    const vh = galleryScrollRef.current.clientHeight;
                    if (tile.top < top) galleryScrollRef.current.scrollTop = tile.top;
                    else if (tile.top + tile.height > top + vh) {
                      galleryScrollRef.current.scrollTop = tile.top + tile.height - vh + 24;
                    }
                  }
                  requestAnimationFrame(() => {
                    galleryScrollRef.current
                      ?.querySelector<HTMLElement>(`[data-gallery-index="${nextIdx}"]`)
                      ?.focus({ preventScroll: true });
                  });
                }
              }
            }}
          >
            {isLocal && filteredCanvas.length === 0 ? (
              <div className="v2-materials-empty">
                {fileIcon}
                <p>
                  {q || filteredActive
                    ? "没有匹配的画布素材"
                    : "画布暂无图片或卡片，拖入图片或按 ⌘G 开始生图"}
                </p>
              </div>
            ) : !isLocal && folders.length === 0 && directFiles.length === 0 ? (
              <div className="v2-materials-empty">
                {projectFolderIcon}
                <p>
                  {activeRoots.length === 0
                    ? "尚未关联本地目录，拖入文件夹或点击右上角菜单添加。"
                    : "当前目录没有可展示的文件。"}
                </p>
              </div>
            ) : (
              <div
                className="image-browse-grid__items"
                style={{ height: `${galleryLayout.totalHeight}px` }}
              >
                {isLocal
                  ? filteredCanvas
                      .slice(galleryWindow.start, galleryWindow.end)
                      .map((item, offset) => {
                        const idx = galleryWindow.start + offset;
                        const box = galleryLayout.tiles[idx];
                        if (!box) return null;
                        const isSel =
                          selectedIds.includes(item.elementId) ||
                          chosenIds.includes(item.id);
                        return (
                          <div
                            key={item.id}
                            data-source-row="true"
                            data-gallery-index={idx}
                            role="option"
                            aria-selected={isSel}
                            tabIndex={0}
                            title={item.title}
                            className={`image-browse-tile v2-gallery-photo ${
                              isSel ? "is-selected" : ""
                            }`}
                            style={{
                              left: `${box.left}px`,
                              top: `${box.top}px`,
                              width: `${box.width}px`,
                              height: `${box.height}px`,
                            }}
                            onClick={(e) => {
                              if (!applySelection(canvasIdList, item.id, e)) {
                                if (item.kind === "image" && item.fileId) {
                                  setDetailTarget({ source: "canvas", item });
                                } else {
                                  onQuickLookCanvasItem(item);
                                }
                              }
                            }}
                            onDoubleClick={() => onQuickLookCanvasItem(item)}
                            onKeyDown={(e) => {
                              if (e.key === " ") {
                                e.preventDefault();
                                onQuickLookCanvasItem(item);
                              } else if (e.key === "Enter") {
                                e.preventDefault();
                                if (item.kind === "image" && item.fileId) {
                                  setDetailTarget({ source: "canvas", item });
                                } else {
                                  onQuickLookCanvasItem(item);
                                }
                              }
                            }}
                          >
                            <span className="image-browse-tile__image">
                              {item.kind === "image" && item.fileId ? (
                                <AssetThumb
                                  client={client}
                                  projectId={projectId}
                                  fileId={item.fileId}
                                  source="canvas"
                                  revision={item.revision}
                                  alt={item.title}
                                />
                              ) : (
                                <div
                                  className={`v2-thumb v2-thumb--kind v2-thumb--${item.kind}`}
                                >
                                  <span>
                                    {item.kind === "html" ? "HTML" : "MD"}
                                  </span>
                                  <small>{item.title}</small>
                                </div>
                              )}
                            </span>
                            <div
                              className="v2-gallery-photo__actions"
                              onClick={(e) => e.stopPropagation()}
                            >
                              <button
                                type="button"
                                className="v2-row-icon-btn"
                                title={copy.workspace.add}
                                aria-label={copy.workspace.add}
                                onClick={() => onSplitCanvasItems([item])}
                              >
                                {openAlongsideIcon}
                              </button>
                            </div>
                          </div>
                        );
                      })
                  : (() => {
                      const combined = [
                        ...folders.map((folder) => ({
                          kind: "folder" as const,
                          folder,
                        })),
                        ...directFiles.map((file) => ({
                          kind: "file" as const,
                          file,
                        })),
                      ];
                      return combined
                        .slice(galleryWindow.start, galleryWindow.end)
                        .map((entry, offset) => {
                          const idx = galleryWindow.start + offset;
                          const box = galleryLayout.tiles[idx];
                          if (!box) return null;
                          if (entry.kind === "folder") {
                            const folder = entry.folder;
                            return (
                              <div
                                key={`folder:${folder}`}
                                data-source-row="true"
                                data-gallery-index={idx}
                                role="button"
                                tabIndex={0}
                                className="image-browse-tile v2-gallery-folder"
                                style={{
                                  left: `${box.left}px`,
                                  top: `${box.top}px`,
                                  width: `${box.width}px`,
                                  height: `${box.height}px`,
                                }}
                                onClick={() =>
                                  setSubDir(subDir ? `${subDir}/${folder}` : folder)
                                }
                              >
                                {projectFolderIcon}
                                <span>{folder}</span>
                              </div>
                            );
                          }
                          const f = entry.file;
                          const isSel = chosenIds.includes(f.id);
                          return (
                            <div
                              key={f.id}
                              data-source-row="true"
                              data-gallery-index={idx}
                              role="option"
                              aria-selected={isSel}
                              tabIndex={0}
                              title={f.name}
                              draggable
                              onDragStart={(e) => {
                                e.dataTransfer.setData(
                                  "application/x-corestudio-linked-file",
                                  f.id,
                                );
                                e.dataTransfer.effectAllowed = "copy";
                              }}
                              className={`image-browse-tile v2-gallery-photo ${
                                isSel ? "is-selected" : ""
                              }`}
                              style={{
                                left: `${box.left}px`,
                                top: `${box.top}px`,
                                width: `${box.width}px`,
                                height: `${box.height}px`,
                              }}
                              onClick={(e) => {
                                if (!applySelection(linkedIdList, f.id, e)) {
                                  if (f.kind === "image") {
                                    setDetailTarget({ source: "linked", file: f });
                                  } else {
                                    onSplitLinkedFiles([f]);
                                  }
                                }
                              }}
                              onDoubleClick={() => onQuickLookLinkedFile(f)}
                            >
                              <span className="image-browse-tile__image">
                                {f.kind === "image" ? (
                                  <AssetThumb
                                    client={client}
                                    projectId={projectId}
                                    fileId={f.id}
                                    source="linked"
                                    revision={f.revision}
                                    alt={f.name}
                                  />
                                ) : (
                                  <div
                                    className={`v2-thumb v2-thumb--kind v2-thumb--${f.kind}`}
                                  >
                                    <span>{f.kind.toUpperCase()}</span>
                                    <small>{f.name}</small>
                                  </div>
                                )}
                              </span>
                              <div
                                className="v2-gallery-photo__actions"
                                onClick={(e) => e.stopPropagation()}
                              >
                                <button
                                  type="button"
                                  className="v2-row-icon-btn"
                                  title="复制副本放上画布"
                                  onClick={() => onPlaceLinkedFiles([f])}
                                >
                                  {addToCanvasIcon}
                                </button>
                                <button
                                  type="button"
                                  className="v2-row-icon-btn"
                                  title={copy.workspace.add}
                                  onClick={() => onSplitLinkedFiles([f])}
                                >
                                  {openAlongsideIcon}
                                </button>
                              </div>
                            </div>
                          );
                        });
                    })()}
              </div>
            )}

            {galleryViewport.scrollTop > 480 && (
              <DesktopButton
                type="button"
                size="small"
                className="image-browse-back-to-top"
                onClick={() =>
                  galleryScrollRef.current?.scrollTo({ top: 0, behavior: "smooth" })
                }
              >
                {browseUpIcon}
                <span>回到顶部</span>
              </DesktopButton>
            )}
          </div>
        ) : (
        <div
          className="v2-materials-content v2-materials-content--list"
          onKeyDown={(e) => {
            if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "a") {
              if ((e.target as HTMLElement)?.closest("input,textarea,select")) return;
              e.preventDefault();
              setChosenIds(isLocal ? canvasIdList : linkedIdList);
              return;
            }
            if (e.key === "Escape" && chosenIds.length > 0) {
              e.preventDefault();
              setChosenIds([]);
              return;
            }
            if (
              !["ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight"].includes(e.key)
            ) {
              return;
            }
            const container = e.currentTarget;
            const rows = Array.from(
              container.querySelectorAll<HTMLElement>("[data-source-row='true']"),
            );
            const active = document.activeElement as HTMLElement | null;
            const currentIdx = active ? rows.indexOf(active) : -1;
            if (currentIdx < 0) return;
            e.preventDefault();
            let cols = 1;
            if (!isList && rows.length > 1) {
              const firstTop = rows[0]!.offsetTop;
              cols = Math.max(
                1,
                rows.filter((el) => Math.abs(el.offsetTop - firstTop) < 8).length,
              );
            }
            const delta =
              e.key === "ArrowRight"
                ? 1
                : e.key === "ArrowLeft"
                ? -1
                : e.key === "ArrowDown"
                ? cols
                : -cols;
            const nextIdx = Math.max(0, Math.min(rows.length - 1, currentIdx + delta));
            const nextEl = rows[nextIdx];
            if (nextEl) {
              nextEl.focus();
              nextEl.scrollIntoView({ block: "nearest" });
            }
          }}
        >
          {isLocal ? (
            filteredCanvas.length === 0 ? (
              <div className="v2-materials-empty">
                {fileIcon}
                <p>
                  {q || filteredActive
                    ? "没有匹配的画布素材"
                    : "画布暂无图片或卡片，拖入图片或按 ⌘G 开始生图"}
                </p>
                {(q || filteredActive) && (
                  <button
                    type="button"
                    className="v2-small-btn"
                    onClick={() => {
                      setQuery("");
                      setKindFilter("all");
                      setImageOrigin("all");
                    }}
                  >
                    清除筛选
                  </button>
                )}
              </div>
            ) : (
              filteredCanvas.map((item) => {
                const isSel =
                  selectedIds.includes(item.elementId) ||
                  chosenIds.includes(item.id);
                return (
                  <div
                    key={item.id}
                    data-source-row="true"
                    className={`v2-mat-item ${
                      isList ? "v2-mat-row" : "v2-mat-tile"
                    } ${isSel ? "is-selected" : ""}`}
                    onClick={(e) => {
                      if (!applySelection(canvasIdList, item.id, e)) {
                        if (!isList && item.kind === "image" && item.fileId) {
                          setDetailTarget({ source: "canvas", item });
                        } else {
                          onLocateCanvasItem(item);
                        }
                      }
                    }}
                    onDoubleClick={() => onQuickLookCanvasItem(item)}
                    role="button"
                    tabIndex={0}
                    onKeyDown={(e) => {
                      if (e.key === " ") {
                        e.preventDefault();
                        onQuickLookCanvasItem(item);
                      } else if (e.key === "Enter") {
                        e.preventDefault();
                        onLocateCanvasItem(item);
                      }
                    }}
                  >
                    <div
                      className="v2-mat-media"
                      style={
                        !isList && item.aspectRatio
                          ? {
                              aspectRatio: String(
                                Math.max(0.6, Math.min(2.1, item.aspectRatio)),
                              ),
                            }
                          : undefined
                      }
                    >
                      {item.kind === "image" && item.fileId ? (
                        <AssetThumb
                          client={client}
                          projectId={projectId}
                          fileId={item.fileId}
                          source="canvas"
                          revision={item.revision}
                          alt={item.title}
                        />
                      ) : (
                        <div
                          className={`v2-thumb v2-thumb--kind v2-thumb--${item.kind}`}
                        >
                          <span>{item.kind === "html" ? "HTML" : "MD"}</span>
                        </div>
                      )}
                    </div>
                    <div className="v2-mat-row__info">
                      <div className="v2-mat-row__title" title={item.title}>
                        {item.title}
                      </div>
                      {isList && <div className="v2-mat-row__meta">{item.meta}</div>}
                    </div>
                    <div
                      className="v2-mat-row__actions"
                      onClick={(e) => e.stopPropagation()}
                    >
                      <button
                        type="button"
                        className="v2-row-icon-btn"
                        title={copy.workspace.add}
                        onClick={() => onSplitCanvasItems([item])}
                      >
                        {openAlongsideIcon}
                      </button>
                      <button
                        type="button"
                        className="v2-row-icon-btn"
                        title="全屏预览 (Quick Look)"
                        onClick={() => onQuickLookCanvasItem(item)}
                      >
                        {quickLookIcon}
                      </button>
                    </div>
                  </div>
                );
              })
            )
          ) : activeRoots.length === 0 ? (
            <div className="v2-materials-empty">
              {projectFolderIcon}
              <strong>{copy.linked.empty}</strong>
              <p>{copy.linked.emptyBody}</p>
              {isDesktop && (
                <button
                  type="button"
                  className="v2-small-btn v2-btn-with-icon"
                  onClick={onLinkDirectory}
                >
                  {plusIcon}
                  <span>{copy.linked.addDirectory}</span>
                </button>
              )}
            </div>
          ) : (
            <>
              {folders.map((folderName) => (
                <div
                  key={`dir:${folderName}`}
                  className={`v2-mat-item ${
                    isList ? "v2-mat-row" : "v2-mat-tile"
                  } v2-mat-folder`}
                  role="button"
                  tabIndex={0}
                  onClick={() =>
                    setSubDir(subDir ? `${subDir}/${folderName}` : folderName)
                  }
                  onKeyDown={(e) => {
                    if (e.key === "Enter") {
                      setSubDir(subDir ? `${subDir}/${folderName}` : folderName);
                    }
                  }}
                >
                  <div className="v2-mat-media">
                    <div className="v2-thumb v2-thumb--kind">
                      {projectFolderIcon}
                    </div>
                  </div>
                  <div className="v2-mat-row__info">
                    <div className="v2-mat-row__title" title={folderName}>
                      {folderName}
                    </div>
                    {isList && <div className="v2-mat-row__meta">文件夹</div>}
                  </div>
                </div>
              ))}

              {directFiles.length === 0 && folders.length === 0 ? (
                <div className="v2-materials-empty">
                  <p>当前目录暂无可预览素材</p>
                </div>
              ) : (
                directFiles.map((f) => {
                  const isSel = chosenIds.includes(f.id);
                  return (
                    <div
                      key={f.id}
                      data-source-row="true"
                      draggable
                      onDragStart={(e) => {
                        e.dataTransfer.setData(
                          "application/x-corestudio-linked-file",
                          f.id,
                        );
                        e.dataTransfer.effectAllowed = "copy";
                      }}
                      className={`v2-mat-item ${
                        isList ? "v2-mat-row" : "v2-mat-tile"
                      } ${isSel ? "is-selected" : ""}`}
                      onClick={(e) => {
                        if (!applySelection(linkedIdList, f.id, e)) {
                          if (!isList && f.kind === "image") {
                            setDetailTarget({ source: "linked", file: f });
                          } else {
                            onSplitLinkedFiles([f]);
                          }
                        }
                      }}
                      onDoubleClick={() => onQuickLookLinkedFile(f)}
                      role="button"
                      tabIndex={0}
                      onKeyDown={(e) => {
                        if (e.key === " ") {
                          e.preventDefault();
                          onQuickLookLinkedFile(f);
                        } else if (e.key === "Enter") {
                          e.preventDefault();
                          onSplitLinkedFiles([f]);
                        }
                      }}
                    >
                      <div className="v2-mat-media">
                        {f.kind === "image" ? (
                          <AssetThumb
                            client={client}
                            projectId={projectId}
                            fileId={f.id}
                            source="linked"
                            revision={f.revision}
                            alt={f.name}
                          />
                        ) : (
                          <div
                            className={`v2-thumb v2-thumb--kind v2-thumb--${f.kind}`}
                          >
                            <span>{f.kind === "html" ? "HTML" : "MD"}</span>
                          </div>
                        )}
                      </div>
                      <div className="v2-mat-row__info">
                        <div className="v2-mat-row__title" title={f.name}>
                          {f.name}
                        </div>
                        {isList && (
                          <div className="v2-mat-row__meta" title={f.relative}>
                            {f.relative}
                          </div>
                        )}
                      </div>
                      <div
                        className="v2-mat-row__actions"
                        onClick={(e) => e.stopPropagation()}
                      >
                        <button
                          type="button"
                          className="v2-row-icon-btn"
                          title="复制副本放上画布"
                          onClick={() => onPlaceLinkedFiles([f])}
                        >
                          {addToCanvasIcon}
                        </button>
                        <button
                          type="button"
                          className="v2-row-icon-btn"
                          title="全屏预览"
                          onClick={() => onQuickLookLinkedFile(f)}
                        >
                          {quickLookIcon}
                        </button>
                      </div>
                    </div>
                  );
                })
              )}
            </>
          )}
        </div>
        )}

        {/* Multi-selection floating batch action bar (pair open alongside / batch place on canvas) */}
        {activeChosenCount > 0 && (
          <div className="v2-materials-selection-bar">
            <span>已选 {activeChosenCount} 项</span>
            <div className="v2-materials-selection-bar__actions">
              {activeChosenCount === 2 && (
                <button
                  type="button"
                  className="v2-small-btn v2-btn-with-icon"
                  onClick={() => {
                    if (isLocal) onSplitCanvasItems(chosenCanvasItems);
                    else onSplitLinkedFiles(chosenLinkedFiles);
                    setChosenIds([]);
                  }}
                >
                  {openAlongsideIcon}
                  <span>并排打开</span>
                </button>
              )}
              {!isLocal && (
                <button
                  type="button"
                  className="v2-small-btn v2-btn-with-icon"
                  onClick={() => {
                    onPlaceLinkedFiles(chosenLinkedFiles);
                    setChosenIds([]);
                  }}
                >
                  {addToCanvasIcon}
                  <span>放上画布</span>
                </button>
              )}
              <button
                type="button"
                className="v2-link-btn"
                onClick={() => setChosenIds([])}
              >
                取消
              </button>
            </div>
          </div>
        )}

        {/* Authentic immersive frosted-glass Lightbox (no top header bar — floating top-right close + prev/next arrows) */}
        {detailTarget && (() => {
          const canvasImages = filteredCanvas.filter(
            (i) => i.kind === "image" && Boolean(i.fileId),
          );
          const linkedImages = directFiles.filter((f) => f.kind === "image");
          const currentIndex =
            detailTarget.source === "canvas"
              ? canvasImages.findIndex((i) => i.id === detailTarget.item.id)
              : linkedImages.findIndex((f) => f.id === detailTarget.file.id);
          const totalCount =
            detailTarget.source === "canvas"
              ? canvasImages.length
              : linkedImages.length;
          const stepDetail = (delta: number) => {
            const nextIdx = currentIndex + delta;
            if (nextIdx < 0 || nextIdx >= totalCount) return;
            if (detailTarget.source === "canvas") {
              setDetailTarget({ source: "canvas", item: canvasImages[nextIdx]! });
            } else {
              setDetailTarget({ source: "linked", file: linkedImages[nextIdx]! });
            }
          };

          return (
            <div
              className="image-browse-detail-backdrop v2-gallery-detail-backdrop"
              role="dialog"
              aria-modal="true"
              aria-label={
                detailTarget.source === "canvas"
                  ? detailTarget.item.title
                  : detailTarget.file.name
              }
              tabIndex={-1}
              onClick={(e) => {
                if (e.target === e.currentTarget) setDetailTarget(null);
              }}
            >
              <div className="v2-gallery-detail-shell v2-gallery-detail-shell--immersive">
                {/* Floating top-right circular glass controls (exact 5e71e710 craft) */}
                <div className="v2-lightbox-top-actions">
                  <button
                    type="button"
                    className="v2-lightbox-circle-btn"
                    title={copy.workspace.add}
                    aria-label={copy.workspace.add}
                    onClick={() => {
                      if (detailTarget.source === "canvas") {
                        onSplitCanvasItems([detailTarget.item]);
                      } else {
                        onSplitLinkedFiles([detailTarget.file]);
                      }
                      setDetailTarget(null);
                    }}
                  >
                    {openAlongsideIcon}
                  </button>
                  <button
                    type="button"
                    className="v2-lightbox-circle-btn"
                    title={copy.htmlPresentation.deck.close}
                    aria-label={copy.htmlPresentation.deck.close}
                    onClick={() => setDetailTarget(null)}
                  >
                    {closeIcon}
                  </button>
                </div>

                {currentIndex > 0 && (
                  <button
                    type="button"
                    className="v2-lightbox-nav v2-lightbox-nav--prev"
                    aria-label="上一张"
                    title="上一张 (←)"
                    onClick={() => stepDetail(-1)}
                  >
                    {browsePreviousIcon}
                  </button>
                )}

                {currentIndex >= 0 && currentIndex < totalCount - 1 && (
                  <button
                    type="button"
                    className="v2-lightbox-nav v2-lightbox-nav--next"
                    aria-label="下一张"
                    title="下一张 (→)"
                    onClick={() => stepDetail(1)}
                  >
                    {browseNextIcon}
                  </button>
                )}

                <div className="v2-gallery-detail-body v2-gallery-detail-body--immersive">
                  <Suspense fallback={null}>
                    {detailTarget.source === "canvas" &&
                      detailTarget.item.fileId && (
                        <LazyImageDetailStage
                          client={client}
                          projectId={projectId}
                          source="canvas"
                          fileId={detailTarget.item.fileId}
                          title={detailTarget.item.title}
                          elementId={detailTarget.item.elementId}
                          imageRecord={
                            imageRecords?.[detailTarget.item.fileId] ?? null
                          }
                          allImageRecords={imageRecords}
                          projectPath={projectPath}
                          isDesktop={isDesktop}
                          onQuickLook={() => {
                            const targetItem = detailTarget.item;
                            setDetailTarget(null);
                            onQuickLookCanvasItem(targetItem);
                          }}
                          onLocate={() => {
                            onLocateCanvasItem(detailTarget.item);
                          }}
                          onLocateFileId={onLocateFileId}
                          onCopyText={onCopyText}
                          onRevealPath={onRevealPath}
                          onReuseGeneration={onReuseGeneration}
                        />
                      )}
                    {detailTarget.source === "linked" && (
                      <LazyImageDetailStage
                        client={client}
                        projectId={projectId}
                        source="linked"
                        fileId={detailTarget.file.id}
                        title={detailTarget.file.name}
                        isDesktop={isDesktop}
                        onQuickLook={() => {
                          const targetFile = detailTarget.file;
                          setDetailTarget(null);
                          onQuickLookLinkedFile(targetFile);
                        }}
                        onPlaceLinked={() => {
                          onPlaceLinkedFiles([detailTarget.file]);
                        }}
                      />
                    )}
                  </Suspense>
                </div>
              </div>
            </div>
          );
        })()}
      </div>
    </WorkspacePanel>
  );
};
