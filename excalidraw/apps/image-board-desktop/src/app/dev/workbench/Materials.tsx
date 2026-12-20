import { useCallback, useState } from "react";
import type { GridPane } from "../../workspace";
import { WorkspacePanel, useWorkspace } from "../../components/Workspace";
import { MaterialsHeader } from "../../components/MaterialsHeader";
import { ImageBrowseView } from "../../components/ImageBrowseView";
import type { CanvasPlacement } from "../../components/CanvasPlacementButton";
import { createImageAssetThumbnailStore } from "../../imageAssetThumbnailStore";
import {
  gridViewIcon,
  settingsSlidersIcon,
  checkIcon,
} from "../../components/CoreStudioIcons";
import {
  byId,
  sourceNames,
  type Material,
  type Source,
  type Catalog,
} from "./assets";
import { dragFormat } from "./Board";

export interface BrowserState {
  source: Source;
  query: string;
  kind: "all" | "image" | "html" | "markdown";
}
export const emptyView: BrowserState = {
  source: "project",
  kind: "all",
  query: "",
};
const types = {
  all: "全部类型",
  image: "图片",
  html: "HTML 演示",
  markdown: "Markdown",
};
const sources = ["project", "recent", "all", "samples", "library"] as const;
export type BrowserActions = {
  catalog: Catalog;
  preview: (item: Material) => void;
  placement: (items: Material[]) => CanvasPlacement;
  settings: () => void;
  copyText: (text: string) => void;
};
export interface MaterialsProps extends BrowserActions {
  pane: GridPane;
  view: BrowserState;
  change: (view: BrowserState) => void;
  activeSources: Source[];
}

export function MaterialThumb({ item }: { item: Material }) {
  if (item.url) return <img alt="" draggable={false} src={item.url} />;
  if (item.kind === "html")
    return (
      <div className="lab-thumb-story">
        <img src={byId("radio")!.url} draggable={false} alt="" />
        <b>01</b>
      </div>
    );
  return (
    <div className="lab-thumb-note">
      <b>Md</b>
      <span>{item.inline?.slice(2, 92)}</span>
    </div>
  );
}

// Only the catalog, drag payload and actions are examples. Exercise the desktop
// collection, layout, selection, preview and header directly in the lab.
export function Materials({
  catalog,
  pane,
  view,
  change,
  preview,
  placement,
  copyText,
  settings,
  activeSources,
}: MaterialsProps) {
  const workspace = useWorkspace()!;
  const [store] = useState(createImageAssetThumbnailStore);
  const source = view.source;
  const readPhoto = useCallback(
    async (id: string) => catalog.byId(id)?.url,
    [catalog],
  );
  const items = catalog.items.filter(
    (m) =>
      (m.sourceId === "project"
        ? source === "project"
        : activeSources.includes(m.sourceId) &&
          (source === m.sourceId ||
            source === "all" ||
            (source === "recent" && !!m.change))) &&
      (view.kind === "all" || view.kind === m.kind) &&
      m.name.toLowerCase().includes(view.query.toLowerCase().trim()),
  );

  const list = !pane.gallery;
  const locate = (id: string) => {
    const item = catalog.byId(id);
    if (item) placement([item]).locate?.();
  };
  const open = (id: string) => {
    const item = catalog.byId(id);
    if (item) preview(item);
  };
  const tiles = items.map((item) => ({
    fileId: item.id,
    title: item.name,
    kind: item.kind,
    source: item.source,
    caption: item.url
      ? item.width + " × " + item.height
      : item.kind === "html"
      ? "HTML 演示"
      : "Markdown",
    sizeLabel: "",
    aspectRatio: item.width / item.height,
    onBoard: placement([item]).onBoard,
    change:
      item.change === "修改"
        ? ("modified" as const)
        : item.change
        ? ("added" as const)
        : undefined,
  }));
  return (
    <WorkspacePanel
      pane={pane}
      actions={
        <MaterialsHeader
          sources={sources
            .filter(
              (id) =>
                !["library", "samples"].includes(id) ||
                activeSources.includes(id),
            )
            .map((id) => ({ id, label: sourceNames[id] }))}
          source={source}
          choose={(id) => change({ ...emptyView, source: id as Source })}
          manage={settings}
          query={view.query}
          search={(query) => change({ ...view, query })}
          list={list}
          toggle={() => workspace.dispatch({ type: "toggleView" })}
          filtered={view.kind !== "all"}
          filters={(dismiss) =>
            (Object.keys(types) as BrowserState["kind"][]).map((kind) => (
              <button
                key={kind}
                type="button"
                aria-pressed={view.kind === kind}
                onClick={() => {
                  change({ ...view, kind });
                  dismiss();
                }}
              >
                {kind === "all" ? settingsSlidersIcon : gridViewIcon}
                <span>{types[kind]}</span>
                {view.kind === kind && checkIcon}
              </button>
            ))
          }
        />
      }
    >
      <section className="linked-browser">
        <ImageBrowseView
          embeddedInTopbar
          items={tiles}
          imageRecords={{}}
          projectPath="workbench-demo"
          thumbnailStore={store}
          onVisibleFileIdsChange={() => {}}
          readOriginal={readPhoto}
          onLocateImage={locate}
          onBackToCanvas={() => {}}
          onCopyText={copyText}
          onCopyColor={copyText}
          collection={{
            list,
            paneId: pane.id,
            scroll: {
              key: JSON.stringify(view),
              initialTop: 0,
              remember: () => {},
            },
            empty: (
              <button type="button" onClick={() => change(emptyView)}>
                返回项目素材
              </button>
            ),
            slides: () => new Map(items.map((item) => [item.id, item])),
            preview: (_, id) => open(id),
            open,
            locate,
            add: (ids) =>
              placement(ids.flatMap((id) => catalog.byId(id) ?? [])).add(),
            startDrag: (data, ids) => {
              data.effectAllowed = "copy";
              data.setData(dragFormat, ids.join(","));
            },
            cancelDrag: () => {},
            readImage: readPhoto,
            renderPreview: (tile) => (
              <MaterialThumb item={catalog.byId(tile.fileId)!} />
            ),
          }}
        />
      </section>
    </WorkspacePanel>
  );
}
