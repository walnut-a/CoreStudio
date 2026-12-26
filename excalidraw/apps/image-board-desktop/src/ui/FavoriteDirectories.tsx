import { getFavoriteDirectoryCopy } from "./favoriteDirectoryCopy";
import { useState } from "react";
import type { FavoriteDirectory } from "../../kernel/favoriteDirectories";
import { copy } from "./copy";
import { LineIcon, plusIcon, projectFolderIcon } from "./CoreStudioIcons";
import { DesktopButton } from "./DesktopButton";
import { directoryMessage } from "./DirectoryLink";
import type { useFavoriteDirectories } from "./useFavoriteDirectories";

type Favorites = ReturnType<typeof useFavoriteDirectories>;
type Draft = { id?: string; name: string; path: string };

export function FavoriteStar({ path, name, favorites }: { path: string; name: string; favorites: Favorites }) {
  const item = favorites.items.find(entry => entry.path === path);
  const selected = !!item && !item.hidden;
  const t = getFavoriteDirectoryCopy();
  const label = selected ? t.unfavorite : t.favorite;
  return (
    <DesktopButton size="small" disabled={favorites.busy} className="favorite-star" aria-pressed={selected}
      aria-label={label} title={label} onClick={() => {
        if (!item) void favorites.update({ action: "save", name, path });
        else if (item.preset) void favorites.update({ action: "hide", id: item.id, hidden: selected });
        else void favorites.update({ action: "remove", id: item.id });
      }}>
      <LineIcon size={16}><path fill={selected ? "currentColor" : "none"}
        d="m12 3 2.85 5.78 6.38.93-4.62 4.5 1.09 6.35L12 17.55l-5.7 3 1.09-6.34-4.62-4.5 6.38-.93Z" /></LineIcon>
    </DesktopButton>
  );
}

export function FavoriteSettings({ favorites, back }: { favorites: Favorites; back: () => void }) {
  const { items, busy, update, error, setError } = favorites;
  const [draft, setDraft] = useState<Draft | null>(null);
  const t = getFavoriteDirectoryCopy();
  const edit = (next: Draft | null) => { setError(""); setDraft(next); };
  const save = async () => {
    if (!draft || busy) return;
    const path = draft.path.trim().replace(/^(["'])(.*)\1$/, "$2");
    if (await update({ action: "save", id: draft.id, path, name: draft.name })) edit(null);
  };

  const row = (item: FavoriteDirectory) => (
    <div className="v2-settings-row" key={item.id}>
      <div className="v2-linked-settings-info">
        <strong className="v2-linked-root__name">
          {projectFolderIcon}<span title={item.name}>{item.name}</span>
          {item.path === null ? <small>{t.unconfigured}</small> :
            (!item.available || item.hidden) && <small>{item.hidden ? t.hiddenFavorite : t.unavailable}</small>}
        </strong>
        {item.path && <p className="v2-muted" title={item.path}>{item.path}</p>}
      </div>
      <div className="settings-folder-actions">
        <DesktopButton size="small" disabled={busy} onClick={() => edit({ id: item.id, name: item.name, path: item.path ?? "" })}>
          {item.path === null ? t.configureFolder : t.editFavorite}
        </DesktopButton>
        {item.path !== null && (item.preset ? <>
          {item.modified && <DesktopButton size="small" disabled={busy} onClick={() => update({ action: "reset", id: item.id })}>
            {t.resetFavorite}
          </DesktopButton>}
          <DesktopButton size="small" disabled={busy} onClick={() => update({ action: "hide", id: item.id, hidden: !item.hidden })}>
            {item.hidden ? t.showFavorite : t.hideFavorite}
          </DesktopButton>
        </> : <DesktopButton size="small" disabled={busy} onClick={() => update({ action: "remove", id: item.id })}>
          {t.removeFavorite}
        </DesktopButton>)}
      </div>
    </div>
  );

  return (
    <div className="settings-page favorite-settings">
      <div className="settings-page__header">
        <div>
          <h3><button type="button" className="favorite-back" aria-label={draft ? t.favorites : t.backToLinked} title={draft ? t.favorites : t.backToLinked}
            onClick={() => draft ? edit(null) : back()}>
            <LineIcon size={16}><path d="m15 5-7 7 7 7" /></LineIcon>
          </button>{draft ? (draft.id ? t.editFavorite : t.addFavorite) : t.favorites}</h3>
          <p>{t.favoritesScope}</p>
        </div>
        {!draft && <DesktopButton size="small" disabled={busy} onClick={() => edit({ name: "", path: "" })}>
          {plusIcon}{t.addFavorite}
        </DesktopButton>}
      </div>
      {error && <p role="alert" className="dialog-card__error">{error}</p>}
      {draft ? (
        <form className="favorite-editor directory-path" onSubmit={event => { event.preventDefault(); void save(); }}
          onKeyDown={event => {
            if (event.key === "Escape" && !event.nativeEvent.isComposing) {
              event.stopPropagation();
              edit(null);
            }
          }}>
          <label>
            {copy.linked.folderPath}
            <span className="directory-path__row">
              {projectFolderIcon}
              <input autoFocus aria-label={copy.linked.folderPath} placeholder={copy.linked.pastePath} spellCheck={false}
                value={draft.path} disabled={busy} onChange={event => edit({ ...draft, path: event.currentTarget.value })} />
              <button type="button" disabled={busy} onClick={async event => {
                try {
                  const path = await event.currentTarget.ownerDocument.defaultView?.corestudioHost?.pickDirectory(t.chooseFolder);
                  if (path) edit({ ...draft, path });
                } catch (err) { setError(directoryMessage(err)); }
              }}>{t.chooseFolder}</button>
            </span>
          </label>
          <label>
            {t.folderName}
            <span className="directory-path__row">
              <input aria-label={t.folderName} placeholder={t.defaultName} maxLength={255} value={draft.name}
                disabled={busy} onChange={event => edit({ ...draft, name: event.currentTarget.value })} />
            </span>
          </label>
          <div className="settings-folder-actions">
            <DesktopButton size="small" disabled={busy} onClick={() => edit(null)}>{copy.linked.cancel}</DesktopButton>
            <DesktopButton size="small" type="submit" variant="primary" disabled={busy || !draft.path.trim()}>{t.saveFavorite}</DesktopButton>
          </div>
        </form>
      ) : [false, true].map(preset => {
        const group = items.filter(item => item.preset === preset);
        return group.length > 0 && (
          <section key={String(preset)} className="v2-settings-group">
            <div className="settings-list-header"><h4>{preset ? t.presets : t.customFolders}</h4></div>
            {group.map(row)}
          </section>
        );
      })}
    </div>
  );
}
