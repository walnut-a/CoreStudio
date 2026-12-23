import { useEffect, useRef, useState, type ReactNode } from "react";
import { copy } from "../ui/copy";
import {
  LineIcon,
  checkIcon,
  chevronDownIcon,
  gridViewIcon,
  generateImageIcon,
  projectBoardIcon,
  projectFolderIcon,
  recentProjectIcon,
  settingsGearIcon,
  settingsSlidersIcon,
} from "../ui/CoreStudioIcons";
import "./MaterialsBrowser.css";

export interface MaterialSource {
  id: string;
  label: string;
  path?: string;
  projectSource?: boolean;
}
const searchIcon = (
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

type Menu = "source" | "filter" | "search";
export function MaterialsHeader({
  sources,
  source,
  choose,
  manage,
  query,
  search,
  filtered,
  filters,
  list,
  toggle,
}: {
  sources: MaterialSource[];
  source: string;
  choose: (source: string) => void;
  manage?: () => void;
  query: string;
  search: (value: string) => void;
  filtered: boolean;
  filters: (dismiss: () => void) => ReactNode;
  list: boolean;
  toggle: () => void;
}) {
  const [menu, setMenu] = useState<Menu | null>(null);
  const header = useRef<HTMLDivElement>(null);
  const origin = useRef<HTMLButtonElement | null>(null);
  const active = sources.find((s) => s.id === source) ?? sources[0];
  const labelParts = active.label.match(/^(.*) \((\d+)\)$/);
  const switchView = list ? copy.browse.openGrid : copy.workspace.list;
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
        <button
          className="materials-source"
          type="button"
          aria-label={copy.workspace.source}
          title={active.path || active.label}
          aria-haspopup="menu"
          aria-expanded={menu === "source"}
          onClick={(e) => show("source", e.currentTarget)}
        >
          <strong>{labelParts?.[1] ?? active.label}</strong>
          {labelParts && <small>{labelParts[2]}</small>}
          {chevronDownIcon()}
        </button>
      )}
      <span className="materials-spacer" />
      <button
        type="button"
        aria-label={copy.workbench.search}
        aria-pressed={menu === "search" || !!query}
        title={
          query ? copy.workbench.search + " · " + query : copy.workbench.search
        }
        onClick={(e) => show("search", e.currentTarget)}
      >
        {searchIcon}
      </button>
      <button
        type="button"
        title={copy.workspace.filter}
        aria-label={copy.workspace.filter}
        aria-pressed={menu === "filter" || filtered}
        aria-expanded={menu === "filter"}
        onClick={(e) => show("filter", e.currentTarget)}
      >
        {settingsSlidersIcon}
      </button>
      <button
        type="button"
        title={switchView}
        aria-label={switchView}
        onClick={() => {
          setMenu(null);
          toggle();
        }}
      >
        {list ? gridViewIcon : listIcon}
      </button>
      {menu === "source" && (
        <div role="menu" className="materials-popup">
          {sources
            .filter(({ projectSource }) => projectSource)
            .map(({ id, label, path }) => (
              <button
                type="button"
                key={id}
                title={path || label}
                role="menuitemradio"
                aria-checked={id === source}
                onClick={() => {
                  choose(id);
                  dismiss();
                }}
              >
                {id === "generated" ? generateImageIcon : projectBoardIcon()}
                <span>{label}</span>
                {id === source && checkIcon}
              </button>
            ))}
          {sources.some(({ projectSource }) => !projectSource) && (
            <>
              <hr />
              <div className="materials-group-label" role="presentation">
                {copy.linked.settings}
              </div>
              {sources
                .filter(({ projectSource }) => !projectSource)
                .map(({ id, label, path }) => (
                  <button
                    type="button"
                    key={id}
                    title={path || label}
                    role="menuitemradio"
                    aria-checked={id === source}
                    onClick={() => {
                      choose(id);
                      dismiss();
                    }}
                  >
                    {id === "recent" ? recentProjectIcon : projectFolderIcon}
                    <span>{label}</span>
                    {id === source && checkIcon}
                  </button>
                ))}
            </>
          )}
          {manage && (
            <>
              <hr />
              <button
                type="button"
                role="menuitem"
                onClick={() => {
                  dismiss();
                  manage();
                }}
              >
                {settingsGearIcon}
                {copy.linked.controls}
              </button>
            </>
          )}
        </div>
      )}
      {menu === "filter" && (
        <div
          className="materials-popup materials-filter"
          role="group"
          aria-label={copy.workspace.filter}
        >
          {filters(dismiss)}
        </div>
      )}
    </div>
  );
}
