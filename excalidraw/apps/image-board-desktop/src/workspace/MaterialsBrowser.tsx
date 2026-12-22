import React, { useMemo, useState } from "react";
import type { KernelHttpClient } from "../client/kernelClient";
import type { LinkedDirectorySnapshot, LinkedFileEntry } from "../client/types";
import {
  addToCanvasIcon,
  checkIcon,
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
import { WorkspacePanel, useWorkspace } from "../ui/Workspace";
import { copy } from "../ui/copy";
import type { GridPane } from "../ui/workspaceState";
import { AssetThumb } from "./AssetThumb";
import { MaterialsHeader, type MaterialSource } from "./MaterialsHeader";
import "./MaterialsBrowser.css";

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
}

export interface MaterialsBrowserProps {
  pane: GridPane;
  client: KernelHttpClient;
  projectId: string;
  isDesktop: boolean;
  canvasItems: CanvasMaterialItem[];
  selectedIds: string[];
  linked: LinkedDirectorySnapshot;
  onLocateCanvasItem: (item: CanvasMaterialItem) => void;
  onSplitCanvasItem: (item: CanvasMaterialItem) => void;
  onQuickLookCanvasItem: (item: CanvasMaterialItem) => void;
  onLinkDirectory: () => void;
  onLinkFolderPath: (folderPath: string) => void;
  onUnlinkDirectory: (rootId: string) => void;
  onRefreshLinked: () => void;
  onPlaceLinkedFile: (file: LinkedFileEntry) => void;
  onSplitLinkedFile: (file: LinkedFileEntry) => void;
  onQuickLookLinkedFile: (file: LinkedFileEntry) => void;
  onManageLinked: () => void;
}

type AssetKindFilter = "all" | "image" | "html" | "markdown";
type ImageOriginFilter = "all" | "generated" | "imported";
type LinkedSortMode = "time" | "name";

export const MaterialsBrowser: React.FC<MaterialsBrowserProps> = ({
  pane,
  client,
  projectId,
  isDesktop,
  canvasItems,
  selectedIds,
  linked,
  onLocateCanvasItem,
  onSplitCanvasItem,
  onQuickLookCanvasItem,
  onLinkDirectory,
  onLinkFolderPath,
  onRefreshLinked,
  onPlaceLinkedFile,
  onSplitLinkedFile,
  onQuickLookLinkedFile,
  onManageLinked,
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

  const isLocal = source === "project";
  const isList = !pane.gallery;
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

  // Subdirectory folders & direct files when browsing a specific linked root (without search query)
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
    if (next !== "project") onRefreshLinked();
  };

  const handleDrop = (e: React.DragEvent) => {
    e.preventDefault();
    setDragOver(false);
    if (!isDesktop) return;
    const files = Array.from(e.dataTransfer.files);
    for (const file of files) {
      const filePath = (file as File & { path?: string }).path;
      if (filePath) {
        onLinkFolderPath(filePath);
      }
    }
  };

  const headerNode = (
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
  );

  const breadcrumbs = subDir ? subDir.split("/") : [];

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

        <div
          className={`v2-materials-content ${
            isList ? "v2-materials-content--list" : "v2-materials-content--grid"
          }`}
        >
          {isLocal ? (
            filteredCanvas.length === 0 ? (
              <div className="v2-materials-empty">
                {fileIcon}
                <p>
                  {q || filteredActive
                    ? "没有匹配的画布素材"
                    : "画布暂无图片或卡片，拖入图片或点击下方「生图」开始创作"}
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
                const isSel = selectedIds.includes(item.elementId);
                return (
                  <div
                    key={item.id}
                    className={`v2-mat-item ${
                      isList ? "v2-mat-row" : "v2-mat-card"
                    } ${isSel ? "is-selected" : ""}`}
                    onClick={() => onLocateCanvasItem(item)}
                    onDoubleClick={() => onQuickLookCanvasItem(item)}
                    role="button"
                    tabIndex={0}
                    onKeyDown={(e) => {
                      if (e.key === "Enter" || e.key === " ") {
                        e.preventDefault();
                        onLocateCanvasItem(item);
                      }
                    }}
                  >
                    <div className="v2-mat-media">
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
                      <div className="v2-mat-row__meta">{item.meta}</div>
                    </div>
                    <div
                      className="v2-mat-row__actions"
                      onClick={(e) => e.stopPropagation()}
                    >
                      <button
                        type="button"
                        className="v2-row-icon-btn"
                        title={copy.workspace.add}
                        onClick={() => onSplitCanvasItem(item)}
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
                    isList ? "v2-mat-row" : "v2-mat-card"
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
                    <div className="v2-mat-row__meta">文件夹</div>
                  </div>
                </div>
              ))}

              {directFiles.length === 0 && folders.length === 0 ? (
                <div className="v2-materials-empty">
                  <p>当前目录暂无可预览素材</p>
                </div>
              ) : (
                directFiles.map((f) => (
                  <div
                    key={f.id}
                    className={`v2-mat-item ${
                      isList ? "v2-mat-row" : "v2-mat-card"
                    }`}
                    onClick={() => onSplitLinkedFile(f)}
                    onDoubleClick={() => onQuickLookLinkedFile(f)}
                    role="button"
                    tabIndex={0}
                    onKeyDown={(e) => {
                      if (e.key === "Enter") onSplitLinkedFile(f);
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
                      <div className="v2-mat-row__meta" title={f.relative}>
                        {f.relative}
                      </div>
                    </div>
                    <div
                      className="v2-mat-row__actions"
                      onClick={(e) => e.stopPropagation()}
                    >
                      <button
                        type="button"
                        className="v2-row-icon-btn"
                        title="复制副本放上画布"
                        onClick={() => onPlaceLinkedFile(f)}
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
                ))
              )}
            </>
          )}
        </div>
      </div>
    </WorkspacePanel>
  );
};
