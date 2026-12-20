import { useEffect, useMemo, useState, type ReactNode } from "react";
import type { DesktopBridgeApi } from "../../shared/desktopBridgeTypes";
import { previewKindForFile } from "../../shared/projectDocumentAsset";
import type { ImageRecordMap } from "../../shared/projectTypes";
import { copy } from "../copy";
import type { ImageBrowseItem } from "../imageBrowseModel";
import { kindLabel } from "../linkedBrowserModel";
import {
  assetSlideMap,
  filterProjectAssets,
  initialAssetView,
  imageSourceFilters,
  projectAssetFilters,
  type AssetView,
  type ProjectAssetItem,
  type FileAssetListItem,
} from "../projectAssetList";
import type { GridPane } from "../workspace";
import { useWorkspace } from "./Workspace";
import type { BrowseCollection } from "./Gallery";
import type { Slide, OpenLinkedPreview } from "./PresentationDeck";
import { usePresentationCover } from "./NativePresentationPage";
import { fileIcon, audioIcon } from "./CoreStudioIcons";

type ProjectSource = { project: string; bridge: DesktopBridgeApi };
function FilePreview({
  project,
  bridge,
  file,
}: ProjectSource & { file: FileAssetListItem }) {
  const { asset, summary } = file;
  const kind =
    file.kind === "attachment" ? previewKindForFile(file.title) : file.kind;
  const cover = usePresentationCover(
    kind === "html" ? bridge : undefined,
    project,
    asset,
  );
  const [preview, setPreview] = useState("");
  const text = kind === "markdown" || kind === "text";
  useEffect(() => {
    if (summary !== undefined || (!text && kind !== "pdf" && kind !== "video"))
      return;
    let active = true;
    void bridge
      .accessDocument?.(project, asset, text ? "read-text" : "thumbnail")
      .then(
        (value) => {
          if (active) setPreview(text ? value.slice(0, 480) : value);
        },
        () => {
          if (active) setPreview("");
        },
      );
    return () => {
      active = false;
    };
  }, [project, bridge, asset, kind, summary, text]);
  const src = kind === "html" ? cover : preview;
  return (
    <span className="linked-preview" data-kind={kind}>
      {text && (summary || preview) ? (
        <span className="linked-preview__text">{summary ?? preview}</span>
      ) : src?.startsWith("data:image/") ? (
        <img alt="" src={src} draggable={false} />
      ) : kind === "audio" ? (
        audioIcon
      ) : kind === "attachment" ? (
        fileIcon
      ) : (
        <span className="linked-preview__format">{kindLabel(kind)}</span>
      )}
    </span>
  );
}

export function ProjectGallery({
  pane,
  items,
  records,
  onCanvas,
  project,
  bridge,
  getSlides,
  preview,
  actions,
  renderGrid,
  notify,
}: ProjectSource & {
  pane: GridPane;
  items: readonly ProjectAssetItem[];
  records: ImageRecordMap;
  onCanvas: ReadonlySet<string>;
  getSlides: () => Slide[];
  preview: OpenLinkedPreview;
  actions: Pick<
    BrowseCollection,
    "add" | "locate" | "startDrag" | "cancelDrag"
  >;
  renderGrid: (
    items: ImageBrowseItem[],
    collection: BrowseCollection,
  ) => ReactNode;
  notify: (message: string) => void;
}) {
  const workspace = useWorkspace();
  const view = pane.assets ?? initialAssetView;
  const update = (patch: Partial<AssetView>) =>
    workspace?.dispatch({
      type: "assets",
      id: pane.id,
      assets: { ...view, ...patch },
    });
  const filtered = useMemo(
    () => filterProjectAssets(items, view.filter, view.query, view.imageSource),
    [items, view],
  );
  const byId = useMemo(
    () => new Map(filtered.map((item) => [item.id, item])),
    [filtered],
  );
  const tiles = useMemo(
    () =>
      filtered.map((item): ImageBrowseItem => {
        const common = {
          fileId: item.id,
          title: item.title,
          sizeLabel: item.sizeLabel,
        };
        if ("fileId" in item) {
          const record = records[item.fileId];
          return {
            ...common,
            kind: "image",
            caption: [item.sourceLabel, item.sizeLabel]
              .filter(Boolean)
              .join(" · "),
            source: [item.sourceLabel, record?.assetPath || item.fileId].join(
              " / ",
            ),
            aspectRatio:
              record?.width > 0 && record.height > 0
                ? record.width / record.height
                : 1,
            onBoard: onCanvas.has(item.fileId),
          };
        }
        const kind =
          item.kind === "attachment"
            ? previewKindForFile(item.title)
            : item.kind;
        return {
          ...common,
          kind,
          source: copy.workbench.assets + " / " + item.asset,
          caption: [kindLabel(kind), item.sizeLabel]
            .filter(Boolean)
            .join(" · "),
          aspectRatio:
            kind === "pdf"
              ? 0.78
              : kind === "html" || kind === "video"
              ? 1.5
              : 1.24,
          onBoard: !!item.elementIds.length,
        };
      }),
    [filtered, records, onCanvas],
  );
  return (
    <section
      className="linked-browser linked-browser--grid"
      onKeyDown={(e) => e.stopPropagation()}
    >
      {renderGrid(tiles, {
        paneId: pane.id,
        scroll: {
          key: JSON.stringify(view),
          initialTop: 0,
          remember: () => {},
        },
        toolbar: (
          <>
            <div className="linked-line linked-search">
              <input
                type="search"
                aria-label={copy.workbench.search}
                placeholder={copy.workbench.search}
                value={view.query}
                onChange={(e) => update({ query: e.currentTarget.value })}
              />
            </div>
            <div className="linked-line linked-filters">
              <select
                value={view.filter}
                aria-label={copy.linked.type}
                onChange={(e) =>
                  update({
                    filter: e.currentTarget.value as AssetView["filter"],
                  })
                }
              >
                {projectAssetFilters.map(([value, label]) => (
                  <option key={value} value={value}>
                    {label}
                  </option>
                ))}
              </select>
              {view.filter === "image" && (
                <select
                  value={view.imageSource}
                  aria-label={copy.workbench.imageSource}
                  onChange={(e) =>
                    update({
                      imageSource: e.currentTarget
                        .value as AssetView["imageSource"],
                    })
                  }
                >
                  {imageSourceFilters.map(([value, label]) => (
                    <option key={value} value={value}>
                      {label}
                    </option>
                  ))}
                </select>
              )}
            </div>
          </>
        ),
        empty: !items.length ? (
          copy.browse.emptyLibrary
        ) : (
          <>
            {copy.linked.emptySource}
            <button type="button" onClick={() => update(initialAssetView)}>
              {copy.browse.clearFilters}
            </button>
          </>
        ),
        slides: () => assetSlideMap(filtered, getSlides()),
        preview,
        open: (id) => {
          const item = byId.get(id);
          if (item?.kind === "attachment" && bridge.accessDocument)
            void bridge
              .accessDocument(project, item.asset, "open")
              .catch(() => notify(copy.workbench.fileUnavailable));
          else notify(copy.workbench.fileUnavailable);
        },
        renderPreview: ({ fileId }) => {
          const file = byId.get(fileId);
          return file && "asset" in file ? (
            <FilePreview project={project} bridge={bridge} file={file} />
          ) : null;
        },
        ...actions,
      })}
    </section>
  );
}
