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
  generateImageIcon,
  playIcon,
  plusIcon,
  projectFolderIcon,
  quickLookIcon,
  toolImageIcon,
} from "../ui/CoreStudioIcons";
import { directoryDrop, directoryMessage, type LinkDirectories } from "../ui/DirectoryLink";
import { DesktopButton } from "../ui/DesktopButton";
import { WorkspacePanel, useWorkspace } from "../ui/Workspace";
import type { Placement } from "../ui/splitLayout";
import { copy } from "../ui/copy";
import type { GridPane } from "../ui/workspaceState";
import { WorkspaceLibraryPanel, type LibrarySource } from "./WorkspaceLibraryPanel";
import { AssetThumb, FileThumb } from "./AssetThumb";
import { generationHistory } from "./generationHistory";
import { linkedMaterialInfo, linkedScanHint, linkedUnavailable, modifiedLabel, useLinkedMetadata } from "./linkedMaterialInfo";
import {
  adjacentTile,
  buildBrowseLayout,
  getBrowseWindow,
} from "./browseLayout";
import { AddMaterialsButton, MaterialInfo, MaterialConditions, MaterialsHeader, MaterialSources, type MaterialSource } from "./MaterialsHeader";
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
  documentBundle?: string;
  kind: "image" | "html" | "markdown" | "text";
  sourceType?: "generated" | "imported";
  title: string;
  meta: string;
  revision?: string;
  aspectRatio?: number;
}

export interface BrowseMemory {
  all?: boolean;
  library?: { query: string; favorite: boolean; trash: boolean; page: number; scroll: number };
  filters?: { source: string; linkedSource?: string; query: string; kindFilter: AssetKindFilter; imageOrigin: ImageOriginFilter;
    linkedKindFilter: AssetKindFilter; linkedSort: LinkedSortMode; subDir: string; oldestFirst: boolean; density: number };
  positions?: Map<string, number>;
}
export interface MaterialsBrowserProps {
  memory?: BrowseMemory;
  linkedReady?: boolean;
  library?: LibrarySource;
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
  onSplitCanvasItems: (items: CanvasMaterialItem[], placement?: Placement) => void;
  onQuickLookCanvasItem: (item: CanvasMaterialItem, sequence: CanvasMaterialItem[], onReturn: (index: number) => void) => void;
  onAddFiles?: (action: "pick" | "paste") => Promise<boolean>;
  onLinkDirectory: LinkDirectories;
  onNotice: (message: string) => void;
  onUnlinkDirectory: (rootId: string) => void;
  onRefreshLinked: () => void;
  onPlaceLinkedFiles: (files: LinkedFileEntry[]) => void;
  onSplitLinkedFiles: (files: LinkedFileEntry[], placement?: Placement) => void;
  onBrowseLinkedFile?: (file: LinkedFileEntry) => void;
  onQuickLookLinkedFile: (file: LinkedFileEntry, sequence: LinkedFileEntry[], onReturn: (index: number) => void) => void;
  onManageLinked: (favorites?: boolean) => void;
  onCopyText?: (text: string, label: string) => void;
  onRevealPath?: (fullPath: string) => void;
  onReuseGeneration?: (record: ImageRecord) => void;
}

type AssetKindFilter = "all" | "image" | "html" | "document";
function matchesKind(kind: string, filter: AssetKindFilter) {
  if (filter === "document") return kind === "markdown" || kind === "text";
  return filter === "all" || kind === filter;
}
type ImageOriginFilter = "all" | "generated" | "imported";
type LinkedSortMode = "time" | "name";
const imageOriginLabels = { all: "图片", generated: "AI 生成图片", imported: "导入图片" };

// Row shortcuts must not override the native activation of a nested action button.
const rowActions = {
  onClick: (event: React.MouseEvent) => event.stopPropagation(),
  onDoubleClick: (event: React.MouseEvent) => event.stopPropagation(),
  onKeyDown: (event: React.KeyboardEvent) => {
    if (event.key === "Enter" || event.key === " ") event.stopPropagation();
  },
};

export const MaterialsBrowser: React.FC<MaterialsBrowserProps> = ({
  pane,
  library,
  memory,
  linkedReady = true,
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
  onQuickLookCanvasItem: openPreview,
  onAddFiles,
  onLinkDirectory,
  onNotice,
  onRefreshLinked,
  onPlaceLinkedFiles,
  onSplitLinkedFiles,
  onBrowseLinkedFile,
  onQuickLookLinkedFile: openLinkedPreview,
  onManageLinked,
  onCopyText,
  onRevealPath,
  onReuseGeneration,
}) => {
  const workspace = useWorkspace()!;
  const localMemory = useRef<BrowseMemory>({});
  const [all, setAll] = useState(!!library && !!memory?.all);
  const saved = memory?.filters;
  const initial = saved?.source ?? "project";
  const [localSource, setLocalSource] = useState(initial === "project" || initial === "generated" ? initial : null);
  const [linkedSource, setLinkedSource] = useState(saved?.linkedSource ?? (localSource ? "all" : initial));
  const source = localSource ?? linkedSource;
  const [query, setQuery] = useState(saved?.query ?? "");
  const [kindFilter, setKindFilter] = useState<AssetKindFilter>(saved?.kindFilter ?? "all");
  const [imageOrigin, setImageOrigin] = useState<ImageOriginFilter>(saved?.imageOrigin ?? "all");
  const [linkedKindFilter, setLinkedKindFilter] = useState<AssetKindFilter>(saved?.linkedKindFilter ?? "all");
  const [linkedSort, setLinkedSort] = useState<LinkedSortMode>(saved?.linkedSort ?? "time");
  const [subDir, setSubDir] = useState(saved?.subDir ?? "");
  const [density, setDensity] = useState(saved?.density ?? 1);
  const [chosenIds, setChosenIds] = useState<string[]>([]);
  const [detailTarget, setDetailTarget] = useState<
    | { source: "canvas"; item: CanvasMaterialItem }
    | { source: "linked"; file: LinkedFileEntry }
    | null
  >(null);
  useLayoutEffect(() => {
    if (memory) memory.all = all;
    if (all) setDetailTarget(null);
  }, [all, memory]);
  const anchorRef = useRef<string | null>(null);
  const galleryScrollRef = useRef<HTMLDivElement | null>(null);
  const offsets = useRef(memory?.positions ?? new Map<string, number>());
  const [galleryViewport, setGalleryViewport] = useState({
    width: 600,
    height: 600,
    scrollTop: 0,
  });

  const history = source === "generated";
  const isLocal = localSource !== null;
  const [oldestFirst, setOldestFirst] = useState(saved?.oldestFirst ?? false);
  const isList = !pane.gallery;

  // Close in-pane gallery detail when switching back to List mode or changing source
  useEffect(() => {
    setDetailTarget(null);
  }, [isList, source]);

  const view = isList ? "list" : "gallery";
  const positionKey = JSON.stringify([view, source, isLocal ? "" : subDir, query, kindFilter, imageOrigin, linkedKindFilter, linkedSort, oldestFirst]);
  const onScroll = (e: React.UIEvent<HTMLDivElement>) => {
    const scrollTop = e.currentTarget.scrollTop;
    const positions = offsets.current;
    positions.delete(positionKey);
    positions.set(positionKey, scrollTop);
    if (positions.size > 40) positions.delete(positions.keys().next().value!);
    setGalleryViewport(prev => prev.scrollTop === scrollTop ? prev : { ...prev, scrollTop });
  };
  useLayoutEffect(() => {
    if (!memory) return;
    memory.filters = { source, linkedSource, subDir, query, kindFilter, imageOrigin, linkedKindFilter, linkedSort, oldestFirst, density };
    memory.positions = offsets.current;
  }, [memory, source, linkedSource, subDir, query, kindFilter, imageOrigin, linkedKindFilter, linkedSort, oldestFirst, density]);

  useLayoutEffect(() => {
    const el = galleryScrollRef.current;
    if (!el) return;
    const restore = offsets.current.get(positionKey) ?? 0;
    let restoring = true;
    const measure = () => {
      if (restoring && el.clientHeight && (isLocal || linkedReady)) {
        el.scrollTop = restore;
        if (!restore || el.scrollHeight > el.clientHeight) restoring = false;
      }
      const style = el.ownerDocument.defaultView!.getComputedStyle(el);
      const padX =
        (parseFloat(style.paddingLeft) || 0) +
        (parseFloat(style.paddingRight) || 0);
      const w = Math.max(180, el.clientWidth - padX);
      const h = Math.max(200, el.clientHeight);
      setGalleryViewport((prev) =>
        (view === "list" || prev.width === w) && prev.height === h && prev.scrollTop === el.scrollTop
          ? prev
          : { width: view === "list" ? prev.width : w, height: h, scrollTop: el.scrollTop },
      );
    };
    measure();
    if (typeof ResizeObserver === "undefined") return;
    const obs = new ResizeObserver(measure);
    obs.observe(el);
    return () => obs.disconnect();
  }, [view, positionKey, isLocal, linkedReady, all]);
  const activeRoots = useMemo(
    () => linked.roots.filter((r) => r.linked),
    [linked.roots],
  );

  const rootsById = useMemo(() => new Map(activeRoots.map(root => [root.id, root])), [activeRoots]);
  const currentRoot = rootsById.get(source);

  const generations = useMemo(
    () => history ? generationHistory(imageRecords ?? {}, canvasItems) : [],
    [history, imageRecords, canvasItems],
  );
  const sources = useMemo<MaterialSource[]>(() => {
    const out: MaterialSource[] = [
      { id: "all", label: copy.linked.all, count: linked.files.length },
      { id: "recent", label: copy.linked.recent },
      ...activeRoots.map((r) => ({
        id: r.id,
        label: r.name,
        count: r.fileCount,
        path: r.path,
      })),
    ];
    return out;
  }, [activeRoots, linked.files.length]);

  const q = query.trim().toLocaleLowerCase();

  const filteredCanvas = useMemo(() => {
    if (history) {
      const matches = generations.filter(item => !q || `${item.title} ${item.meta}`.toLocaleLowerCase().includes(q));
      return oldestFirst ? matches.reverse() : matches;
    }
    return canvasItems.filter((item) => {
      if (!matchesKind(item.kind, kindFilter)) return false;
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
  }, [canvasItems, imageOrigin, kindFilter, q, history, generations, oldestFirst]);

  const reuseButton = (item: CanvasMaterialItem) => {
    const record = item.fileId && imageRecords?.[item.fileId];
    if (!history || !record || !record.prompt || !onReuseGeneration) return null;
    return <button type="button" className="v2-row-icon-btn" title="从此版再生成" aria-label="从此版再生成"
      onClick={() => onReuseGeneration(record)}>{generateImageIcon}</button>;
  };

  const linkedScope = useMemo(() => {
    if (isLocal || all) return [];
    let files = linked.files;
    if (source !== "all" && source !== "recent") {
      files = files.filter((f) => f.rootId === source && (!subDir || f.relative.startsWith(subDir + "/")));
    }
    if (linkedKindFilter !== "all") {
      files = files.filter((f) => matchesKind(f.kind, linkedKindFilter));
    }
    return files;
  }, [isLocal, all, linked.files, linkedKindFilter, source, subDir]);

  const searching = !!q && !isLocal && !all;
  const documents = useMemo(() => searching
    ? linkedScope.filter(f => f.kind === "html" || f.kind === "markdown")
    : null, [linkedScope, searching]);
  const { metadataFor, loadVisible, search } = useLinkedMetadata(client, projectId, galleryScrollRef, documents);
  const lookup = searching ? metadataFor : null;
  const scopedLinkedFiles = useMemo(() => {
    let files = linkedScope;
    if (q) {
      files = files.filter(
        (f) =>
          f.relative.toLocaleLowerCase().includes(q) ||
          lookup?.(f)?.title?.toLocaleLowerCase().includes(q),
      );
    }
    const sorted = [...files];
    if (source === "recent" || linkedSort === "time") {
      sorted.sort((a, b) => (b.modifiedAt || 0) - (a.modifiedAt || 0));
    } else {
      sorted.sort((a, b) => a.name.localeCompare(b.name));
    }
    return sorted;
  }, [linkedScope, linkedSort, q, source, lookup]);

  const { folders, directFiles } = useMemo(() => {
    const stats = new Map<string, { name: string; count: number; modifiedAt: number }>();
    if (isLocal || source === "all" || source === "recent" || q) {
      return { folders: [], directFiles: scopedLinkedFiles };
    }
    const prefix = subDir ? `${subDir}/` : "";
    const filesHere: LinkedFileEntry[] = [];
    for (const f of scopedLinkedFiles) {
      const rel = f.relative.replace(/\\/g, "/");
      if (prefix && !rel.startsWith(prefix)) continue;
      const rest = prefix ? rel.slice(prefix.length) : rel;
      const slash = rest.indexOf("/");
      if (slash >= 0) {
        const name = rest.slice(0, slash);
        const folder = stats.get(name) ?? { name, count: 0, modifiedAt: f.modifiedAt };
        folder.count++;
        folder.modifiedAt = Math.max(folder.modifiedAt, f.modifiedAt);
        stats.set(name, folder);
      } else {
        filesHere.push(f);
      }
    }
    return {
      folders: Array.from(stats.values()).sort((a, b) => a.name.localeCompare(b.name)),
      directFiles: filesHere,
    };
  }, [isLocal, q, scopedLinkedFiles, source, subDir]);

  const filteredActive = history ? oldestFirst : isLocal
    ? kindFilter !== "all" || imageOrigin !== "all"
    : linkedKindFilter !== "all" || linkedSort !== "time";

  const emptyProjectText = history
    ? (q ? "没有匹配的生成记录" : "当前项目还没有 AI 生成图片")
    : q || filteredActive ? "没有匹配的画布素材"
    : "将网页、图片或文档拖到画布上，就能在这里找到它们。";

  useEffect(() => {
    if (linkedReady && !sources.some(entry => entry.id === linkedSource)) {
      setLinkedSource("all");
      setSubDir("");
      if (isLocal) return;
      setChosenIds([]);
      anchorRef.current = null;
    }
  }, [isLocal, linkedSource, sources, linkedReady]);

  const chooseSource = (next: string, refresh = true) => {
    if (source === next && refresh) return;
    if (next === "project" || next === "generated") {
      setLocalSource(next);
    } else {
      setLocalSource(null);
      setLinkedSource(next);
      if (next !== linkedSource || !refresh) setSubDir("");
      if (refresh) onRefreshLinked();
    }
    setChosenIds([]);
    anchorRef.current = null;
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

  const link: LinkDirectories = async paths => {
    const ids = await onLinkDirectory(paths);
    if (ids.length) {
      setAll(false);
      setDetailTarget(null);
      setQuery("");
      setLinkedKindFilter("all");
      chooseSource(ids.length === 1 ? ids[0] : "all", false);
    }
    return ids;
  };
  const pickFolder = () => void link().catch(error => onNotice(directoryMessage(error)));

  const chosenCanvasItems = useMemo(
    () => filteredCanvas.filter((i) => chosenIds.includes(i.id)),
    [chosenIds, filteredCanvas],
  );
  const chosenLinkedFiles = useMemo(
    () => directFiles.filter((f) => chosenIds.includes(f.id)),
    [chosenIds, directFiles],
  );
  const dragProjectImage = (e: React.DragEvent, item: CanvasMaterialItem) => {
    if (item.kind !== "image") return;
    e.dataTransfer.clearData();
    e.dataTransfer.setData("application/x-corestudio-project-image", item.id);
    if (item.fileId) e.dataTransfer.setData("application/x-corestudio-reference", JSON.stringify([projectId, item.fileId]));
    e.dataTransfer.effectAllowed = "copy";
    workspace.materialDrop.current = placement => onSplitCanvasItems([item], placement);
  };
  const dragLinked = (e: React.DragEvent, file: LinkedFileEntry) => {
    const ids = chosenIds.includes(file.id) ? chosenLinkedFiles.map((entry) => entry.id) : [file.id];
    if (ids.length === 1 && file.kind === "image") {
      workspace.materialDrop.current = placement => onSplitLinkedFiles([file], placement);
    }
    e.dataTransfer.setData("application/x-corestudio-linked-file", ids.join(","));
    e.dataTransfer.effectAllowed = "copy";
  };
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
        // Let the image card consume the first Escape before closing the gallery.
        if (document.querySelector(".v2-gallery-detail-body .viewer-image-info")) return;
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

  const rowCount = isLocal ? filteredCanvas.length : folders.length + directFiles.length;
  const linkedKindLabels = { image: "图片", html: "HTML", document: copy.workspace.document };
  const projectKindLabels = { ...linkedKindLabels, all: "全部素材", html: "HTML 演示" };
  const localSummary = kindFilter === "image" ? imageOriginLabels[imageOrigin] : projectKindLabels[kindFilter];
  const linkedSummary = [
    linkedKindFilter !== "all" && linkedKindLabels[linkedKindFilter],
    linkedSort === "name" && "按名称排序",
  ].filter(Boolean).join(" · ");
  const filterSummary = history ? "最早生成优先" : isLocal ? localSummary : linkedSummary;
  const clearFilters = () => {
    if (history) setOldestFirst(false);
    else if (isLocal) { setKindFilter("all"); setImageOrigin("all"); }
    else { setLinkedKindFilter("all"); setLinkedSort("time"); }
  };
  const headerNode = (
      <MaterialsHeader
      count={rowCount}
      query={query}
      search={setQuery}
      filtered={filteredActive}
      list={isList}
      density={density}
      onDensity={setDensity}
      toggle={() => workspace.dispatch({ type: "toggleView" })}
      filters={(dismiss) =>
        history ? (
          <>
            {[false, true].map(oldest => (
              <button key={String(oldest)} type="button" aria-pressed={oldestFirst === oldest}
                onClick={() => { setOldestFirst(oldest); dismiss(); }}>
                <span>{oldest ? "最早生成优先" : "最新生成优先"}</span>
                {oldestFirst === oldest && checkIcon}
              </button>
            ))}
          </>
        ) : isLocal ? (
          <>
            {(
              [
                ["all", projectKindLabels.all, gridViewIcon],
                ["image", projectKindLabels.image, toolImageIcon],
                ["html", projectKindLabels.html, playIcon],
                ["document", projectKindLabels.document, fileIcon],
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
                onChange={(e) => setLinkedKindFilter(e.currentTarget.value as AssetKindFilter)}
              >
                <option value="all">{copy.linked.allTypes}</option>
                {Object.entries(linkedKindLabels).map(([value, label]) => (
                  <option key={value} value={value}>{label}</option>
                ))}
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
        : buildBrowseLayout(galleryRatios, galleryViewport.width, density),
    [galleryRatios, galleryViewport.width, isList, density],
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
  const canvasIdList = useMemo(() => filteredCanvas.map(i => i.id), [filteredCanvas]);
  const linkedIdList = useMemo(() => directFiles.map(f => f.id), [directFiles]);
  // 58px per row and a 4px gap. Preserve the full scroll extent and keyboard overscan.
  const rowPitch = 62;
  const [returnId, setReturnId] = useState<string | null>(null);
  useLayoutEffect(() => {
    if (!returnId) return;
    const container = galleryScrollRef.current;
    const index = (isLocal ? canvasIdList : linkedIdList).indexOf(returnId);
    if (container && index >= 0) {
      const row = Array.from(container.querySelectorAll<HTMLElement>("[data-material-id]"))
        .find(el => el.dataset.materialId === returnId);
      if (!row) {
        // Bring the destination into the virtual window before restoring focus.
        const slot = isLocal ? index : index + folders.length;
        const top = galleryLayout?.tiles[slot]?.top ?? slot * rowPitch;
        container.scrollTop = Math.max(0, top - container.clientHeight / 2);
        if (galleryViewport.scrollTop !== container.scrollTop) {
          setGalleryViewport(prev => ({ ...prev, scrollTop: container.scrollTop }));
          return;
        }
      } else {
        row.focus({ preventScroll: true });
        row.scrollIntoView?.({ block: "nearest" });
      }
    }
    setReturnId(null);
  }, [returnId, isLocal, canvasIdList, linkedIdList, folders.length, galleryLayout, galleryViewport.scrollTop]);

  const cancelClick = useRef<(() => void) | null>(null);
  useEffect(() => () => cancelClick.current?.(), [positionKey, projectId, all]);
  const onQuickLookCanvasItem = (item: CanvasMaterialItem) =>
    openPreview(item, filteredCanvas, index => setReturnId(canvasIdList[index] ?? null));
  const onQuickLookLinkedFile = (file: LinkedFileEntry) => {
    cancelClick.current?.();
    openLinkedPreview(file, directFiles, index => setReturnId(linkedIdList[index] ?? null));
  };
  const browse = (file: LinkedFileEntry) => {
    if (onBrowseLinkedFile) onBrowseLinkedFile(file);
    else onSplitLinkedFiles([file]);
  };
  const clickLinked = (event: React.MouseEvent, file: LinkedFileEntry) => {
    cancelClick.current?.();
    if (applySelection(linkedIdList, file.id, event) || event.detail > 1) return;
    const show = () => {
      cancelClick.current = null;
      if (!isList && file.kind === "image") setDetailTarget({ source: "linked", file });
      else browse(file);
    };
    // A double click opens the deck without also creating a pane behind it.
    const win = event.currentTarget.ownerDocument.defaultView;
    if (!win || !event.detail) return show();
    const timer = win.setTimeout(show, 240);
    cancelClick.current = () => win.clearTimeout(timer);
  };
  const linkedKeys = (event: React.KeyboardEvent, file: LinkedFileEntry) => {
    if (event.key !== " " && event.key !== "Enter") return;
    event.preventDefault();
    if (event.key === " ") onQuickLookLinkedFile(file);
    else browse(file);
  };
  const emptyLinked = (
    <div className="v2-materials-empty">
      {projectFolderIcon}
      <strong>{copy.linked.empty}</strong>
      {isDesktop && <>
        <p>{copy.linked.emptyBody}</p>
        <button type="button" className="v2-small-btn v2-btn-with-icon" onClick={pickFolder}>
          {plusIcon}
          <span>{copy.linked.addDirectory}</span>
        </button>
      </>}
    </div>
  );
  const openFolderByKey = (event: React.KeyboardEvent<HTMLDivElement>) => {
    if (event.key !== "Enter" && event.key !== " ") return;
    event.preventDefault();
    event.currentTarget.click();
  };
  const visibleRows = Math.ceil(galleryViewport.height / rowPitch) + 8;
  const first = Math.max(0, Math.min(Math.floor(galleryViewport.scrollTop / rowPitch) - 4, rowCount - visibleRows));
  const end = Math.min(rowCount, first + visibleRows);
  const startFile = Math.max(0, (isList ? first : galleryWindow.start) - folders.length);
  const endFile = Math.max(0, (isList ? end : galleryWindow.end) - folders.length);
  const visibleFiles = useMemo(() => directFiles.slice(startFile, endFile), [directFiles, startFile, endFile]);
  useEffect(() => loadVisible(visibleFiles), [loadVisible, visibleFiles]);
  const scopeRoots = currentRoot ? [currentRoot] : activeRoots;
  const unavailable = linkedUnavailable(scopeRoots);
  const scanHint = linkedScanHint(scopeRoots);
  const emptyDirectory = (
    <div className="v2-materials-empty">
      {projectFolderIcon}
      <p>{unavailable || (search === "loading" ? "正在搜索标题…"
        : search === "failed" ? "标题读取失败，请稍后重试。"
        : q || linkedKindFilter !== "all" ? "没有匹配的素材" : "当前目录暂无可预览素材")}</p>
      {unavailable && isDesktop && onManageLinked &&
        <button type="button" className="v2-small-btn" onClick={() => onManageLinked()}>{copy.linked.controls}</button>}
    </div>
  );

  const renderPanel = (actions: React.ReactNode, body: React.ReactNode) => (
    <WorkspacePanel pane={pane} label={copy.workspace.assets}
      dropHandlers={isDesktop ? directoryDrop(link, onNotice) : undefined} actions={<>{navigationToggle}{actions}</>}>
      {library && <div className="cs-scope" role="group" aria-label="素材范围">
        <button type="button" aria-pressed={!all} onClick={() => setAll(false)}>当前画布</button>
        <button type="button" aria-pressed={all} onClick={() => setAll(true)}>全部素材</button>
      </div>}
      {body}
    </WorkspacePanel>
  );
  if (all && library) {
    return <WorkspaceLibraryPanel {...library} memory={memory ?? localMemory.current}
      list={isList} density={density} onDensity={setDensity}
      toggle={() => workspace.dispatch({ type: "toggleView" })} renderPanel={renderPanel} />;
  }
  return renderPanel(headerNode,
      <div className="linked-browser v2-materials-browser">
        <MaterialSources client={isDesktop ? client : undefined} sources={sources} source={source} linkedSource={linkedSource} choose={chooseSource}
          link={isDesktop ? link : undefined} pick={isDesktop ? pickFolder : undefined}
          manage={isDesktop ? onManageLinked : undefined} />
        <MaterialConditions query={query} clearSearch={() => setQuery("")}
          filter={filteredActive ? filterSummary : ""} clearFilter={clearFilters} />
        {!isLocal && !unavailable && scanHint && <p className="material-scan-hint" role="status">{scanHint}</p>}
        {source === "project" && isDesktop && onAddFiles && (
          <AddMaterialsButton add={async action => {
            if (!await onAddFiles(action)) return;
            setQuery("");
            setKindFilter("all");
            setImageOrigin("all");
          }} />
        )}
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
            key="gallery"
            ref={galleryScrollRef}
            className="image-browse-grid v2-gallery-wall"
            onScroll={onScroll}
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
                <p>{emptyProjectText}</p>
              </div>
            ) : !isLocal && activeRoots.length === 0 ? emptyLinked
            : !isLocal && folders.length === 0 && directFiles.length === 0 ? emptyDirectory : (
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
                            draggable={item.kind === "image"}
                            onDragStart={e => dragProjectImage(e, item)}
                            data-source-row="true"
                            data-material-id={item.id}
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
                                <FileThumb kind={item.kind} title={item.title} />
                              )}
                            </span>
                            <div
                              className="v2-gallery-photo__actions"
                              {...rowActions}
                            >
                              {reuseButton(item)}
                              <button
                                type="button"
                                className="v2-row-icon-btn"
                                title={copy.workspace.add}
                                aria-label={copy.workspace.add}
                                onClick={e => e.shiftKey ? onSplitCanvasItems([item], { target: pane.id, edge: "bottom" }) : onSplitCanvasItems([item])}
                              >
                                {openAlongsideIcon}
                              </button>
                            </div>
                          </div>
                        );
                      })
                  : (() => {
                      const combined = [
                        ...folders.map(({ name: folder }) => ({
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
                                onKeyDown={openFolderByKey}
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
                          const info = linkedMaterialInfo(f, metadataFor(f), rootsById.get(f.rootId), true);
                          const isSel = chosenIds.includes(f.id);
                          return (
                            <div
                              key={f.id}
                              data-source-row="true"
                              data-material-id={f.id}
                              data-gallery-index={idx}
                              role="option"
                              aria-selected={isSel}
                              tabIndex={0}
                              title={info.detail}
                              draggable
                              onDragStart={(e) => dragLinked(e, f)}
                              className={`image-browse-tile v2-gallery-photo ${
                                isSel ? "is-selected" : ""
                              }`}
                              style={{
                                left: `${box.left}px`,
                                top: `${box.top}px`,
                                width: `${box.width}px`,
                                height: `${box.height}px`,
                              }}
                              onClick={e => clickLinked(e, f)}
                              onKeyDown={e => linkedKeys(e, f)}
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
                                  <FileThumb kind={f.kind} title={info.name} />
                                )}
                              </span>
                              <div
                                className="v2-gallery-photo__actions"
                                {...rowActions}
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
                                  onClick={e => e.shiftKey ? onSplitLinkedFiles([f], { target: pane.id, edge: "bottom" }) : onSplitLinkedFiles([f])}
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
          key="list"
          ref={galleryScrollRef}
          className="v2-materials-content v2-materials-content--list"
          onScroll={onScroll}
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
            const active = container.ownerDocument.activeElement as HTMLElement | null;
            const currentIdx = active ? rows.indexOf(active) : -1;
            if (currentIdx < 0) return;
            e.preventDefault();
            const delta = e.key === "ArrowRight" || e.key === "ArrowDown" ? 1 : -1;
            const nextIdx = Math.max(0, Math.min(rows.length - 1, currentIdx + delta));
            const nextEl = rows[nextIdx];
            if (nextEl) {
              nextEl.focus();
              nextEl.scrollIntoView({ block: "nearest" });
            }
          }}
        >
          {first > 0 && <div aria-hidden style={{ flex: `0 0 ${first * rowPitch - 4}px` }} />}
          {isLocal ? (
            filteredCanvas.length === 0 ? (
              <div className="v2-materials-empty">
                {fileIcon}
                <p>{emptyProjectText}</p>
                {(q || filteredActive) && (
                  <button
                    type="button"
                    className="v2-small-btn"
                    onClick={() => {
                      setQuery("");
                      clearFilters();
                    }}
                  >
                    清除筛选
                  </button>
                )}
              </div>
            ) : (
              filteredCanvas.slice(first, end).map((item) => {
                const isSel =
                  selectedIds.includes(item.elementId) ||
                  chosenIds.includes(item.id);
                return (
                  <div
                    key={item.id}
                    draggable={item.kind === "image"}
                    onDragStart={e => dragProjectImage(e, item)}
                    data-source-row="true"
                    data-material-id={item.id}
                    className={`v2-mat-item ${
                      isList ? "v2-mat-row" : "v2-mat-tile"
                    } ${isSel ? "is-selected" : ""}`}
                    onClick={(e) => {
                      if (!applySelection(canvasIdList, item.id, e)) {
                        if (history && !item.elementId) {
                          onQuickLookCanvasItem(item);
                        } else if (!isList && item.kind === "image" && item.fileId) {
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
                        if (!item.elementId) onQuickLookCanvasItem(item);
                        else onLocateCanvasItem(item);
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
                        <FileThumb kind={item.kind} />
                      )}
                    </div>
                    <MaterialInfo name={item.title} meta={isList ? <>
                      {!history && item.sourceType === "generated" && <span className="material-origin">AI</span>}
                      {item.meta}
                    </> : undefined} />
                    <div
                      className="v2-mat-row__actions"
                      {...rowActions}
                    >
                      {reuseButton(item)}
                      <button
                        type="button"
                        className="v2-row-icon-btn"
                        title={copy.workspace.add}
                        onClick={e => e.shiftKey ? onSplitCanvasItems([item], { target: pane.id, edge: "bottom" }) : onSplitCanvasItems([item])}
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
          ) : activeRoots.length === 0 ? emptyLinked : (
            <>
              {folders.slice(first, end).map(({ name: folderName, count, modifiedAt }) => (
                <div
                  key={`dir:${folderName}`}
                  data-source-row="true"
                  className={`v2-mat-item ${
                    isList ? "v2-mat-row" : "v2-mat-tile"
                  } v2-mat-folder`}
                  role="button"
                  tabIndex={0}
                  onClick={() =>
                    setSubDir(subDir ? `${subDir}/${folderName}` : folderName)
                  }
                  onKeyDown={openFolderByKey}
                >
                  <div className="v2-mat-media">
                    <div className="v2-thumb v2-thumb--kind">
                      {projectFolderIcon}
                    </div>
                  </div>
                  <MaterialInfo name={folderName}
                    meta={`${copy.linked.fileCount(count)} · ${modifiedLabel(modifiedAt)}`}
                    detail={`${[currentRoot?.path || currentRoot?.name, subDir, folderName].filter(Boolean).join("/")}\n${copy.linked.fileCount(count)} · ${modifiedLabel(modifiedAt, true)}`} />
                </div>
              ))}

              {directFiles.length === 0 && folders.length === 0 ? emptyDirectory : (
                visibleFiles.map((f) => {
                  const isSel = chosenIds.includes(f.id);
                  const showFolder = (!currentRoot && activeRoots.length > 1) ||
                    ((!currentRoot || !!q) && f.relative !== f.name);
                  const info = linkedMaterialInfo(f, metadataFor(f), rootsById.get(f.rootId), showFolder);
                  return (
                    <div
                      key={f.id}
                      data-source-row="true"
                      data-material-id={f.id}
                      draggable
                      title={info.detail}
                      onDragStart={(e) => dragLinked(e, f)}
                      className={`v2-mat-item ${
                        isList ? "v2-mat-row" : "v2-mat-tile"
                      } ${isSel ? "is-selected" : ""}`}
                      onClick={e => clickLinked(e, f)}
                      onDoubleClick={() => onQuickLookLinkedFile(f)}
                      role="button"
                      tabIndex={0}
                      onKeyDown={e => linkedKeys(e, f)}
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
                          <FileThumb kind={f.kind} />
                        )}
                      </div>
                      <MaterialInfo {...info} />
                      <div
                        className="v2-mat-row__actions"
                        {...rowActions}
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
                          onClick={e => e.shiftKey ? onSplitLinkedFiles([f], { target: pane.id, edge: "bottom" }) : onSplitLinkedFiles([f])}
                        >
                          {openAlongsideIcon}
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
          {end < rowCount && <div aria-hidden style={{ flex: `0 0 ${(rowCount - end) * rowPitch - 4}px` }} />}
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
                          onReuseGeneration={onReuseGeneration && ((record) => {
                            setDetailTarget(null);
                            onReuseGeneration(record);
                          })}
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
  );
};
