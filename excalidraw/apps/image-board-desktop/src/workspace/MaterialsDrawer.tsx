import React from "react";
import type { KernelHttpClient } from "../client/kernelClient";
import type { LinkedDirectorySnapshot, LinkedFileEntry } from "../client/types";
import {
  addToCanvasIcon,
  openAlongsideIcon,
  projectFolderIcon,
  quickLookIcon,
} from "../shell/CoreStudioIcons";
import { AssetThumb } from "./AssetThumb";

export type DrawerTab = "canvas" | "linked";

export interface CanvasMaterialItem {
  id: string;
  elementId: string;
  fileId?: string;
  assetRef?: string;
  markdown?: string;
  kind: "image" | "html" | "markdown";
  title: string;
  meta: string;
  revision?: string;
}

export interface MaterialsDrawerProps {
  open: boolean;
  tab: DrawerTab;
  onTabChange: (tab: DrawerTab) => void;
  search: string;
  onSearchChange: (q: string) => void;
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
  onUnlinkDirectory: (rootId: string) => void;
  onRefreshLinked: () => void;
  onPlaceLinkedFile: (file: LinkedFileEntry) => void;
  onSplitLinkedFile: (file: LinkedFileEntry) => void;
  onQuickLookLinkedFile: (file: LinkedFileEntry) => void;
}

export const MaterialsDrawer: React.FC<MaterialsDrawerProps> = ({
  open,
  tab,
  onTabChange,
  search,
  onSearchChange,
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
  onUnlinkDirectory,
  onRefreshLinked,
  onPlaceLinkedFile,
  onSplitLinkedFile,
  onQuickLookLinkedFile,
}) => {
  const q = search.trim().toLocaleLowerCase();
  const filteredCanvas = q
    ? canvasItems.filter((i) => i.title.toLocaleLowerCase().includes(q))
    : canvasItems;
  const filteredLinked = q
    ? linked.files.filter(
        (f) =>
          f.name.toLocaleLowerCase().includes(q) ||
          f.relative.toLocaleLowerCase().includes(q),
      )
    : linked.files;

  return (
    <aside className={`v2-drawer ${open ? "is-open" : "is-closed"}`}>
      <div className="v2-drawer__inner">
        <div className="v2-drawer__tabs" role="tablist">
          <button
            type="button"
            role="tab"
            aria-selected={tab === "canvas"}
            className={tab === "canvas" ? "is-active" : ""}
            onClick={() => onTabChange("canvas")}
          >
            画布素材 ({canvasItems.length})
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={tab === "linked"}
            className={tab === "linked" ? "is-active" : ""}
            onClick={() => {
              onTabChange("linked");
              onRefreshLinked();
            }}
          >
            关联目录 ({linked.files.length})
          </button>
        </div>

        <div className="v2-drawer__search">
          <input
            type="search"
            placeholder={tab === "canvas" ? "搜索画布素材…" : "搜索目录文件…"}
            value={search}
            onChange={(e) => onSearchChange(e.target.value)}
          />
          {tab === "linked" && isDesktop && (
            <button
              type="button"
              className="v2-small-btn"
              title="关联本地素材目录"
              onClick={onLinkDirectory}
            >
              + 目录
            </button>
          )}
        </div>

        <div className="v2-drawer__list">
          {tab === "canvas" ? (
            filteredCanvas.length === 0 ? (
              <p className="v2-muted">画布暂无图片或卡片</p>
            ) : (
              filteredCanvas.map((item) => {
                const isSel = selectedIds.includes(item.elementId);
                return (
                  <div
                    key={item.id}
                    className={`v2-mat-row ${isSel ? "is-selected" : ""}`}
                    onClick={() => onLocateCanvasItem(item)}
                    role="button"
                    tabIndex={0}
                    onKeyDown={(e) => {
                      if (e.key === "Enter" || e.key === " ") {
                        e.preventDefault();
                        onLocateCanvasItem(item);
                      }
                    }}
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
                      <div className={`v2-thumb v2-thumb--kind v2-thumb--${item.kind}`}>
                        <span>{item.kind === "html" ? "HTML" : "MD"}</span>
                      </div>
                    )}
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
                        title="在分栏中并排打开"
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
          ) : (
            <>
              {linked.roots.length > 0 && (
                <div className="v2-linked-roots">
                  {linked.roots.map((r) => (
                    <div key={r.id} className="v2-linked-root">
                      <span className="v2-linked-root__name" title={r.path || r.name}>
                        {projectFolderIcon}
                        <span>
                          {r.name} ({r.fileCount})
                        </span>
                      </span>
                      {isDesktop && (
                        <button
                          type="button"
                          onClick={() => onUnlinkDirectory(r.id)}
                        >
                          取消关联
                        </button>
                      )}
                    </div>
                  ))}
                </div>
              )}
              {filteredLinked.length === 0 ? (
                <p className="v2-muted">
                  {linked.roots.length === 0
                    ? "尚未关联目录。点击右上角「+ 目录」或让 Agent 投递文件自动关联。"
                    : "该目录下暂无可预览素材"}
                </p>
              ) : (
                filteredLinked.map((f) => (
                  <div
                    key={f.id}
                    className="v2-mat-row"
                    onClick={() => onSplitLinkedFile(f)}
                    role="button"
                    tabIndex={0}
                    onKeyDown={(e) => {
                      if (e.key === "Enter") onSplitLinkedFile(f);
                    }}
                  >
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
                      <div className={`v2-thumb v2-thumb--kind v2-thumb--${f.kind}`}>
                        <span>{f.kind === "html" ? "HTML" : "MD"}</span>
                      </div>
                    )}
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
    </aside>
  );
};
