import {
  useMemo,
  useCallback,
  useRef,
  useState,
  type CSSProperties,
  type ReactNode,
  type MouseEvent,
} from "react";
import { linkedAsset, type SourceKind } from "../../shared/linkedDirectories";
import { copy, formatFileSize } from "../copy";
import {
  kindLabel,
  linkedListing,
  linkedFileLabel,
  parentDirectory,
  sourceStatus,
  type DirectoryRow,
  type DirectoryView,
} from "../linkedBrowserModel";
import {
  useLinkedFolderDrop,
  type LinkedController,
} from "../useLinkedDirectories";
import type { ImageBrowseItem } from "../imageBrowseModel";
import type { BrowseCollection } from "./ImageBrowseView";
import type { GridPane } from "../workspace";
import { OpenAlongside, useWorkspace } from "./Workspace";
import type { Slide } from "./PresentationDeck";
import {
  browseNextIcon,
  browsePreviousIcon,
  browseDownIcon,
  closeIcon,
  addToCanvasIcon,
  openAlongsideIcon,
  gridViewIcon,
  projectFolderIcon,
  settingsSlidersIcon,
} from "./CoreStudioIcons";
import { LinkedDirectoryList } from "./LinkedDirectoryList";
import { SourcePreview } from "./LinkedFileCard";
import "./LinkedDirectoryBrowser.css";

export function LinkedDirectoryBrowser({
  linked,
  onManage,
  onGrid,
  pane,
  renderGrid,
}: {
  linked: LinkedController;
  onManage: (rootId?: string) => void;
  onGrid?: () => void;
  pane?: GridPane;
  renderGrid?: (
    items: ImageBrowseItem[],
    collection: BrowseCollection,
  ) => ReactNode;
}) {
  const labels = copy.linked;
  const { snapshot, command, placements } = linked;
  const workspace = useWorkspace();
  const view = pane?.view ?? linked.view;
  const localScroll = useRef({ key: "", top: 0 });
  const grid = !!renderGrid;
  const { bridge, project } = linked;
  const readImage = useCallback(
    async (id: string) => {
      if (project) return bridge.linkedPreview?.(project, id, true);
    },
    [project, bridge],
  );
  const recent = view.scope === "recent";
  const [chosen, setChosen] = useState<string[]>([]);
  const [toggled, setToggled] = useState(
    () => linked.browserMemory.current.toggled,
  );
  const lastClicked = useRef<string | null>(null);
  const roots = snapshot.roots.filter((r) => r.linked);
  const active = roots.find((r) => r.id === view.scope);
  const mode = grid
    ? view.flat
      ? "flat"
      : "grid"
    : view.thumbnails
    ? "flat"
    : "tree";
  const viewKey = JSON.stringify([
    mode,
    view.scope,
    grid ? view.relative : "",
    view.query,
    view.kind,
    view.sort,
  ]);
  const rows = useMemo(
    () => linkedListing(snapshot, view, mode, toggled),
    [snapshot, view, mode, toggled],
  );
  const gridItems = useMemo(
    () =>
      grid
        ? rows.map((row) => ({
            fileId: row.key,
            kind: row.file?.kind ?? ("folder" as const),
            aspectRatio: row.file?.kind === "image" ? 1 : 1.24,
            source: row.path,
            caption: [
              row.root.name,
              parentDirectory(row.file?.relative ?? row.folder?.relative ?? ""),
            ]
              .filter(Boolean)
              .join(" / "),
            change: row.file?.change,
            revision: row.file?.revision,
            onBoard: !!placements.get(row.key)?.length,
            unavailable: sourceStatus(row.file?.status ?? row.root.status),
            title: row.name,
            sizeLabel: row.file ? formatFileSize(row.file.size) : "",
          }))
        : [],
    [grid, rows, placements],
  );
  const gridScroll = useMemo(() => {
    const position = pane
      ? localScroll.current
      : linked.browserMemory.current.grid;
    return {
      key: viewKey,
      initialTop: position.key === viewKey ? position.top : 0,
      remember: (top: number) => {
        position.key = viewKey;
        position.top = top;
      },
    };
  }, [linked.browserMemory, viewKey, !!pane]);
  const index = useMemo(
    () => new Map(rows.map((row) => [row.key, row])),
    [rows],
  );
  const chosenSet = new Set(chosen);
  const selected = rows.filter((row) => chosenSet.has(row.key));
  const kinds = useMemo(
    () =>
      Array.from(
        new Set(snapshot.files.filter((f) => f.listed).map((f) => f.kind)),
      ).sort(),
    [snapshot],
  );
  const clear = () => {
    setChosen([]);
    lastClicked.current = null;
  };
  const update = (patch: Partial<DirectoryView>) => {
    clear();
    if (pane && workspace)
      workspace.dispatch({ type: "directory", id: pane.id, patch });
    else linked.changeView(patch);
  };
  const scope = (id: string, relative = "") => {
    update({ scope: id, relative, query: "", kind: "" });
  };
  const choose = (
    row: DirectoryRow,
    e: Pick<MouseEvent, "metaKey" | "ctrlKey" | "shiftKey">,
  ) => {
    const key = row.key;
    if (e.shiftKey && lastClicked.current && index.has(lastClicked.current)) {
      const a = rows.findIndex((r) => r.key === lastClicked.current),
        b = rows.indexOf(row);
      setChosen(
        rows.slice(Math.min(a, b), Math.max(a, b) + 1).map((r) => r.key),
      );
      return;
    }
    lastClicked.current = key;
    setChosen(
      e.metaKey || e.ctrlKey
        ? chosenSet.has(key)
          ? chosen.filter((v) => v !== key)
          : [...chosen, key]
        : [key],
    );
  };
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
  function open(
    row: DirectoryRow,
    mode: "preview" | "selection" | "side" | "pair" = "preview",
  ) {
    if (row.folder) {
      if (grid) {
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
    const slides = Array.from(getSlides().values());
    const pair = slides.filter((slide) => chosenSet.has(slide.id));
    if (workspace && (mode === "side" || mode === "pair")) {
      const visible = workspace.state.panes.filter((p) => !p.hidden);
      const source =
        pane?.id ??
        (visible.length === 1 && visible[0].kind === "canvas"
          ? "canvas"
          : undefined);
      workspace.dispatch({
        type: "open",
        files: slides,
        ids: mode === "pair" ? pair.map((file) => file.id) : [row.key],
        replace: mode === "pair" ? source : undefined,
      });
      return;
    }
    const items =
      mode === "selection" && canPair && chosenSet.has(row.key) ? pair : slides;
    linked.preview.current?.(items, items === pair ? items[0].id : row.key);
  }
  const filesOf = (list: DirectoryRow[]) =>
    list.flatMap((row) => (row.file ? [row.file.id] : []));
  const foldersOf = (list: DirectoryRow[]) =>
    list.flatMap((row) => (row.folder ? [row.folder] : []));
  const canPair =
    selected.length === 2 &&
    selected.every(
      (r) =>
        r.file && r.file.kind !== "attachment" && r.file.status === "ready",
    );
  const tile = (row: DirectoryRow, style?: CSSProperties) => {
    const { key, name, path, file, folder, root, expanded } = row;
    const isRoot = folder?.relative === "";
    const thumb = grid || view.thumbnails;
    const locations = placements.get(key)?.length ?? 0;
    const status = sourceStatus(file?.status ?? root.status);
    return (
      <div
        key={key}
        role="option"
        data-source-row={key}
        aria-selected={chosenSet.has(key)}
        className={thumb ? "linked-tile" : "linked-row"}
        data-folder={!!folder}
        title={path}
        tabIndex={0}
        aria-label={name}
        draggable={!status}
        style={
          style ??
          (!thumb
            ? { paddingInlineStart: 6 + Math.min(5, row.depth) * 13 }
            : undefined)
        }
        onDragStart={(event) => {
          const batch = chosenSet.has(key) ? selected : [row];
          if (!chosenSet.has(key)) setChosen([key]);
          linked.startDrag(
            event.dataTransfer,
            filesOf(batch),
            foldersOf(batch),
          );
        }}
        onDragEnd={linked.cancelDrag}
        onClick={(e) => {
          e.currentTarget.focus({ preventScroll: true });
          choose(row, e);
        }}
        onDoubleClick={() => open(row)}
        onKeyDown={(event) => {
          if (event.target !== event.currentTarget) return;
          if (
            event.key === "Enter" ||
            event.code === "Space" ||
            event.key === " "
          ) {
            event.preventDefault();
            event.stopPropagation();
            open(row, event.key === "Enter" ? "preview" : "selection");
          }
        }}
      >
        {folder && !thumb && (
          <button
            type="button"
            className="linked-expand"
            aria-expanded={expanded}
            aria-label={name}
            onClick={(e) => {
              e.stopPropagation();
              open(row);
            }}
          >
            {expanded ? browseDownIcon : browseNextIcon}
          </button>
        )}
        {folder ? (
          <span className="linked-folder">{projectFolderIcon}</span>
        ) : thumb && file ? (
          <SourcePreview file={file} />
        ) : file ? (
          <span className="linked-format" data-kind={file.kind}>
            {file.kind === "markdown" ? "MD" : kindLabel(file.kind)}
          </span>
        ) : null}
        <span className="linked-name">
          <span>{name}</span>
          {(thumb || (!folder && row.depth === 0)) && (
            <small>
              {(file || folder?.relative
                ? root.name + "/" + parentDirectory((file ?? folder!).relative)
                : root.path
              )?.replace(/\/$/, "")}
            </small>
          )}
        </span>
        {workspace &&
          file &&
          file.kind !== "attachment" &&
          file.status === "ready" && (
            <OpenAlongside onOpen={() => open(row, "side")} />
          )}
        <span className="linked-badges">
          {!!status ? (
            <small>{status}</small>
          ) : isRoot && root.paused ? (
            <small>{labels.paused}</small>
          ) : null}
          {file?.change && (
            <span className="linked-change" data-change={file.change}>
              {labels[file.change]}
            </span>
          )}
          {locations > 0 && (
            <button
              type="button"
              className="linked-locate"
              title={labels.locate}
              onDoubleClick={(e) => e.stopPropagation()}
              onClick={(e) => {
                e.stopPropagation();
                linked.locate(key);
              }}
            >
              {labels.onCanvas}
              {locations > 1 ? " × " + locations : ""}
            </button>
          )}
        </span>
      </div>
    );
  };
  const manageButton = (
    <button
      type="button"
      aria-label={labels.controls}
      title={labels.controls}
      aria-haspopup="dialog"
      data-primary={!roots.length || undefined}
      onClick={() => onManage(active?.id)}
    >
      {settingsSlidersIcon}
      {!roots.length && labels.controls}
    </button>
  );
  const tools = (
    <>
      <div className="linked-line linked-head">
        <select
          aria-label={labels.choose}
          value={view.scope}
          title={active?.path}
          onChange={(e) => scope(e.currentTarget.value)}
        >
          <option value="all">{labels.all}</option>
          <option value="recent">{labels.recent}</option>
          {roots.map((root) => (
            <option key={root.id} value={root.id}>
              {root.name}
              {root.paused ? " · " + labels.paused : ""}
            </option>
          ))}
        </select>
        {manageButton}
        {onGrid && (
          <button
            type="button"
            title={labels.openGrid}
            aria-label={labels.openGrid}
            onClick={onGrid}
          >
            {gridViewIcon}
          </button>
        )}
      </div>
      <div className="linked-line linked-search">
        <input
          type="search"
          placeholder={labels.search}
          aria-label={labels.search}
          value={view.query}
          onChange={(e) => update({ query: e.target.value })}
        />
      </div>
      <div className="linked-line linked-filters">
        <select
          value={view.kind}
          aria-label={labels.type}
          onChange={(e) => update({ kind: e.target.value as SourceKind | "" })}
        >
          <option value="">{labels.allTypes}</option>
          {kinds.map((kind) => (
            <option value={kind} key={kind}>
              {kindLabel(kind)}
            </option>
          ))}
        </select>
        {!recent && (
          <select
            value={view.sort}
            aria-label={labels.sort}
            onChange={(e) =>
              update({ sort: e.target.value as DirectoryView["sort"] })
            }
          >
            {(["time", "name", "type"] as const).map((sort) => (
              <option key={sort} value={sort}>
                {labels[sort]}
              </option>
            ))}
          </select>
        )}
        {grid ? (
          !recent && (
            <button
              type="button"
              aria-label={view.flat ? labels.nested : labels.flat}
              title={view.flat ? labels.nested : labels.flat}
              onClick={() => update({ flat: !view.flat })}
            >
              {view.flat ? projectFolderIcon : gridViewIcon}
            </button>
          )
        ) : (
          <button
            type="button"
            onClick={() => update({ thumbnails: !view.thumbnails })}
            aria-label={view.thumbnails ? labels.tree : labels.thumbs}
            title={view.thumbnails ? labels.tree : labels.thumbs}
          >
            {view.thumbnails ? projectFolderIcon : gridViewIcon}
          </button>
        )}
      </div>
      {active && !recent && (active.paused || active.status !== "ready") && (
        <small className="linked-status">
          {sourceStatus(active.status) || labels.paused}
        </small>
      )}
      {grid && active && (!view.flat || view.relative) && (
        <button
          type="button"
          className="linked-breadcrumb"
          aria-label={labels.browseParent}
          title={labels.browseParent}
          onClick={() =>
            scope(
              view.relative ? active.id : "all",
              parentDirectory(view.relative),
            )
          }
        >
          {browsePreviousIcon}
          {[active.name, view.relative].filter(Boolean).join(" / ")}
        </button>
      )}
    </>
  );
  const actions = (
    <div className="linked-line linked-actions">
      {selected.length ? (
        <>
          <button
            type="button"
            aria-label={labels.clear}
            title={labels.clear}
            onClick={clear}
          >
            {closeIcon}
          </button>
          <small>
            {labels.selection} {selected.length}
          </small>
          {canPair && workspace && (
            <button
              type="button"
              aria-label={copy.workspace.pair}
              title={copy.workspace.pair}
              onClick={() => open(selected[0], "pair")}
            >
              {openAlongsideIcon}
            </button>
          )}
          <button
            type="button"
            data-primary
            aria-label={labels.place}
            title={labels.place}
            onClick={() =>
              void linked.add(filesOf(selected), foldersOf(selected))
            }
          >
            {addToCanvasIcon}
          </button>
        </>
      ) : (
        <small>
          {grid ? rows.length + " " + labels.assetCount : labels.dragHint}
        </small>
      )}
    </div>
  );
  const empty = labels.emptySource;
  const header = <div className="linked-toolbar">{tools}</div>;
  const handleDrop = useLinkedFolderDrop(async (folders) => {
    for (const folder of folders) await command({ type: "link" }, folder);
    if (folders.length > 1) scope("all");
  });
  return (
    <section
      className={
        grid ? "linked-browser linked-browser--grid" : "linked-browser"
      }
      {...(!grid && handleDrop)}
      onKeyDown={(e) => e.stopPropagation()}
      onKeyDownCapture={(e) => {
        if (grid) return;
        const node = e.target as HTMLElement;
        if (node.closest("input,button,select,textarea")) return;
        if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "a") {
          e.preventDefault();
          setChosen(rows.filter((row) => row.file).map((row) => row.key));
        }
        if (e.key === "Escape") clear();
      }}
    >
      {!roots.length && !grid ? (
        <div className="linked-empty">
          {projectFolderIcon}
          <strong>{labels.empty}</strong>
          <p>{labels.emptyBody}</p>
          {manageButton}
        </div>
      ) : renderGrid ? (
        renderGrid(gridItems, {
          scroll: gridScroll,
          paneId: pane?.id,
          toolbar: tools,
          empty: !roots.length ? (
            <div className="linked-empty">
              {projectFolderIcon}
              <strong>{labels.empty}</strong>
              <p>{labels.emptyBody}</p>
            </div>
          ) : (
            <>
              {active && active.status !== "ready"
                ? sourceStatus(active.status)
                : empty}
              {(view.query || view.kind) && (
                <button
                  type="button"
                  onClick={() => update({ query: "", kind: "" })}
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
        })
      ) : (
        <>
          {header}
          <LinkedDirectoryList
            key={viewKey}
            rows={rows}
            thumbnails={view.thumbnails}
            showPath={recent || !!view.query.trim() || !!view.kind}
            position={linked.browserMemory.current.sidebar}
            viewKey={viewKey}
            renderRow={tile}
            empty={empty}
            onChoose={choose}
          />
          {actions}
        </>
      )}
    </section>
  );
}
