import {
  browsePreviousIcon,
  browseUpIcon,
  browseDownIcon,
  copyIcon,
  toolTextIcon,
  recentProjectIcon,
  openAlongsideIcon,
  checkIcon,
  closeIcon,
  chevronDownIcon,
  fileIcon,
  plusIcon,
  projectBoardIcon,
  projectFolderIcon,
  toolMoreIcon,
} from "../ui/CoreStudioIcons";
import React, { useEffect, useLayoutEffect, useRef, useState } from "react";
import { MaterialInfo, searchIcon } from "./MaterialsHeader";
import { isProjectInUse } from "../client/kernelClient";
import type { useWorkspace } from "../client/useWorkspace";
import type { WorkspaceItem } from "../../kernel/workspaceCatalog";
import "./WorkspaceManager.css";

type State = ReturnType<typeof useWorkspace>;
type Space = { id: string; name: string; path: string; recent?: boolean };
type Hit = { boardId: string; name: string; elementId?: string; title: string };
type Preview = {
  token: string;
  uniqueBytes: number;
  reusedBytes: number;
  boards: { name: string; elements: number; assets: number }[];
};
const fileSize = (bytes: number) =>
  bytes < 1024
    ? bytes + " B"
    : bytes < 1048576
    ? (bytes / 1024).toFixed(1) + " KiB"
    : (bytes / 1048576).toFixed(2) + " MiB";
const message = (e: unknown) => (e instanceof Error ? e.message : String(e));

type Step =
  | "boards"
  | "spaces"
  | "options"
  | "new"
  | "folder"
  | "rename"
  | "move"
  | "search"
  | "import";
export function WorkspaceManager({
  ws,
  onClose,
  selectedIds,
  anchor,
  onPickProject,
}: {
  onPickProject: (action: "open" | "create") => Promise<void>;
  ws: State;
  onClose: () => void;
  selectedIds: string[];
  anchor: HTMLElement;
}) {
  const client = ws.client!;
  const current = String(ws.snapshot?.meta.workspaceId ?? "");
  const [workspaceId, select] = useState(current);
  const [spaces, setSpaces] = useState<Space[]>([]);
  const [items, setItems] = useState<WorkspaceItem[]>([]);
  const [step, go] = useState<Step>(current ? "boards" : "spaces");
  const [active, setActive] = useState<WorkspaceItem>();
  const [collapsed, setCollapsed] = useState<string[]>([]);
  const [name, setName] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [query, setQuery] = useState("");
  const [hits, setHits] = useState<Hit[]>();
  const [version, refresh] = useState(0);
  const [batch, setBatch] = useState<{ paths: string[]; path?: string; preview: Preview }>();
  const panel = useRef<HTMLDivElement>(null);
  const space = spaces.find((s) => s.id === workspaceId);
  const parentId = active?.kind === "folder" ? active.id : null;
  const home = () => {
    go(workspaceId ? "boards" : "spaces");
    setError("");
    setActive(undefined);
    setQuery("");
    setHits(undefined);
    setBatch(undefined);
  };
  const back = () => {
    if (step === "boards" || (step === "spaces" && !workspaceId)) {
      onClose();
      anchor.focus({ preventScroll: true });
    } else home();
  };
  useLayoutEffect(() => {
    const el = panel.current!;
    const doc = el.ownerDocument;
    const position = () => {
      const rect = anchor.getBoundingClientRect();
      el.style.left =
        Math.max(8, Math.min(rect.left, doc.documentElement.clientWidth - el.offsetWidth - 12)) + "px";
      el.style.top = rect.bottom + 6 + "px";
      el.style.maxHeight = Math.max(140, doc.documentElement.clientHeight - rect.bottom - 20) + "px";
    };
    position();
    if (!el.contains(doc.activeElement)) el.focus({ preventScroll: true });
    const dismiss = (e: Event) => {
      if (!busy && !el.contains(e.target as Node)) onClose();
    };
    doc.addEventListener("pointerdown", dismiss, true);
    doc.defaultView?.addEventListener("resize", position);
    return () => {
      doc.removeEventListener("pointerdown", dismiss, true);
      doc.defaultView?.removeEventListener("resize", position);
    };
  }, [anchor, onClose, busy, step]);
  useEffect(() => {
    let live = true;
    const fail = (e: unknown) => live && setError(message(e));
    void client.workspace<Space[]>({ action: "spaces" }).then((data) => {
      if (live) setSpaces(data);
    }, fail);
    if (workspaceId)
      void client.workspace<{ items: WorkspaceItem[] }>({ action: "list", workspaceId }).then((data) => {
        if (live) setItems(data.items);
      }, fail);
    return () => {
      live = false;
    };
  }, [client, workspaceId, version]);
  useEffect(() => {
    if (step !== "search" || !query.trim()) return;
    let live = true;
    const timer = setTimeout(
      () =>
        void client.workspace<Hit[]>({ action: "search", workspaceId, query }).then(
          (result) => {
            if (live) setHits(result);
          },
          (e) => {
            if (live) setError(message(e));
          },
        ),
      180,
    );
    return () => {
      live = false;
      clearTimeout(timer);
    };
  }, [client, workspaceId, step, query]);
  const run = async (fn: () => Promise<unknown>) => {
    if (busy) return;
    setBusy(true);
    setError("");
    ws.clearError();
    try {
      if (!(await ws.flushPendingSave())) throw Error("请先保存当前画布。");
      await fn();
    } catch (e) {
      if (isProjectInUse(e)) ws.showNotice(e.message);
      else setError(message(e));
    } finally {
      setBusy(false);
    }
  };
  const open = async (args: Record<string, unknown>, elementId?: string) => {
    const here = args.action === "board" && workspaceId === current && args.boardId === ws.snapshot?.projectId;
    if (here || await ws.openWorkspace({ workspaceId: workspaceId || undefined, ...args })) {
      onClose();
      if (elementId) ws.triggerLocate({ elementId });
    }
  };
  const choose = (action: "open" | "create") => {
    onClose();
    void onPickProject(action);
  };
  const edit = (action: string, extra: Record<string, unknown> = {}) =>
    run(async () => {
      await client.workspace({ action, workspaceId, target: active?.id, ...extra });
      if (action === "rename" && active) ws.renameTab(active.id, name.trim());
      refresh((v) => v + 1);
      home();
    });
  const addProject = (toNew = false) =>
    run(async () => {
      const dir = await ws.host?.native?.pickDirectory("选择要导入画布的项目文件夹");
      if (!dir) return;
      const path =
        batch?.path ?? (toNew ? await ws.host?.native?.pickDirectory("为新项目选择空文件夹") : undefined);
      if (toNew && !path) return;
      const paths = Array.from(new Set([...(batch?.paths ?? []), dir]));
      const preview = await client.workspace<Preview>({
        action: path ? "previewNew" : "preview",
        path,
        paths,
        workspaceId: workspaceId || undefined,
      });
      setBatch({ paths, path: path || undefined, preview });
      go("import");
    });
  const rename = (step: "new" | "rename" | "folder", item?: WorkspaceItem) => {
    setActive(item);
    setName(step === "rename" ? item!.name : "");
    go(step);
  };
  const children = React.useMemo(() => {
    const groups = new Map<string | null, WorkspaceItem[]>();
    for (const item of items) {
      const group = groups.get(item.parentId) ?? [];
      group.push(item);
      groups.set(item.parentId, group);
    }
    return groups;
  }, [items]);
  const tree = (parent: string | null, depth = 0, move = false): React.ReactNode =>
    (children.get(parent) ?? [])
      .filter((i) => !move || (i.kind === "folder" && i.id !== active?.id))
      .map((i) => {
        const folder = i.kind === "folder",
          selected = i.id === ws.snapshot?.projectId;
        const hidden = collapsed.includes(i.id);
        return (
          <React.Fragment key={i.id}>
            <div className="cs-row" style={{ paddingLeft: depth * 15 }}>
              <button
                aria-current={selected ? "page" : undefined}
                aria-expanded={folder && !move ? !hidden : undefined}
                onClick={() => {
                  if (move) return edit("move", { parentId: i.id });
                  if (folder)
                    return setCollapsed(hidden ? collapsed.filter((id) => id !== i.id) : [...collapsed, i.id]);
                  if (selected) return onClose();
                  void run(() => open({ action: "board", boardId: i.id }));
                }}
              >
                {folder ? <span data-collapsed={hidden}>{chevronDownIcon()}</span> : projectBoardIcon()}
                <span>{i.name}</span>
                {selected && checkIcon}
              </button>
              {!move && (
                <button
                  className="cs-more"
                  title={i.name + " 的更多操作"}
                  aria-label={i.name + " 的更多操作"}
                  onClick={() => {
                    setActive(i);
                    go("options");
                  }}
                >
                  {toolMoreIcon}
                </button>
              )}
            </div>
            {folder && (!hidden || move) && tree(i.id, depth + 1, move)}
          </React.Fragment>
        );
      });
  const heading =
    step === "options"
      ? active?.name
      : step === "move"
      ? "移到分组"
      : step === "search"
      ? "搜索"
      : step === "import"
      ? "导入画布"
      : step === "new"
      ? "新建画布"
      : step === "folder"
      ? "新建分组"
      : step === "rename"
      ? "重命名"
      : "切换项目";
  return (
    <div
      ref={panel}
      tabIndex={-1}
      className="workbench-menu-surface cs-switch"
      role="dialog"
      aria-label={step === "boards" ? "切换画布" : heading}
      onKeyDown={(e) => {
        e.stopPropagation();
        if (e.nativeEvent.isComposing || busy) return;
        if (e.key === "Escape") {
          e.preventDefault();
          back();
          return;
        }
        if (e.key !== "ArrowDown" && e.key !== "ArrowUp") return;
        const target = e.target as HTMLElement;
        if (target.tagName === "INPUT" && step !== "search") return;
        const selector =
          step === "boards"
            ? ".cs-scroll .cs-row > button:first-child"
            : step === "search"
            ? "fieldset > button"
            : "button:not(:disabled):not(.cs-more)";
        const list = Array.from(e.currentTarget.querySelectorAll<HTMLButtonElement>(selector));
        if (!list.length) return;
        let idx = list.indexOf(target as HTMLButtonElement);
        if (idx < 0 && step === "boards") idx = list.findIndex((button) => button.hasAttribute("aria-current"));
        e.preventDefault();
        const next = e.key === "ArrowUp" ? (idx < 0 ? list.length - 1 : idx - 1) : idx + 1;
        list[(next + list.length) % list.length]?.focus();
      }}
    >
      <fieldset disabled={busy}>
        {step === "boards" ? (
          <>
            <header>
              <button title="切换项目" onClick={() => go("spaces")}>
                {projectFolderIcon}
                <span>{space?.name ?? "项目"}</span>
                {chevronDownIcon()}
              </button>
              <button title="搜索画布和内容" aria-label="搜索画布和内容" onClick={() => go("search")}>
                {searchIcon}
              </button>
            </header>
            <div className="cs-scroll">{tree(null)}</div>
            <hr />
            <button onClick={() => rename("new")}>{plusIcon}新建画布</button>
          </>
        ) : (
          <>
            <header>
              {(workspaceId || step !== "spaces") && (
                <button title="返回" onClick={back}>
                  {browsePreviousIcon}
                </button>
              )}
              <strong>{heading}</strong>
            </header>
            {step === "spaces" && (
              <>
                <div className="cs-scroll">
                  {spaces.map((s) => (
                    <div key={s.id} className="cs-row">
                      <button
                        title={s.path}
                        onClick={() => {
                          if (s.recent) return run(() => open({ action: "resume", workspaceId: s.id }));
                          if (workspaceId !== s.id) setItems([]);
                          select(s.id);
                          go("boards");
                        }}
                      >
                        {s.recent ? recentProjectIcon : projectFolderIcon}
                        <span>{s.name}</span>
                        {s.id === workspaceId && checkIcon}
                      </button>
                      {s.recent && (
                        <button
                          title="从最近使用中移除"
                          aria-label={"从最近使用中移除 " + s.name}
                          className="cs-more"
                          onClick={() =>
                            run(async () => {
                              await client.workspace({ action: "forget", workspaceId: s.id });
                              refresh((v) => v + 1);
                            })
                          }
                        >
                          {closeIcon}
                        </button>
                      )}
                    </div>
                  ))}
                </div>
                {!!spaces.length && <hr />}
                <button onClick={() => choose("create")}>{plusIcon}新建项目…</button>
                <button onClick={() => choose("open")}>{projectFolderIcon}打开项目…</button>
                {workspaceId && <button onClick={() => rename("folder")}>{projectFolderIcon}新建分组</button>}
                <hr />
                <button onClick={() => addProject(!workspaceId)}>
                  {fileIcon}导入画布{space ? "到「" + space.name + "」" : ""}…
                </button>
                {workspaceId && <button onClick={() => addProject(true)}>{fileIcon}从画布新建项目…</button>}
              </>
            )}
            {step === "options" && active && (
              <>
                {active.kind === "folder" && (
                  <>
                    <button onClick={() => rename("new", active)}>{plusIcon}在此新建画布</button>
                    <button onClick={() => rename("folder", active)}>{projectFolderIcon}新建子分组</button>
                  </>
                )}
                {current === workspaceId &&
                  active.kind === "board" &&
                  active.id !== ws.snapshot?.projectId &&
                  selectedIds.length > 0 &&
                  [false, true].map((move) => (
                    <button
                      key={String(move)}
                      onClick={() =>
                        run(async () => {
                          const [id] = await client.workspace<string[]>({
                            action: "transfer",
                            workspaceId,
                            boardId: ws.snapshot?.projectId,
                            target: active.id,
                            ids: selectedIds,
                            value: move,
                          });
                          await open({ action: "board", boardId: active.id }, id);
                        })
                      }
                    >
                      {move ? openAlongsideIcon : copyIcon}
                      {move ? "移动" : "复制"}选中内容至此
                    </button>
                  ))}
                <button onClick={() => rename("rename", active)}>{toolTextIcon}重命名</button>
                <button onClick={() => go("move")}>{projectFolderIcon}移到分组…</button>
                {active.position > 0 && (
                  <button
                    onClick={() => edit("move", { parentId: active.parentId, position: active.position - 1 })}
                  >
                    {browseUpIcon}上移
                  </button>
                )}
                {active.position < items.filter((i) => i.parentId === active.parentId).length - 1 && (
                  <button
                    onClick={() => edit("move", { parentId: active.parentId, position: active.position + 1 })}
                  >
                    {browseDownIcon}下移
                  </button>
                )}
              </>
            )}
            {step === "move" && (
              <>
                <button onClick={() => edit("move", { parentId: null })}>{projectFolderIcon}顶层</button>
                {tree(null, 0, true)}
              </>
            )}
            {["new", "folder", "rename"].includes(step) && (
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  if (!name.trim()) return;
                  if (step === "new") void run(() => open({ action: "new", name: name.trim(), parentId }));
                  else void edit(step, { name: name.trim(), parentId });
                }}
              >
                <input
                  autoFocus
                  aria-label="名称"
                  placeholder="名称"
                  value={name}
                  onFocus={(e) => e.target.select()}
                  onChange={(e) => setName(e.target.value)}
                />
                <button disabled={!name.trim()} type="submit">
                  {step === "rename" ? "保存" : "创建"}
                </button>
              </form>
            )}
            {step === "search" && (
              <>
                <label className="materials-search">
                  {searchIcon}
                  <input
                    autoFocus
                    aria-label="搜索画布和内容"
                    placeholder="搜索画布和内容"
                    value={query}
                    onChange={(e) => {
                      setQuery(e.target.value);
                      setHits(undefined);
                    }}
                  />
                </label>
                {hits?.map((h, i) => (
                  <button
                    key={i}
                    onClick={() => run(() => open({ action: "board", boardId: h.boardId }, h.elementId))}
                  >
                    {h.elementId ? fileIcon : projectBoardIcon()}
                    <span>{h.title}</span>
                    {h.elementId && <small>{h.name}</small>}
                  </button>
                ))}
                {hits && !hits.length && <p>没有找到匹配内容</p>}
              </>
            )}
            {step === "import" && batch && (
              <>
                {batch.preview.boards.map((b, i) => (
                  <div className="cs-import-item" key={i}>
                    {projectBoardIcon()}
                    <MaterialInfo name={b.name} meta={`${b.elements} 个元素 · ${b.assets} 份素材`} />
                  </div>
                ))}
                <small>
                  新增 {fileSize(batch.preview.uniqueBytes)} · 复用 {fileSize(batch.preview.reusedBytes)}
                </small>
                <button onClick={() => addProject()}>{plusIcon}再选一个项目…</button>
                <hr />
                <button
                  className="cs-confirm"
                  onClick={() =>
                    run(async () => {
                      const data = { paths: batch.paths, token: batch.preview.token };
                      if (batch.path) return open({ ...data, action: "importNew", path: batch.path });
                      const ids = await client.workspace<string[]>({ ...data, action: "import", workspaceId });
                      await open({ action: "board", boardId: ids[0] });
                    })
                  }
                >
                  导入到「{batch.path?.split("/").pop() ?? space?.name}」
                </button>
              </>
            )}
          </>
        )}
      </fieldset>
      {(error || ws.error) && <p role="alert">{error || ws.error}</p>}
    </div>
  );
}
