import { useMemo, useCallback, useState, type ReactNode } from "react";
import { linkedAsset } from "../../shared/linkedDirectories";
import { copy, formatFileSize } from "../copy";
import {
  kindLabel,
  linkedListing,
  linkedFileLabel,
  parentDirectory,
  sourceStatus,
  type DirectoryRow,
} from "../linkedBrowserModel";
import type { LinkedController } from "../useLinkedDirectories";
import type { ImageBrowseItem } from "../imageBrowseModel";
import type { BrowseCollection } from "./ImageBrowseView";
import { materialsId } from "../workspace";
import type { Slide } from "./PresentationDeck";
import {
  browsePreviousIcon,
  projectFolderIcon,
  settingsGearIcon,
} from "./CoreStudioIcons";
import { SourcePreview } from "./LinkedFileCard";

export function LinkedDirectoryBrowser({
  linked,
  onManage,
  list,
  renderGrid,
}: {
  linked: LinkedController;
  onManage: (rootId?: string) => void;
  list: boolean;
  renderGrid: (
    items: ImageBrowseItem[],
    collection: BrowseCollection,
  ) => ReactNode;
}) {
  const labels = copy.linked;
  const { snapshot, view, placements } = linked;
  const { bridge, project } = linked;
  const readImage = useCallback(
    async (id: string) => {
      if (project) return bridge.linkedPreview?.(project, id, true);
    },
    [project, bridge],
  );
  const recent = view.scope === "recent";
  const [toggled, setToggled] = useState(
    () => linked.browserMemory.current.toggled,
  );
  const roots = snapshot.roots.filter((r) => r.linked);
  const active = roots.find((r) => r.id === view.scope);
  const mode = view.flat || recent ? "flat" : list ? "tree" : "grid";
  const viewKey = JSON.stringify(view);
  const rows = useMemo(
    () => linkedListing(snapshot, view, mode, toggled),
    [snapshot, view, mode, toggled],
  );
  const gridItems = useMemo(
    () =>
      rows.map((row) => ({
        depth: row.depth,
        expanded: row.expanded,
        fileId: row.key,
        kind: row.file?.kind ?? ("folder" as const),
        aspectRatio: row.file?.kind === "image" ? 1 : 1.24,
        source: row.path,
        caption: [
          row.root.name,
          parentDirectory(row.file?.relative ?? row.folder?.relative ?? ""),
        ]
          .filter(Boolean)
          .join("/"),
        change: row.file?.change,
        revision: row.file?.revision,
        onBoard: !!placements.get(row.key)?.length,
        unavailable: sourceStatus(row.file?.status ?? row.root.status),
        title: row.name,
        sizeLabel: row.file ? formatFileSize(row.file.size) : "",
      })),
    [rows, placements],
  );
  const gridScroll = useMemo(() => {
    const position = linked.browserMemory.current.grid;
    return {
      key: viewKey,
      initialTop: position.key === viewKey ? position.top : 0,
      remember: (top: number) => {
        position.key = viewKey;
        position.top = top;
      },
    };
  }, [linked.browserMemory, viewKey]);
  const index = useMemo(
    () => new Map(rows.map((row) => [row.key, row])),
    [rows],
  );
  const scope = (id: string, relative = "") =>
    linked.changeView({ scope: id, relative, query: "", kind: "" });
  function getSlides() {
    const slides = new Map<string, Slide>();
    for (const { file, root } of rows) {
      if (!file || file.kind === "attachment" || file.status !== "ready")
        continue;
      slides.set(file.id, {
        id: file.id,
        kind: file.kind,
        ...linkedFileLabel(file, root),
        asset: linkedAsset(file.id),
      });
    }
    return slides;
  }
  function open(row: DirectoryRow) {
    if (row.folder) {
      if (!list) {
        scope(row.root.id, row.folder.relative);
        return;
      }
      const next = new Set(toggled);
      if (!next.delete(row.key)) next.add(row.key);
      linked.browserMemory.current.toggled = next;
      setToggled(next);
      return;
    }
    if (
      row.file?.kind === "attachment" &&
      row.file.status === "ready" &&
      project &&
      bridge.accessDocument
    ) {
      void bridge
        .accessDocument(project, linkedAsset(row.file.id), "open")
        .catch(() => linked.notify(labels.noPreview));
      return;
    }
    if (row.file?.kind === "attachment" || row.file?.status !== "ready") {
      linked.notify(
        row.file
          ? sourceStatus(row.file.status) || labels.noPreview
          : labels.noPreview,
      );
      return;
    }
  }
  const filesOf = (list: DirectoryRow[]) =>
    list.flatMap((row) => (row.file ? [row.file.id] : []));
  const foldersOf = (list: DirectoryRow[]) =>
    list.flatMap((row) => (row.folder ? [row.folder] : []));
  return renderGrid(gridItems, {
    list,
    scroll: gridScroll,
    paneId: materialsId,
    toolbar: (
      <>
        {active && (active.paused || active.status !== "ready") && (
          <button
            type="button"
            className="material-notice"
            onClick={() => onManage(active.id)}
          >
            {settingsGearIcon}
            {sourceStatus(active.status) || labels.paused}
          </button>
        )}
        {active && !recent && (!view.flat || view.relative) && (
          <button
            type="button"
            className="material-notice"
            title={[active.name, view.relative].filter(Boolean).join("/")}
            aria-label={labels.browseParent}
            onClick={() =>
              scope(
                view.relative ? active.id : "all",
                parentDirectory(view.relative),
              )
            }
          >
            {browsePreviousIcon}
            <span>
              {[active.name, view.relative].filter(Boolean).join(" / ")}
            </span>
          </button>
        )}
      </>
    ),
    empty: !roots.length ? (
      <div className="linked-empty">
        {projectFolderIcon}
        <strong>{labels.empty}</strong>
        <p>{labels.emptyBody}</p>
        <button type="button" onClick={() => onManage()}>
          {settingsGearIcon}
          {labels.controls}
        </button>
      </div>
    ) : (
      <>
        {active && active.status !== "ready"
          ? sourceStatus(active.status)
          : labels.emptySource}
        {(view.query || view.kind) && (
          <button
            type="button"
            onClick={() => linked.changeView({ query: "", kind: "" })}
          >
            {copy.browse.clearFilters}
          </button>
        )}
      </>
    ),
    slides: getSlides,
    readImage,
    preview: (items, id) => linked.preview.current?.(items, id),
    open: (id) => open(index.get(id)!),
    locate: linked.locate,
    add: (ids) => {
      const batch = ids.map((id) => index.get(id)!);
      return linked.addFromPreview(filesOf(batch), foldersOf(batch));
    },
    startDrag: (data, ids) => {
      const batch = ids.map((id) => index.get(id)!);
      linked.startDrag(data, filesOf(batch), foldersOf(batch));
    },
    cancelDrag: linked.cancelDrag,
    renderPreview: ({ fileId }) => {
      const row = index.get(fileId)!;
      return row.file ? (
        <SourcePreview file={row.file} />
      ) : (
        <span className="linked-folder">{projectFolderIcon}</span>
      );
    },
  });
}
