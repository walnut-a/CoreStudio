import {
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type ReactNode,
  type MouseEvent,
} from "react";
import {
  linkedAsset,
  sourceName,
  type LinkedRoot,
  type SourceKind,
} from "../../shared/linkedDirectories";
import { copy, formatFileSize } from "../copy";
import {
  kindLabel,
  linkedListing,
  parentDirectory,
  sourceStatus,
  type DirectoryRow,
  type DirectoryView,
} from "../linkedBrowserModel";
import type { LinkedController } from "../useLinkedDirectories";
import type { ImageBrowseItem } from "../imageBrowseModel";
import type { BrowseCollection } from "./ImageBrowseView";
import type { Slide } from "./PresentationDeck";
import {
  browseNextIcon,
  browsePreviousIcon,
  browseDownIcon,
  closeIcon,
  gridViewIcon,
  plusIcon,
  projectFolderIcon,
  settingsSlidersIcon,
} from "./CoreStudioIcons";
import { LinkedDirectoryList } from "./LinkedDirectoryList";
import { SourcePreview } from "./LinkedFileCard";
import "./LinkedDirectoryBrowser.css";

function DirectorySettings({
  linked,
  root,
  close,
}: {
  linked: LinkedController;
  root?: LinkedRoot;
  close: () => void;
}) {
  const { command, counts, busy, placements } = linked;
  const labels = copy.linked;
  const [rules, setRules] = useState(root?.rules);
  const [name, setName] = useState(root?.name ?? "");
  const [confirm, setConfirm] = useState(false);
  return (
    <div className="linked-settings">
      <div className="linked-line">
        <strong>{root?.name ?? labels.controls}</strong>
        <button type="button" aria-label={labels.dismiss} onClick={close}>
          {closeIcon}
        </button>
      </div>
      <div className="linked-line linked-wrap">
        <button
          type="button"
          onClick={() => void command({ type: "rescan", rootId: root?.id })}
        >
          {labels.rescan}
        </button>
        <button
          type="button"
          disabled={root ? !counts.byRoot.has(root.id) : !counts.total}
          onClick={() =>
            void command({
              type: "read",
              ids: root
                ? linked.snapshot.files
                    .filter((f) => f.rootId === root.id && f.change)
                    .map((f) => f.id)
                : undefined,
            })
          }
        >
          {labels.markAll}
        </button>
        <button
          type="button"
          disabled={busy || !placements.size}
          onClick={() => void linked.collect(true)}
        >
          {busy ? labels.busy : labels.collect}
        </button>
      </div>
      {root && rules && (
        <>
          <small className="linked-path">
            {root.path ?? labels.sourceUnbound}
          </small>
          <div className="linked-line linked-wrap">
            <button
              type="button"
              onClick={() =>
                void command({
                  type: "configure",
                  rootId: root.id,
                  options: { paused: !root.paused },
                })
              }
            >
              {root.paused ? labels.resume : labels.pause}
            </button>
            <button
              type="button"
              onClick={() =>
                void command({ type: "relocate", rootId: root.id })
              }
            >
              {labels.relocate}
            </button>
            <button type="button" onClick={() => setConfirm(true)}>
              {labels.remove}
            </button>
          </div>
          {confirm && (
            <div className="linked-line linked-wrap">
              <small>{labels.removeHint}</small>
              <button type="button" onClick={() => setConfirm(false)}>
                {labels.cancel}
              </button>
              <button
                type="button"
                data-primary
                onClick={async () => {
                  if (await command({ type: "unlink", rootId: root.id }))
                    close();
                }}
              >
                {labels.remove}
              </button>
            </div>
          )}
          <label>
            {labels.sourceTitle}
            <input
              maxLength={120}
              value={name}
              onChange={(e) => setName(e.target.value)}
            />
          </label>
          <div className="linked-line linked-wrap">
            {(["recursive", "all"] as const).map((key) => (
              <label key={key}>
                <input
                  type="checkbox"
                  checked={rules[key]}
                  onChange={(e) =>
                    setRules({ ...rules, [key]: e.target.checked })
                  }
                />
                {key === "all" ? labels.showAll : labels.recursive}
              </label>
            ))}
          </div>
          {(
            [
              "includeTypes",
              "excludeTypes",
              "includePaths",
              "excludePaths",
            ] as const
          ).map((key) => (
            <label key={key}>
              {labels[key]}
              <input
                value={rules[key]}
                placeholder={
                  key.endsWith("Types") ? "png, jpg, html" : "**/*.tmp"
                }
                onChange={(e) => setRules({ ...rules, [key]: e.target.value })}
              />
            </label>
          ))}
          <small>{labels.rulesHint}</small>
          <div className="linked-line">
            <button type="button" onClick={close}>
              {labels.cancel}
            </button>
            <button
              type="button"
              data-primary
              onClick={async () => {
                if (
                  await command({
                    type: "configure",
                    rootId: root.id,
                    options: { name, rules },
                  })
                )
                  close();
              }}
            >
              {labels.save}
            </button>
          </div>
        </>
      )}
    </div>
  );
}

export function LinkedDirectoryBrowser({
  linked,
  onGrid,
  renderGrid,
}: {
  linked: LinkedController;
  onGrid?: () => void;
  renderGrid?: (
    items: ImageBrowseItem[],
    collection: BrowseCollection,
  ) => ReactNode;
}) {
  const labels = copy.linked;
  const { view, changeView, snapshot, counts, command, placements } = linked;
  const grid = !!renderGrid;
  const recent = view.scope === "recent";
  const [settings, setSettings] = useState(false);
  const [chosen, setChosen] = useState<string[]>([]);
  const [toggled, setToggled] = useState(
    () => linked.browserMemory.current.toggled,
  );
  const lastClicked = useRef<string | null>(null);
  const [over, setOver] = useState(false);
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
            aspectRatio: 1.24,
            title: row.name,
            sizeLabel: row.file ? formatFileSize(row.file.size) : "",
          }))
        : [],
    [grid, rows],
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
  const selected = chosen.flatMap((id) => index.get(id) ?? []);
  const chosenSet = new Set(chosen);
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
    changeView(patch);
  };
  const scope = (id: string, relative = "") => {
    update({ scope: id, relative, query: "", kind: "" });
    setSettings(false);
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
  function open(row: DirectoryRow, compare = false) {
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
    if (row.file?.kind === "attachment" || row.file?.status !== "ready") {
      linked.notify(
        row.file
          ? sourceStatus(row.file.status) || labels.noPreview
          : labels.noPreview,
      );
      return;
    }
    const slides: Slide[] = [];
    for (const { file } of compare ? selected : rows) {
      if (!file || file.kind === "attachment" || file.status !== "ready")
        continue;
      slides.push({
        id: file.id,
        kind: file.kind,
        name: sourceName(file),
        asset: linkedAsset(file.id),
      });
    }
    linked.preview.current?.(slides, row.key, compare);
  }
  const filesOf = (list: DirectoryRow[]) =>
    list.flatMap((row) => (row.file ? [row.file.id] : []));
  const foldersOf = (list: DirectoryRow[]) =>
    list.flatMap((row) => (row.folder ? [row.folder] : []));
  const compare =
    selected.length === 2 &&
    selected.every(
      (r) =>
        r.file && r.file.kind !== "attachment" && r.file.status === "ready",
    );
  const tile = (row: DirectoryRow, style?: CSSProperties) => {
    const { key, name, path, file, folder, root, expanded } = row;
    const isRoot = folder?.relative === "";
    const thumb = grid || view.thumbnails;
    const unread = isRoot ? counts.byRoot.get(root.id) : 0;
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
            open(row);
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
        <span className="linked-badges">
          {!!status ? (
            <small>{status}</small>
          ) : isRoot && root.paused ? (
            <small>{labels.paused}</small>
          ) : null}
          {!!unread && <span className="linked-count">{unread}</span>}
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
  const addButton = (
    <button
      type="button"
      aria-label={labels.addDirectory}
      title={labels.addDirectory}
      data-primary={!roots.length || undefined}
      onClick={() => void command({ type: "link" })}
    >
      {plusIcon}
      {!roots.length && labels.addDirectory}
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
          <option value="recent">
            {labels.recent}
            {counts.total ? " · " + counts.total : ""}
          </option>
          {roots.map((root) => (
            <option key={root.id} value={root.id}>
              {root.name}
              {root.paused ? " · " + labels.paused : ""}
              {counts.byRoot.has(root.id)
                ? " · " + counts.byRoot.get(root.id)
                : ""}
            </option>
          ))}
        </select>
        {addButton}
        <button
          type="button"
          title={labels.controls}
          aria-label={labels.controls}
          aria-expanded={settings}
          onClick={() => setSettings(!settings)}
        >
          {settingsSlidersIcon}
        </button>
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
        {recent && (
          <button
            type="button"
            disabled={!counts.total}
            onClick={() => void command({ type: "read" })}
          >
            {labels.markAll}
          </button>
        )}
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
            <button type="button" onClick={() => update({ flat: !view.flat })}>
              {view.flat ? labels.nested : labels.flat}
            </button>
          )
        ) : (
          <button
            type="button"
            onClick={() => update({ thumbnails: !view.thumbnails })}
          >
            {view.thumbnails ? labels.tree : labels.thumbs}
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
      {settings && (
        <DirectorySettings
          linked={linked}
          root={active}
          key={view.scope}
          close={() => setSettings(false)}
        />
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
          {compare && (
            <button type="button" onClick={() => open(selected[0], true)}>
              {copy.htmlPresentation.deck.splitCompare}
            </button>
          )}
          <button
            type="button"
            data-primary
            onClick={() =>
              void linked.add(filesOf(selected), foldersOf(selected))
            }
          >
            {labels.place}
          </button>
        </>
      ) : (
        <small>
          {grid ? rows.length + " " + labels.assetCount : labels.dragHint}
        </small>
      )}
    </div>
  );
  const empty = recent ? labels.noUpdates : labels.emptySource;
  const header = (
    <div className="linked-toolbar">
      {tools}
      {grid && actions}
    </div>
  );
  const handleDrop = !grid
    ? {
        onDragOver: (e: React.DragEvent) => {
          if (!e.dataTransfer.types.includes("Files")) return;
          e.preventDefault();
          e.stopPropagation();
          setOver(true);
        },
        onDragLeave: () => setOver(false),
        onDrop: async (e: React.DragEvent) => {
          e.preventDefault();
          e.stopPropagation();
          setOver(false);
          const folders = Array.from(e.dataTransfer.files);
          for (const folder of folders) await command({ type: "link" }, folder);
          if (folders.length > 1) scope("all");
        },
      }
    : undefined;
  return (
    <section
      className={
        grid ? "linked-browser linked-browser--grid" : "linked-browser"
      }
      data-drop={over}
      {...handleDrop}
      onKeyDown={(e) => e.stopPropagation()}
      onKeyDownCapture={(e) => {
        if (e.key === "Escape" && settings) {
          e.stopPropagation();
          e.preventDefault();
          setSettings(false);
          return;
        }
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
          {addButton}
          {!!placements.size && (
            <button
              type="button"
              disabled={linked.busy}
              onClick={() => void linked.collect(true)}
            >
              {labels.collect}
            </button>
          )}
        </div>
      ) : renderGrid ? (
        renderGrid(gridItems, {
          scroll: gridScroll,
          toolbar: header,
          empty,
          renderTile: (item, style) => tile(index.get(item.fileId)!, style),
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
