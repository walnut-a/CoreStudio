import React, { useEffect, useLayoutEffect, useRef, useState } from "react";
import {
  LineIcon,
  openAlongsideIcon,
  checkIcon,
  closeIcon,
  fileIcon,
  gridViewIcon,
  imageAssetsIcon,
  trashProjectIcon,
  addToCanvasIcon,
  locateImageIcon,
  toolMoreIcon,
  browsePreviousIcon,
  browseNextIcon,
} from "../ui/CoreStudioIcons";
import { DesktopButton } from "../ui/DesktopButton";
import type { BrowseMemory } from "./MaterialsBrowser";
import type { useWorkspace } from "../client/useWorkspace";
import type { LibraryAsset } from "../../kernel/workspaceLibrary";
import { PresentationFrame } from "./PresentationFrame";
import { AssetThumb, FileThumb } from "./AssetThumb";
import { MaterialInfo, MaterialsHeader, MaterialConditions } from "./MaterialsHeader";
import "./WorkspaceLibraryPanel.css";

type State = ReturnType<typeof useWorkspace>;
type Hit = { boardId: string; name: string; elementId?: string; title: string };
export interface LibrarySource {
  ws: State;
  onPlace: (id: string) => void;
}
interface LibraryProps extends LibrarySource {
  memory: BrowseMemory;
  list: boolean;
  toggle: () => void;
  density: number;
  onDensity: (value: number) => void;
  renderPanel: (actions: React.ReactNode, body: React.ReactNode) => React.ReactElement;
}
const message = (e: unknown) => (e instanceof Error ? e.message : String(e));
const favoriteIcon = (
  <LineIcon>
    <path d="m12 3 2.8 5.7 6.3.9-4.6 4.5 1.1 6.3-5.6-3-5.6 3 1.1-6.3-4.6-4.5 6.3-.9Z" />
  </LineIcon>
);
const filters = [
  ["all", "全部", gridViewIcon],
  ["favorite", "收藏", favoriteIcon],
  ["trash", "回收站", trashProjectIcon],
] as const;
const kinds = { html: "HTML 演示", text: "文本", markdown: "Markdown 文档", image: "图片" };

function Dialog({ title, onClose, children }: { title: string; onClose: () => void; children: React.ReactNode }) {
  const ref = useRef<HTMLDialogElement>(null);
  useLayoutEffect(() => {
    const el = ref.current!;
    el.showModal();
    return () => el.close();
  }, []);
  return (
    <dialog
      ref={ref}
      className="dialog-card cs-manager"
      aria-label={title}
      onCancel={(e) => {
        e.preventDefault();
        onClose();
      }}
      onKeyDown={(e) => e.stopPropagation()}
    >
      <header className="dialog-card__header">
        <h2>{title}</h2>
        <DesktopButton size="small" className="dialog-card__close" onClick={onClose} aria-label="关闭">
          {closeIcon}
        </DesktopButton>
      </header>
      {children}
    </dialog>
  );
}

function PreviewAsset({ ws, item }: { ws: State; item: LibraryAsset }) {
  const client = ws.client!,
    projectId = ws.snapshot!.projectId;
  const [src, setSrc] = useState("");
  const [error, setError] = useState("");
  useEffect(() => {
    if (item.kind !== "image") return;
    let url: string | undefined;
    const controller = new AbortController();
    void client.fetchAssetBlob(projectId, item.id, "preview", controller.signal).then(
      ({ blob }) => {
        if (controller.signal.aborted) return;
        url = URL.createObjectURL(blob);
        setSrc(url);
      },
      (e) => {
        if (!controller.signal.aborted) setError(message(e));
      },
    );
    return () => {
      controller.abort();
      if (url) URL.revokeObjectURL(url);
    };
  }, [client, projectId, item.id, item.kind]);
  if (error) return <span>{error}</span>;
  if (item.kind === "image") return src ? <img src={src} alt={item.name} draggable={false} /> : null;
  if (item.kind === "html")
    return (
      <PresentationFrame
        client={client}
        projectId={projectId}
        asset={item.id}
        title={item.name}
        className="cs-frame"
      />
    );
  return <pre>{item.text}</pre>;
}

export function WorkspaceLibraryPanel({
  ws,
  onPlace,
  memory,
  list,
  toggle,
  density,
  onDensity,
  renderPanel,
}: LibraryProps) {
  const client = ws.client!,
    workspaceId = ws.snapshot!.meta.workspaceId;
  const [items, setItems] = useState<LibraryAsset[]>();
  const saved = memory.library;
  const [trash, setTrash] = useState(saved?.trash ?? false);
  const [query, setQuery] = useState(saved?.query ?? "");
  const [favorite, setFavorite] = useState(saved?.favorite ?? false);
  const scroll = useRef<HTMLDivElement>(null);
  const restore = useRef(saved?.scroll ?? 0);
  const [selected, setSelected] = useState<string[]>([]);
  const [compare, setCompare] = useState<LibraryAsset[]>([]);
  const [uses, setUses] = useState<{ id: string; hits: Hit[] }>();
  const [version, refresh] = useState(0);
  const [page, setPage] = useState(saved?.page ?? 0);
  useLayoutEffect(() => {
    const previous = memory.library;
    const same =
      previous &&
      previous.query === query &&
      previous.page === page &&
      previous.favorite === favorite &&
      previous.trash === trash;
    if (!same && scroll.current) {
      scroll.current.scrollTop = 0;
      restore.current = 0;
    }
    memory.library = { query, page, favorite, trash, scroll: same ? previous.scroll : 0 };
  }, [memory, query, page, favorite, trash]);
  useLayoutEffect(() => {
    if (items?.length && scroll.current && restore.current) {
      scroll.current.scrollTop = restore.current;
      restore.current = 0;
    }
  }, [items]);
  const [more, setMore] = useState(false);
  const [error, setError] = useState("");
  const [expanded, setExpanded] = useState<string>();
  const seq = ws.libraryVersion;
  useEffect(() => {
    let live = true;
    const timer = setTimeout(async () => {
      try {
        if (!(await ws.flushPendingSave())) throw Error("请先保存当前画布。");
        const rows = await client.workspace<LibraryAsset[]>({
          workspaceId,
          action: "assets",
          value: trash,
          query,
          favorite,
          page,
        });
        if (live) {
          if (page > 0 && !rows.length) {
            setPage(page - 1);
            return;
          }
          setItems(rows.slice(0, 48));
          setMore(rows.length > 48);
          setError("");
        }
      } catch (e) {
        if (live) setError(message(e));
      }
    }, 120);
    return () => {
      live = false;
      clearTimeout(timer);
    };
  }, [client, workspaceId, seq, version, trash, query, page, favorite, ws.flushPendingSave]);
  const run = async (fn: () => Promise<unknown>) => {
    setError("");
    try {
      await fn();
    } catch (e) {
      setError(message(e));
    }
  };
  const change = (action: string, assetId: string, value?: boolean) =>
    run(async () => {
      await client.workspace({ workspaceId, action, assetId, value });
      refresh((v) => v + 1);
      setUses(undefined);
      setExpanded(undefined);
      setSelected((ids) => ids.filter((id) => id !== assetId));
    });
  const filter = trash ? "trash" : favorite ? "favorite" : "all";
  const choose = (next: typeof filters[number][0]) => {
    if (next === filter) return;
    setTrash(next === "trash");
    setFavorite(next === "favorite");
    setSelected([]);
    setUses(undefined);
    setExpanded(undefined);
    setPage(0);
    setItems(undefined);
  };
  const search = (text: string) => {
    if (text === query) return;
    setItems(undefined);
    setQuery(text);
    setPage(0);
  };
  const controls = (
    <MaterialsHeader
      count={!page && !more ? items?.length : undefined}
      query={query}
      search={search}
      filtered={filter !== "all"}
      list={list}
      toggle={toggle}
      density={density}
      onDensity={onDensity}
      filters={(dismiss) =>
        filters.map(([value, label, icon]) => (
          <button
            key={value}
            type="button"
            aria-pressed={filter === value}
            onClick={() => {
              choose(value);
              dismiss();
            }}
          >
            {icon}
            <span>{label}</span>
            {filter === value && checkIcon}
          </button>
        ))
      }
    />
  );
  const comparePair = () =>
    run(async () => {
      const pair = await Promise.all(
        selected.map((assetId) =>
          client.workspace<LibraryAsset>({
            action: "asset",
            assetId,
            workspaceId,
          }),
        ),
      );
      setCompare(pair);
    });
  const showUses = (id: string) =>
    run(async () => {
      if (uses?.id === id) return setUses(undefined);
      const hits = await client.workspace<Hit[]>({ action: "uses", workspaceId, assetId: id });
      setUses({ id, hits });
    });
  const locate = (hit: Hit) =>
    run(async () => {
      if (
        hit.boardId === ws.activeProjectId ||
        (await ws.openWorkspace({ action: "board", workspaceId, boardId: hit.boardId }))
      ) {
        ws.triggerLocate({ elementId: hit.elementId });
      }
    });
  return renderPanel(
    controls,
    <>
      <MaterialConditions
        query={query}
        clearSearch={() => search("")}
        filter={trash ? "回收站" : favorite ? "收藏" : ""}
        clearFilter={() => choose("all")}
      />
      {!!selected.length && (
        <div className="v2-materials-selection-bar">
          <span>已选 {selected.length} 项</span>
          <div className="v2-materials-selection-bar__actions">
            <button
              type="button"
              className="v2-small-btn v2-btn-with-icon"
              disabled={selected.length !== 2}
              onClick={comparePair}
            >
              {selected.length === 1 ? "再选一份素材比较" : <>{openAlongsideIcon}并排比较</>}
            </button>
            <button className="v2-link-btn" type="button" onClick={() => setSelected([])}>
              取消
            </button>
          </div>
        </div>
      )}
      {error && (
        <p role="status" className="cs-library-error">
          {error}
        </p>
      )}
      <div
        className="cs-library"
        aria-busy={!items && !error}
        ref={scroll}
        onScroll={(e) => {
          if (memory.library) memory.library.scroll = e.currentTarget.scrollTop;
        }}
      >
        {items?.length === 0 && !error && (
          <div className="v2-materials-empty">
            {trash ? trashProjectIcon : imageAssetsIcon}
            <strong>
              {query.trim()
                ? "没有符合条件的素材"
                : trash
                ? "回收站为空"
                : favorite
                ? "还没有收藏素材"
                : "暂无素材"}
            </strong>
          </div>
        )}
        <div
          className="cs-assets"
          data-list={list}
          data-comparing={!!selected.length}
          style={
            list
              ? undefined
              : {
                  gridTemplateColumns:
                    "repeat(auto-fill, minmax(min(100%, " + Math.round(112 * density) + "px), 1fr))",
                }
          }
        >
          {items?.map((item) => {
            const checked = selected.includes(item.id);
            const open = expanded === item.id;
            const star = item.favorite && (
              <span className="cs-star" aria-label="已收藏">
                {favoriteIcon}
              </span>
            );
            return (
              <article key={item.id} data-expanded={open}>
                <div
                  className={`v2-mat-item ${list ? "v2-mat-row" : "v2-mat-tile"}${checked ? " is-selected" : ""}`}
                  draggable={!trash}
                  onDragStart={(e) => {
                    e.dataTransfer.setData("application/x-corestudio-linked-file", "asset:" + item.id);
                    e.dataTransfer.effectAllowed = "copy";
                  }}
                  onDoubleClick={(e) => {
                    if (!trash && !(e.target as Element).closest("input,button,label")) onPlace(item.id);
                  }}
                >
                  <div className="v2-mat-media">
                    {item.kind === "image" && !trash ? (
                      <AssetThumb
                        source="canvas"
                        client={client}
                        projectId={ws.snapshot!.projectId}
                        fileId={item.id}
                        alt={item.name}
                      />
                    ) : (
                      <FileThumb kind={item.kind} />
                    )}
                    {!trash && (
                      <label className="cs-pick">
                        <input
                          type="checkbox"
                          aria-label={"比较 " + item.name}
                          checked={checked}
                          disabled={selected.length === 2 && !checked}
                          onChange={(e) =>
                            setSelected(
                              e.target.checked ? [...selected, item.id] : selected.filter((id) => id !== item.id),
                            )
                          }
                        />
                        <span>{checked && checkIcon}</span>
                      </label>
                    )}
                  </div>
                  <MaterialInfo
                    name={item.name}
                    prefix={!list && star}
                    meta={
                      list ? (
                        <>
                          {kinds[item.kind]}
                          {star}
                        </>
                      ) : undefined
                    }
                  />
                  {trash ? (
                    <DesktopButton size="small" onClick={() => change("restore", item.id)}>
                      恢复
                    </DesktopButton>
                  ) : (
                    <div className="v2-mat-row__actions">
                      <button
                        type="button"
                        className="v2-row-icon-btn"
                        title="更多操作"
                        aria-expanded={open}
                        aria-label={item.name + " 的更多操作"}
                        onClick={() => {
                          setExpanded(open ? undefined : item.id);
                          setUses(undefined);
                        }}
                      >
                        {toolMoreIcon}
                      </button>
                    </div>
                  )}
                </div>
                {!trash && open && (
                  <>
                    <div className="cs-asset-actions">
                      <button onClick={() => onPlace(item.id)}>{addToCanvasIcon}放到画布</button>
                      <button onClick={() => showUses(item.id)} aria-expanded={uses?.id === item.id}>
                        {locateImageIcon}使用位置
                      </button>
                      <button
                        title={item.favorite ? "取消收藏" : "收藏素材"}
                        aria-label={item.favorite ? "取消收藏" : "收藏素材"}
                        aria-pressed={item.favorite}
                        onClick={() => change("favorite", item.id, !item.favorite)}
                      >
                        {favoriteIcon}
                      </button>
                      <button title="移入回收站" aria-label="移入回收站" onClick={() => change("trash", item.id)}>
                        {trashProjectIcon}
                      </button>
                    </div>
                    {uses?.id === item.id && (
                      <div className="cs-uses">
                        {!uses.hits.length
                          ? "未使用"
                          : uses.hits.map((h, i) => (
                              <button key={h.boardId + h.elementId} onClick={() => locate(h)}>
                                {h.name} · {i + 1}
                              </button>
                            ))}
                      </div>
                    )}
                  </>
                )}
              </article>
            );
          })}
        </div>
        {(page > 0 || more) && (
          <div className="cs-pager">
            <button aria-label="上一页" title="上一页" disabled={!page} onClick={() => setPage(page - 1)}>
              {browsePreviousIcon}
            </button>
            {page + 1}
            <button aria-label="下一页" title="下一页" disabled={!more} onClick={() => setPage(page + 1)}>
              {browseNextIcon}
            </button>
          </div>
        )}
      </div>
      {compare.length === 2 && (
        <Dialog title="并排比较" onClose={() => setCompare([])}>
          <div className="cs-compare">
            {compare.map((item) => (
              <section key={item.id}>
                <div className="v2-mat-row__title" title={item.name}>
                  {fileIcon}
                  {item.name}
                </div>
                <PreviewAsset ws={ws} item={item} />
              </section>
            ))}
          </div>
        </Dialog>
      )}
    </>,
  );
}
