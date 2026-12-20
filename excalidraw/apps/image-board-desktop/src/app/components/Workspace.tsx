import {
  createContext,
  useContext,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type PointerEvent,
  type ReactNode,
} from "react";
import { createPortal } from "react-dom";
import { copy } from "../copy";
import { initialDirectoryView } from "../linkedBrowserModel";
import {
  slideKey,
  type WorkspaceAction,
  type WorkspaceController,
  type WorkspacePane,
} from "../workspace";
import type { LinkedRoot } from "../../shared/linkedDirectories";
import {
  closeIcon,
  gridViewIcon,
  imageAssetsIcon,
  openAlongsideIcon,
  paneGripIcon,
  paneMinimizeIcon,
  plusIcon,
  projectBoardIcon,
  projectFolderIcon,
  recentProjectIcon,
} from "./CoreStudioIcons";
import type { Slide } from "./PresentationDeck";
import "./Workspace.css";

interface Context extends WorkspaceController {
  roots: readonly LinkedRoot[];
  visible: WorkspacePane[];
  hidden: WorkspacePane[];
  growScale: number;
  slot: HTMLElement | null;
  setSlot: (node: HTMLElement | null) => void;
}
const WorkspaceContext = createContext<Context | null>(null);
export const useWorkspace = () => useContext(WorkspaceContext);

export function WorkspaceProvider({
  workspace,
  roots,
  children,
}: {
  workspace: WorkspaceController;
  roots: readonly LinkedRoot[];
  children: ReactNode;
}) {
  const [slot, setSlot] = useState<HTMLElement | null>(null);
  const { panes, order } = workspace.state;
  const layout = useMemo(() => {
    const byId = new Map(panes.map((pane) => [pane.id, pane]));
    const ordered = order.map((id) => byId.get(id)!);
    const visible = ordered.filter((p) => !p.hidden);
    // If flex-grow adds up to less than one the browser leaves unused space.
    // Normalize only visible columns, retaining their original ratios for restore.
    const total = visible.reduce((sum, p) => sum + p.weight, 0);
    return {
      visible,
      hidden: ordered.filter((p) => p.hidden),
      growScale: visible.length / total,
    };
  }, [panes, order]);
  return (
    <WorkspaceContext.Provider
      value={{ ...workspace, ...layout, roots, slot, setSlot }}
    >
      {children}
    </WorkspaceContext.Provider>
  );
}

function fileTitle(file: Slide) {
  return file.source ?? copy.workbench.assets + " / " + file.name;
}

function titleOf(pane: WorkspacePane, roots: readonly LinkedRoot[]) {
  if (pane.kind === "canvas") return copy.workspace.canvas;
  if (pane.kind === "file") return pane.files[pane.index].name;
  if (!pane.view) return copy.workspace.assets;
  const { scope, relative } = pane.view;
  if (scope === "recent") return copy.linked.recent;
  const folder =
    roots.find((root) => root.id === scope)?.name ?? copy.linked.all;
  return relative ? folder + "/" + relative : folder;
}

export function OpenAlongside({
  onOpen,
  pair = false,
}: {
  onOpen: () => void;
  pair?: boolean;
}) {
  const label = pair ? copy.workspace.pair : copy.workspace.add;
  return (
    <button
      type="button"
      className="workspace-open"
      title={label}
      aria-label={label}
      onDoubleClick={(event) => event.stopPropagation()}
      onClick={(event) => {
        // Preserve multi-selection when a hover action appears under the cursor.
        if (
          (event.metaKey || event.ctrlKey || event.shiftKey) &&
          event.currentTarget.closest("[data-source-row]")
        )
          return;
        event.stopPropagation();
        onOpen();
      }}
    >
      {openAlongsideIcon}
    </button>
  );
}

export function WorkspaceTools() {
  const workspace = useWorkspace();
  const [open, setOpen] = useState(false);
  const trigger = useRef<HTMLButtonElement>(null);
  const picker = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = picker.current;
    if (!el || !open) return;
    const doc = el.ownerDocument;
    const dismiss = (e: Event) => {
      if (!el.contains(e.target as Node)) setOpen(false);
    };
    doc.addEventListener("pointerdown", dismiss, true);
    doc.addEventListener("focusin", dismiss);
    return () => {
      doc.removeEventListener("pointerdown", dismiss, true);
      doc.removeEventListener("focusin", dismiss);
    };
  }, [open]);
  if (!workspace) return null;
  const { state, dispatch, roots, setSlot, hidden } = workspace;
  const labels = copy.workspace;
  const choose = (action: WorkspaceAction) => {
    setOpen(false);
    dispatch(action);
  };
  const entry = (
    text: string,
    icon: ReactNode,
    action: WorkspaceAction,
    key = text,
    tooltip = text,
  ) => (
    <button
      type="button"
      key={key}
      onClick={() => choose(action)}
      title={tooltip}
    >
      {icon}
      <span>{text}</span>
    </button>
  );
  const directories = roots.filter((root) => root.linked);
  return (
    <>
      <div className="workspace-single" ref={setSlot} />
      {!!hidden.length && (
        <div className="workspace-minimized">
          {hidden.map((pane) => {
            const title = titleOf(pane, roots);
            const file = pane.kind === "file" ? pane.files[pane.index] : null;
            return (
              <button
                type="button"
                key={pane.id}
                title={file ? fileTitle(file) : title}
                aria-label={labels.restore(title)}
                onClick={() => choose({ type: "restore", id: pane.id })}
              >
                {pane.thumbnail ? (
                  <img src={pane.thumbnail} alt="" draggable={false} />
                ) : pane.kind === "canvas" ? (
                  projectBoardIcon()
                ) : file ? (
                  <small>
                    {file.kind === "markdown" ? "MD" : file.kind.toUpperCase()}
                  </small>
                ) : (
                  gridViewIcon
                )}
                <span>{title}</span>
              </button>
            );
          })}
        </div>
      )}
      <div
        className="workspace-picker"
        ref={picker}
        onKeyDown={(e) => {
          e.stopPropagation();
          if (e.key === "Escape") {
            setOpen(false);
            trigger.current?.focus();
          }
        }}
      >
        <button
          type="button"
          className="workbench-topbar__icon-button"
          ref={trigger}
          aria-label={labels.add}
          title={labels.add}
          aria-expanded={open}
          onClick={() => setOpen(!open)}
        >
          {plusIcon}
        </button>
        {open && (
          <div className="workspace-list" role="group" aria-label={labels.add}>
            {entry(labels.canvas, projectBoardIcon(), {
              type: "restore",
              id: "canvas",
            })}
            {entry(labels.assets, gridViewIcon, { type: "grid" })}
            {!!directories.length && (
              <>
                <small>{copy.linked.directories}</small>
                {entry(copy.linked.recent, recentProjectIcon, {
                  type: "grid",
                  view: { ...initialDirectoryView, scope: "recent" },
                })}
                {entry(copy.linked.all, projectFolderIcon, {
                  type: "grid",
                  view: initialDirectoryView,
                })}
                {directories.map((root) =>
                  entry(
                    root.name,
                    projectFolderIcon,
                    {
                      type: "grid",
                      view: { ...initialDirectoryView, scope: root.id },
                    },
                    root.id,
                  ),
                )}
              </>
            )}
            {!!state.recent.length && (
              <>
                <small>{labels.recent}</small>
                {state.recent.map((file) => {
                  const sameName = state.recent.some(
                    (other) => other !== file && other.name === file.name,
                  );
                  return entry(
                    sameName ? fileTitle(file) : file.name,
                    imageAssetsIcon,
                    { type: "open", files: state.recent, ids: [file.id] },
                    slideKey(file),
                    fileTitle(file),
                  );
                })}
              </>
            )}
          </div>
        )}
      </div>
    </>
  );
}

const itemSelector = "[data-workspace-id]:not([inert])";
const minWidth = 320;

function visibleFrames(parent: HTMLElement) {
  return Array.from(parent.querySelectorAll<HTMLElement>(itemSelector)).sort(
    (a, b) => Number(a.style.order) - Number(b.style.order),
  );
}

function PaneDivider({
  left,
  right,
  dispatch,
}: {
  left: WorkspacePane;
  right: WorkspacePane;
  dispatch: WorkspaceController["dispatch"];
}) {
  const gesture = useRef<{ x: number; start: number; total: number } | null>(
    null,
  );
  const setShare = (share: number) =>
    dispatch({ type: "size", left: left.id, right: right.id, share });
  const share = left.weight / (left.weight + right.weight);
  return (
    <div
      className="workspace-divider"
      role="separator"
      tabIndex={0}
      aria-orientation="vertical"
      aria-label={copy.workspace.size}
      aria-valuenow={Math.round(share * 100)}
      onPointerDown={(e) => {
        if (e.button !== 0) return;
        const node = e.currentTarget;
        const a = node.parentElement!;
        const b = visibleFrames(a.parentElement!).find(
          (n) => n.dataset.workspaceId === right.id,
        );
        if (!b) return;
        e.preventDefault();
        node.setPointerCapture(e.pointerId);
        gesture.current = {
          x: e.clientX,
          start: a.offsetWidth,
          total: a.offsetWidth + b.offsetWidth,
        };
        a.parentElement!.dataset.resizing = "true";
      }}
      onPointerMove={(e) => {
        if (!gesture.current) return;
        const { start, total, x } = gesture.current;
        setShare(
          Math.min(
            total - minWidth,
            Math.max(minWidth, start + e.clientX - x),
          ) / total,
        );
      }}
      onLostPointerCapture={(e) => {
        gesture.current = null;
        delete e.currentTarget.parentElement!.parentElement!.dataset.resizing;
      }}
      onKeyDown={(e) => {
        if (e.key !== "ArrowLeft" && e.key !== "ArrowRight") return;
        e.preventDefault();
        e.stopPropagation();
        setShare(share + (e.key === "ArrowLeft" ? -0.05 : 0.05));
      }}
    />
  );
}

function PaneTitle({
  pane,
  title,
  children,
  single,
  onHide,
}: {
  pane: WorkspacePane;
  title: string;
  children?: ReactNode;
  single: boolean;
  onHide: () => void;
}) {
  const { dispatch } = useWorkspace()!;
  const drag = useRef<{
    start: number;
    target?: HTMLElement;
    after?: boolean;
  } | null>(null);
  const stopDrag = (e: PointerEvent<HTMLElement>) => {
    const dragState = drag.current;
    drag.current = null;
    if (!dragState?.target) return;
    const target = dragState.target;
    delete target.dataset.dropEdge;
    delete e.currentTarget.closest<HTMLElement>(".workspace-rail")?.dataset
      .moving;
    if (e.type !== "pointerup" || target.dataset.workspaceId === pane.id)
      return;
    const others = visibleFrames(target.parentElement!).filter(
      (el) => el.dataset.workspaceId !== pane.id,
    );
    const before = dragState.after
      ? others[others.indexOf(target) + 1]
      : target;
    dispatch({
      type: "move",
      id: pane.id,
      before: before?.dataset.workspaceId,
    });
  };
  const labels = copy.workspace;
  const source =
    pane.kind === "file" ? fileTitle(pane.files[pane.index]) : title;
  return (
    <header className="workspace-heading">
      <div
        className="workspace-caption"
        title={source}
        onPointerDown={(e) => {
          if (single || e.button !== 0) return;
          e.currentTarget.setPointerCapture(e.pointerId);
          drag.current = { start: e.clientX };
        }}
        onPointerMove={(e) => {
          if (!drag.current || Math.abs(e.clientX - drag.current.start) < 5)
            return;
          const rail = e.currentTarget.closest<HTMLElement>(".workspace-rail")!;
          rail.dataset.moving = "true";
          const frames = visibleFrames(rail);
          const target =
            frames.find((f) => e.clientX < f.getBoundingClientRect().right) ??
            frames.at(-1)!;
          const box = target.getBoundingClientRect();
          if (drag.current.target) delete drag.current.target.dataset.dropEdge;
          drag.current.target = target;
          drag.current.after = e.clientX > box.x + box.width / 2;
          if (target.dataset.workspaceId !== pane.id)
            target.dataset.dropEdge = drag.current.after ? "right" : "left";
        }}
        onPointerUp={stopDrag}
        onPointerCancel={stopDrag}
        onLostPointerCapture={stopDrag}
      >
        {!single && paneGripIcon}
        <span>{title}</span>
      </div>
      {children}
      <button
        type="button"
        aria-label={labels.minimize(title)}
        title={labels.minimize(title)}
        onClick={onHide}
      >
        {paneMinimizeIcon}
      </button>
      {pane.kind !== "canvas" && (
        <button
          type="button"
          aria-label={labels.close(title)}
          title={labels.close(title)}
          onClick={() => dispatch({ type: "close", id: pane.id })}
        >
          {closeIcon}
        </button>
      )}
    </header>
  );
}

export function WorkspaceRail({
  children,
  panels,
  onCanvasMove,
}: {
  children: ReactNode;
  panels: ReactNode;
  onCanvasMove: () => void;
}) {
  const workspace = useWorkspace();
  if (!workspace)
    return (
      <div className="image-board-shell">
        {children}
        {panels}
      </div>
    );
  const canvas = workspace.state.panes[0];
  const split = workspace.visible.length > 1;
  return (
    <div
      className="image-board-shell workspace-rail"
      data-split={split}
      data-canvas-hidden={canvas.hidden}
      onScroll={split && !canvas.hidden ? onCanvasMove : undefined}
    >
      <WorkspacePanel pane={canvas}>{children}</WorkspacePanel>
      {panels}
    </div>
  );
}

export function WorkspacePanel({
  pane,
  actions,
  children,
}: {
  pane?: WorkspacePane;
  actions?: ReactNode;
  children: ReactNode;
}) {
  const workspace = useWorkspace();
  const root = useRef<HTMLElement>(null);
  const focused = !!pane && workspace?.state.focus === pane.id;
  useLayoutEffect(() => {
    // Expanding a hidden grid to window width changes its row count and clamps scrollTop.
    // Keep the last visible viewport while out of the flex layout.
    const body = root.current?.querySelector<HTMLElement>(
      ":scope > .workspace-body",
    );
    const Observer = body?.ownerDocument.defaultView?.ResizeObserver;
    if (!body || !Observer || !pane || pane.hidden) return;
    const observer = new Observer((entries) => {
      const { width, height } = entries[0].contentRect;
      if (width && height) {
        body.style.setProperty("--pane-width", width + "px");
        body.style.setProperty("--pane-height", height + "px");
      }
    });
    observer.observe(body);
    return () => observer.disconnect();
  }, [pane?.id, pane?.hidden]);
  useLayoutEffect(() => {
    const node = root.current;
    if (!node || !focused || pane?.hidden) return;
    node.scrollIntoView?.({ inline: "nearest", block: "nearest" });
  }, [focused, pane?.hidden, workspace?.state.order]);
  if (!workspace) return <>{children}</>;
  // The launcher and its future file pane need the same wrapper and keyed
  // body so pinning a preview does not detach its iframe from the document.
  if (!pane)
    return (
      <section className="workspace-spare">
        <div key="body" className="workspace-body">
          {children}
        </div>
      </section>
    );
  const { state, slot, roots, dispatch, visible, growScale } = workspace;
  const title = titleOf(pane, roots);
  const single = visible.length === 1;
  const right = visible[visible.indexOf(pane) + 1];
  const minimize = () => {
    // Reuse the displayed content. A minimized pane must never load an original.
    const preview = root.current?.querySelector<HTMLImageElement>(
      ".image-browse-original__full, .html-presentation__native img, .workspace-image-tile img, .linked-tile img",
    );
    dispatch({ type: "hide", id: pane.id, thumbnail: preview?.src });
  };
  const heading = !pane.hidden && !(single && pane.kind === "canvas") && (
    <PaneTitle pane={pane} title={title} single={single} onHide={minimize}>
      {actions}
    </PaneTitle>
  );
  return (
    <section
      ref={root}
      className="workspace-panel"
      aria-label={title}
      data-workspace-id={pane.id}
      data-kind={pane.kind}
      inert={pane.hidden}
      aria-hidden={pane.hidden || undefined}
      style={{
        order: state.order.indexOf(pane.id),
        flexGrow: pane.weight * growScale,
      }}
      onCopy={(e) => {
        if (pane.kind !== "canvas") e.stopPropagation();
      }}
      onPaste={(e) => {
        if (pane.kind !== "canvas") e.stopPropagation();
      }}
      onKeyDown={(e) => {
        if (pane.kind !== "canvas") e.stopPropagation();
      }}
    >
      {heading && single && slot ? createPortal(heading, slot) : heading}
      <div key="body" className="workspace-body">
        {children}
      </div>
      {right && !pane.hidden && (
        <PaneDivider left={pane} right={right} dispatch={dispatch} />
      )}
    </section>
  );
}
