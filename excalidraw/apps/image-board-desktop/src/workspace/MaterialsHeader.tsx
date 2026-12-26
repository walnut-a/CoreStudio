import type { KernelHttpClient } from "../client/kernelClient";
import { getFavoriteDirectoryCopy } from "../ui/favoriteDirectoryCopy";
import { useFavoriteDirectories } from "../ui/useFavoriteDirectories";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { DirectoryPathForm, type LinkDirectories } from "../ui/DirectoryLink";
import { DesktopButton } from "../ui/DesktopButton";
import { copy } from "../ui/copy";
import {
  LineIcon,
  checkIcon,
  closeIcon,
  chevronDownIcon,
  gridViewIcon,
  fileIcon,
  plusIcon,
  projectFolderIcon,
  recentProjectIcon,
  sourceLinkIcon,
  settingsGearIcon,
  settingsSlidersIcon,
} from "../ui/CoreStudioIcons";
import "./MaterialsBrowser.css";

export interface MaterialSource {
  id: string;
  label: string;
  path?: string;
  count?: number;
}
export const searchIcon = (
  <LineIcon>
    <circle cx="10" cy="10" r="6.5" />
    <path d="m15 15 5 5" />
  </LineIcon>
);
const listIcon = (
  <LineIcon>
    <path d="M4 6h1m4 0h11M4 12h1m4 0h11M4 18h1m4 0h11" />
  </LineIcon>
);

function useMaterialsMenu() {
  const [open, setOpen] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement | null>(null);
  const dismiss = () => {
    setOpen(false);
    trigger.current?.focus({ preventScroll: true });
  };
  useEffect(() => {
    const node = root.current;
    if (!node || !open) return;
    const doc = node.ownerDocument;
    const outside = (e: Event) => {
      if (!node.contains(e.target as Node)) setOpen(false);
    };
    doc.addEventListener("pointerdown", outside, true);
    doc.addEventListener("focusin", outside);
    return () => {
      doc.removeEventListener("pointerdown", outside, true);
      doc.removeEventListener("focusin", outside);
    };
  }, [open]);
  const onKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    if (!open || e.nativeEvent.isComposing) return;
    if (e.key === "Escape") {
      e.stopPropagation();
      dismiss();
      return;
    }
    if (!["ArrowUp", "ArrowDown", "Home", "End"].includes(e.key)) return;
    const choices = Array.from(e.currentTarget.querySelectorAll<HTMLButtonElement>('[role="menu"] button:enabled'));
    if (!choices.length) return;
    e.preventDefault();
    e.stopPropagation();
    const index = choices.indexOf(e.target as HTMLButtonElement);
    const step = e.key === "ArrowUp" ? -1 : 1;
    const next = e.key === "Home" ? 0 : e.key === "End" || (index < 0 && step < 0)
      ? choices.length - 1 : (index + step + choices.length) % choices.length;
    choices[next]?.focus();
  };
  return { root, trigger, open, setOpen, dismiss, onKeyDown };
}

export function AddMaterialsButton({ add }: { add: (action: "pick" | "paste") => void }) {
  const { root, trigger, open, setOpen, dismiss, onKeyDown } = useMaterialsMenu();
  const run = (action: "pick" | "paste") => {
    dismiss();
    add(action);
  };
  return (
    <div className="materials-add" ref={root} onKeyDown={onKeyDown} onPaste={e => {
      e.preventDefault();
      e.stopPropagation();
      run("paste");
    }}>
      <DesktopButton size="small" aria-haspopup="menu" aria-expanded={open}
        onClick={e => { trigger.current = e.currentTarget; setOpen(!open); }}>
        {plusIcon}{copy.workspace.addProjectFiles}
      </DesktopButton>
      {open && <div role="menu" className="materials-popup" aria-label={copy.workspace.addProjectFiles}>
        <button type="button" role="menuitem" onClick={() => run("pick")}>
          {fileIcon}<span>{copy.workspace.pickProjectFiles}</span>
        </button>
        <button type="button" role="menuitem" onClick={() => run("paste")}>
          {sourceLinkIcon}<span>{copy.workspace.pasteProjectFiles}</span><small aria-hidden="true">⌘V</small>
        </button>
      </div>}
    </div>
  );
}

interface MaterialSourcesProps {
  sources: MaterialSource[];
  source: string;
  linkedSource: string;
  choose: (source: string) => void;
  client?: KernelHttpClient;
  manage?: (favorites?: boolean) => void;
  link?: LinkDirectories;
  pick?: () => void;
}

export function MaterialSources(props: MaterialSourcesProps) {
  const { source, linkedSource, choose } = props;
  const linked = source === linkedSource;
  return (
    <>
      <div className="material-sources" role="group" aria-label={copy.workspace.source}>
        <button type="button" aria-pressed={source === "project"} onClick={() => choose("project")}>{copy.workspace.project}</button>
        <button type="button" aria-pressed={source === "generated"} onClick={() => choose("generated")}>{copy.helpers.imageSource.generated}</button>
        <button type="button" aria-pressed={linked} onClick={() => choose(linkedSource)}>{copy.linked.tab}</button>
      </div>
      {linked && <DirectoryPicker {...props} />}
    </>
  );
}

function DirectoryPicker({ client, sources, source, choose, manage, link, pick }: MaterialSourcesProps) {
  const { root, trigger, open, setOpen, dismiss, onKeyDown } = useMaterialsMenu();
  const [enterPath, setEnterPath] = useState<string | null>(null);
  const labels = getFavoriteDirectoryCopy();
  const { items } = useFavoriteDirectories(open ? client : undefined);
  const paths = new Set(sources.map(item => item.path));
  const favorites = items.filter((item): item is typeof item & { path: string } => {
    if (!item.path || !item.available || item.hidden || paths.has(item.path)) return false;
    paths.add(item.path);
    return true;
  });
  const directory = sources.find(item => item.id === source);
  const label = directory?.label || copy.linked.all;
  const count = sources.filter(item => item.id !== "all" && item.id !== "recent").length;
  return (
    <div className="materials-add materials-directory" ref={root} onKeyDown={onKeyDown}>
      <span className="materials-directory__count">{copy.linked.directoryCount(count)}</span>
      <DesktopButton size="small" aria-haspopup="menu" aria-expanded={open}
        aria-label={copy.linked.menu} aria-description={label} title={directory?.path || label}
        onClick={event => { trigger.current = event.currentTarget; setEnterPath(null); setOpen(!open); }}>
        <span>{label}</span>
        {chevronDownIcon()}
      </DesktopButton>
      {pick && count > 0 && (
        <button type="button" className="materials-directory__add"
          aria-label={copy.linked.addDirectory} title={copy.linked.addDirectory}
          onClick={() => { setOpen(false); pick(); }}>
          {plusIcon}
        </button>
      )}
      {open && enterPath !== null && link && (
        <div className="materials-popup directory-popup">
          <DirectoryPathForm initialPath={enterPath} link={link} close={dismiss} />
        </div>
      )}
      {open && enterPath === null && <div role="menu" className="materials-popup" aria-label={copy.linked.settings}>
        {sources.map(({ id, label, path, count }) => (
          <button type="button" key={id} title={path || label} role="menuitemradio"
            aria-checked={id === source} onClick={() => { choose(id); dismiss(); }}>
            {id === "recent" ? recentProjectIcon : projectFolderIcon}
            <span>{label}</span>
            {count != null && <small>{count}</small>}
            {id === source && checkIcon}
          </button>
        ))}
        {(pick || link || manage) && <hr />}
        {pick && <button type="button" role="menuitem" onClick={() => { dismiss(); pick(); }}>
          {projectFolderIcon}{copy.linked.addDirectory}…
        </button>}
        {link && <button type="button" role="menuitem" onClick={() => setEnterPath("")}>
          {sourceLinkIcon}{copy.linked.addByPath}…
        </button>}
        {manage && <button type="button" role="menuitem" onClick={() => { dismiss(); manage(); }}>
          {settingsGearIcon}{copy.linked.controls}
        </button>}
        {client && link && <>
          <hr />
          {!favorites.length && manage ? (
            <button type="button" role="menuitem" onClick={() => { dismiss(); manage(true); }}>
              {settingsSlidersIcon}{labels.manageFavorites}…
            </button>
          ) : <div className="materials-favorites-heading">
            {labels.favorites}
            {manage && <button type="button" role="menuitem" title={labels.manageFavorites}
              aria-label={labels.manageFavorites} onClick={() => { dismiss(); manage(true); }}>
              {settingsSlidersIcon}
            </button>}
          </div>}
          {favorites.map(item => (
            <button type="button" key={item.id} role="menuitem" title={item.path}
              onClick={() => setEnterPath(item.path)}>
              {projectFolderIcon}<span>{item.name}</span>{plusIcon}
            </button>
          ))}
        </>}
      </div>}
    </div>
  );
}

type Menu = "filter" | "search";
export function MaterialsHeader({
  count,
  query,
  search,
  filtered,
  density = 1,
  onDensity,
  filters,
  list,
  toggle,
}: {
  count?: number;
  query: string;
  search: (value: string) => void;
  filtered: boolean;
  density?: number;
  onDensity?: (value: number) => void;
  filters: (dismiss: () => void) => ReactNode;
  list: boolean;
  toggle: () => void;
}) {
  const [menu, setMenu] = useState<Menu | null>(null);
  const header = useRef<HTMLDivElement>(null);
  const origin = useRef<HTMLButtonElement | null>(null);
  const searching = menu === "search";
  const searchLabel = searching ? copy.workspace.cancelSearch : copy.workbench.search;
  const dismiss = () => {
    setMenu(null);
    origin.current?.focus({ preventScroll: true });
  };
  useEffect(() => {
    const root = header.current;
    if (!root || !menu) return;
    const doc = root.ownerDocument;
    const close = (e: Event) => {
      if (!root.contains(e.target as Node)) setMenu(null);
    };
    doc.addEventListener("pointerdown", close, true);
    doc.addEventListener("focusin", close);
    return () => {
      doc.removeEventListener("pointerdown", close, true);
      doc.removeEventListener("focusin", close);
    };
  }, [menu]);
  const show = (name: Menu, button: HTMLButtonElement) => {
    origin.current = button;
    setMenu(menu === name ? null : name);
  };
  const chooseView = (nextList: boolean) => {
    if (list === nextList) return;
    dismiss();
    toggle();
  };
  return (
    <div
      className="materials-header"
      ref={header}
      onKeyDown={(e) => {
        if (e.nativeEvent.isComposing || !menu) return;
        if (e.key === "Escape" || (menu === "search" && e.key === "Enter")) {
          e.preventDefault();
          e.stopPropagation();
          if (menu === "search" && e.key === "Escape") search("");
          dismiss();
        }
      }}
    >
      {menu === "search" ? (
        <label className="materials-search">
          {searchIcon}
          <input
            autoFocus
            type="search"
            aria-label={copy.workbench.search}
            placeholder={copy.workbench.search}
            value={query}
            onChange={(e) => search(e.currentTarget.value)}
          />
        </label>
      ) : (
        count != null && <small className="materials-count">{count}</small>
      )}
      <span className="materials-spacer" />
      <button
        type="button"
        aria-label={searchLabel}
        aria-expanded={searching}
        aria-pressed={!searching && !!query}
        title={!searching && query ? `${searchLabel} · ${query}` : searchLabel}
        onClick={(e) => {
          if (!searching) return show("search", e.currentTarget);
          search("");
          dismiss();
        }}
      >
        {searching ? closeIcon : searchIcon}
      </button>
      <button
        type="button"
        title={copy.workspace.viewOptions}
        aria-label={copy.workspace.viewOptions}
        aria-pressed={filtered}
        aria-expanded={menu === "filter"}
        onClick={(e) => show("filter", e.currentTarget)}
      >
        {settingsSlidersIcon}
      </button>
      {menu === "filter" && (
        <div
          className="materials-popup materials-filter"
          role="group"
          aria-label={copy.workspace.viewOptions}
        >
          <div className="materials-views">
            <button type="button" aria-pressed={list} onClick={() => chooseView(true)}>
              {listIcon}{copy.workspace.list}
            </button>
            <button type="button" aria-pressed={!list} onClick={() => chooseView(false)}>
              {gridViewIcon}{copy.browse.grid}
            </button>
          </div>
          {!list && onDensity && <label className="materials-density">{copy.workspace.thumbnailSize}
            <input type="range" min="0.6" max="2" step="0.1" value={density} onChange={e => onDensity(e.target.valueAsNumber)} />
          </label>}
          <hr />
          {filters(dismiss)}
        </div>
      )}
    </div>
  );
}

export function MaterialConditions({ query, filter, clearSearch, clearFilter }: {
  query: string;
  filter: string;
  clearSearch: () => void;
  clearFilter: () => void;
}) {
  if (!query.trim() && !filter) return null;
  return (
    <div className="material-conditions">
      {!!query.trim() && <button type="button" aria-label={copy.welcome.clearSearch} title={query} onClick={clearSearch}>
        <span>“{query.trim()}”</span>{closeIcon}
      </button>}
      {filter && <button type="button" aria-label={copy.workspace.removeFilter(filter)} onClick={clearFilter}>
        <span>{filter}</span>{closeIcon}
      </button>}
    </div>
  );
}

export function MaterialInfo({name, meta, prefix, detail}: {
  name: string;
  meta?: ReactNode;
  prefix?: ReactNode;
  detail?: string;
}) {
  return (
    <div className="v2-mat-row__info">
      <div className="v2-mat-row__title" title={detail ?? name}>{prefix}{name}</div>
      {meta != null && <div className="v2-mat-row__meta" title={detail}>{meta}</div>}
    </div>
  );
}
