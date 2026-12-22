import {
  createContext,
  useContext,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  type PointerEvent,
  type ReactNode,
} from "react";
import { copy } from "./copy";
import type { WorkspaceController, WorkspacePane } from "./workspaceState";
import {
  closeIcon,
  gridViewIcon,
  openAlongsideIcon,
  paneGripIcon,
  paneExpandIcon,
  paneCollapseIcon,
  paneMinimizeIcon,
  projectBoardIcon,
} from "./CoreStudioIcons";
import type { Slide } from "./uiTypes";
import "./Workspace.css";

interface Context extends WorkspaceController {
  visible: WorkspacePane[];
  hidden: WorkspacePane[];
  growScale: number;
}
const WorkspaceContext = createContext<Context | null>(null);
export const useWorkspace = () => useContext(WorkspaceContext);

export function WorkspaceProvider({
  workspace,
  children,
}: {
  workspace: WorkspaceController;
  children: ReactNode;
}) {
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
    <WorkspaceContext.Provider value={{ ...workspace, ...layout }}>
      {children}
    </WorkspaceContext.Provider>
  );
}

function fileTitle(file: Slide) {
  return file.source ?? copy.workbench.assets + " / " + file.name;
}

function titleOf(pane: WorkspacePane) {
  if (pane.kind === "canvas") return copy.workspace.canvas;
  if (pane.kind === "file") return pane.file.name;
  return copy.workspace.assets;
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
  if (!workspace) return null;
  const { dispatch, hidden, state } = workspace;
  if (state.solo)
    return (
      <button
        className="workbench-topbar__icon-button"
        type="button"
        title={copy.htmlPresentation.exitFullScreen}
        aria-label={copy.htmlPresentation.exitFullScreen}
        onClick={() => dispatch({ type: "solo", id: null })}
      >
        {paneCollapseIcon}
      </button>
    );
  return (
    <>
      {!!hidden.length && (
        <div className="workspace-minimized">
          {hidden.map((pane) => {
            const title = titleOf(pane);
            const file = pane.kind === "file" ? pane.file : null;
            return (
              <button
                type="button"
                key={pane.id}
                title={file ? fileTitle(file) : title}
                aria-label={copy.workspace.restore(title)}
                onClick={() => dispatch({ type: "restore", id: pane.id })}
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
  const gesture = useRef<{
    rail: HTMLElement;
    x: number;
    start: number;
    total: number;
    minLeft: number;
    minRight: number;
  } | null>(null);
  useEffect(
    () => () => {
      if (gesture.current) {
        delete gesture.current.rail.dataset.resizing;
        gesture.current = null;
      }
    },
    [],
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
        const rail = a.parentElement!;
        gesture.current = {
          rail,
          x: e.clientX,
          start: a.offsetWidth,
          total: a.offsetWidth + b.offsetWidth,
          minLeft:
            parseFloat(
              a.ownerDocument.defaultView!.getComputedStyle(a).minWidth,
            ) || minWidth,
          minRight:
            parseFloat(
              b.ownerDocument.defaultView!.getComputedStyle(b).minWidth,
            ) || minWidth,
        };
        rail.dataset.resizing = "true";
      }}
      onPointerMove={(e) => {
        if (!gesture.current) return;
        const { start, total, x, minLeft, minRight } = gesture.current;
        setShare(
          Math.min(total - minRight, Math.max(minLeft, start + e.clientX - x)) /
            total,
        );
      }}
      onLostPointerCapture={(e) => {
        const rail =
          gesture.current?.rail ?? e.currentTarget.parentElement?.parentElement;
        gesture.current = null;
        if (rail) delete rail.dataset.resizing;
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
  const { dispatch, state } = useWorkspace()!;
  const drag = useRef<{
    start: number;
    rail?: HTMLElement;
    target?: HTMLElement;
    after?: boolean;
  } | null>(null);
  useEffect(
    () => () => {
      const dragState = drag.current;
      drag.current = null;
      if (dragState?.target) delete dragState.target.dataset.dropEdge;
      if (dragState?.rail) delete dragState.rail.dataset.moving;
    },
    [],
  );
  const stopDrag = (e: PointerEvent<HTMLElement>) => {
    const dragState = drag.current;
    drag.current = null;
    if (dragState?.rail) delete dragState.rail.dataset.moving;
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
  const source = pane.kind === "file" ? fileTitle(pane.file) : title;
  return (
    <div className="workspace-heading">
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
          drag.current.rail = rail;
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
      {pane.kind !== "file" && !state.solo && (
        <button
          type="button"
          aria-label={labels.expand(title)}
          title={labels.expand(title)}
          onClick={() => dispatch({ type: "solo", id: pane.id })}
        >
          {paneExpandIcon}
        </button>
      )}
      {pane.kind === "grid" && state.solo === pane.id && (
        <button
          type="button"
          className="workspace-heading__exit-solo"
          aria-label={copy.htmlPresentation.exitFullScreen}
          title={copy.htmlPresentation.exitFullScreen}
          onClick={() => dispatch({ type: "solo", id: null })}
        >
          {paneCollapseIcon}
        </button>
      )}
      {!state.solo && (
        <button
          type="button"
          aria-label={labels.minimize(title)}
          title={labels.minimize(title)}
          onClick={onHide}
        >
          {paneMinimizeIcon}
        </button>
      )}
      {pane.kind === "file" && (
        <button
          type="button"
          aria-label={labels.close(title)}
          title={labels.close(title)}
          onClick={() => dispatch({ type: "close", id: pane.id })}
        >
          {closeIcon}
        </button>
      )}
    </div>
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
  const rail = useRef<HTMLDivElement>(null);
  const solo = workspace?.state.solo;
  const dispatch = workspace?.dispatch;
  useLayoutEffect(() => {
    const doc = rail.current?.ownerDocument;
    if (!doc || !solo || !dispatch) return;
    const exit = (event: KeyboardEvent) => {
      if (
        event.key !== "Escape" ||
        event.defaultPrevented ||
        event.isComposing ||
        doc.querySelector('dialog[open], [aria-modal="true"]')
      )
        return;
      event.preventDefault();
      dispatch({ type: "solo", id: null });
    };
    // Let the active preview, input or popup consume Escape first.
    doc.addEventListener("keydown", exit);
    return () => doc.removeEventListener("keydown", exit);
  }, [solo, dispatch]);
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
      ref={rail}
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
  label,
  pane,
  actions,
  children,
}: {
  label?: string;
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
    // Only scroll the rail. Scrolling the body would move the canvas or a dialog.
    const rail = node.parentElement;
    if (!rail || rail.scrollWidth <= rail.clientWidth) return;
    const box = node.getBoundingClientRect(),
      bounds = rail.getBoundingClientRect();
    if (box.left < bounds.left - 1) rail.scrollLeft += box.left - bounds.left;
    else if (box.right > bounds.right + 1)
      rail.scrollLeft += box.right - bounds.right;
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
  const { state, dispatch, visible, growScale } = workspace;
  const title = label ?? titleOf(pane);
  const single = visible.length === 1;
  const right = visible[visible.indexOf(pane) + 1];
  const minimize = () => {
    // Reuse the displayed content. A minimized pane must never load an original.
    const preview = root.current?.querySelector<HTMLImageElement>(
      ".image-browse-original__full, .html-presentation__native img, .material-preview img",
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
      data-solo={state.solo === pane.id || undefined}
      inert={pane.hidden}
      aria-hidden={pane.hidden || undefined}
      style={{
        order: state.order.indexOf(pane.id),
        flexGrow: pane.weight * growScale,
      }}
      onPointerDownCapture={() => {
        if (!focused) dispatch({ type: "focus", id: pane.id });
      }}
      onCopy={(e) => {
        if (pane.kind !== "canvas") e.stopPropagation();
      }}
      onPaste={(e) => {
        if (pane.kind !== "canvas") e.stopPropagation();
      }}
      onKeyDown={(e) => {
        if (pane.kind !== "canvas" && e.key !== "Escape") e.stopPropagation();
      }}
    >
      {heading}
      <div key="body" className="workspace-body">
        {children}
      </div>
      {right && !pane.hidden && (
        <PaneDivider left={pane} right={right} dispatch={dispatch} />
      )}
    </section>
  );
}
