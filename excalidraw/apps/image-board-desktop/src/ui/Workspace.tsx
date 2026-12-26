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
import { copy } from "./copy";
import type { WorkspaceController, WorkspacePane } from "./workspaceState";
import {
  closeIcon,
  gridViewIcon,
  openAlongsideIcon,
  fileIcon,
  LineIcon,
  paneExpandIcon,
  paneCollapseIcon,
  paneMinimizeIcon,
} from "./CoreStudioIcons";
import type { Slide } from "./uiTypes";
import { clearPreview, PaneGeometry, PaneDivider, previewDrop, useGeometry } from "./SplitRail";
import type { Placement } from "./splitLayout";
import "./Workspace.css";

interface Context extends WorkspaceController {
  visible: WorkspacePane[];
  hidden: WorkspacePane[];
  materialDrop: { current: ((placement: Placement) => void) | null };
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
  const materialDrop = useRef<((placement: Placement) => void) | null>(null);
  const { panes, order } = workspace.state;
  const layout = useMemo(() => {
    const byId = new Map(panes.map((pane) => [pane.id, pane]));
    const ordered = order.map((id) => byId.get(id)!);
    const visible = ordered.filter((p) => !p.hidden);
    return {
      visible,
      hidden: ordered.filter((p) => p.hidden),
    };
  }, [panes, order]);
  return (
    <WorkspaceContext.Provider value={{ ...workspace, ...layout, materialDrop }}>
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
  onOpen: (below: boolean) => void;
  pair?: boolean;
}) {
  const [shift, setShift] = useState(false);
  useEffect(() => {
    const update = (e: KeyboardEvent) => setShift(e.shiftKey);
    const reset = () => setShift(false);
    window.addEventListener("keydown", update);
    window.addEventListener("keyup", update);
    window.addEventListener("blur", reset);
    return () => {
      window.removeEventListener("keydown", update);
      window.removeEventListener("keyup", update);
      window.removeEventListener("blur", reset);
    };
  }, []);
  const label = pair ? copy.workspace.pair : copy.workspace.add;
  const below = pair ? "上下对比" : "在下方打开";
  return (
    <button
      type="button"
      className="workspace-open"
      title={shift ? below : `${label} · Shift + 点击${below}`}
      aria-label={shift ? below : label}
      data-below={shift}
      onDoubleClick={(event) => event.stopPropagation()}
      onClick={(event) => {
        // Preserve multi-selection when a hover action appears under the cursor.
        if (
          (event.metaKey || event.ctrlKey || event.shiftKey) &&
          event.currentTarget.closest("[data-source-row]")
        )
          return;
        event.stopPropagation();
        onOpen(event.shiftKey);
      }}
    >
      {openAlongsideIcon}
    </button>
  );
}

export function WorkspaceTools({ captions }: {
  captions: ReadonlyMap<string, { label: string; fullTitle: string; paneIcon?: ReactNode }>;
}) {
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
        <div className="workspace-minimized" role="group" aria-label="已收起的窗口"
          onWheel={event => {
            const strip = event.currentTarget;
            if (!event.deltaX && strip.scrollWidth > strip.clientWidth) strip.scrollLeft += event.deltaY;
          }}>
          {hidden.map((pane) => {
            const caption = captions.get(pane.id);
            const title = caption?.label ?? titleOf(pane);
            return (
              <button
                type="button"
                key={pane.id}
                title={copy.workspace.restore(caption?.fullTitle || title)}
                aria-label={copy.workspace.restore(title)}
                onClick={() => dispatch({ type: "restore", id: pane.id })}
              >
                <div className="workspace-caption__icon" aria-hidden="true">
                  {caption?.paneIcon ?? paneSymbol(pane)}
                </div>
                <span>{title}</span>
              </button>
            );
          })}
        </div>
      )}
    </>
  );
}

function PaneMenu({ pane, onHide }: { pane: WorkspacePane; onHide: () => void }) {
  const { dispatch, state } = useWorkspace()!;
  const { id } = pane;
  const image = pane.kind === "file" && (pane.file.kind === "image" || pane.file.kind === "svg");
  const [open, setOpen] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  useLayoutEffect(() => {
    if (!open) return;
    root.current?.querySelector<HTMLButtonElement>('[role="menuitem"]')?.focus({ preventScroll: true });
    const dismiss = (event: globalThis.PointerEvent) => {
      if (!root.current?.contains(event.target as Node)) setOpen(false);
    };
    document.addEventListener("pointerdown", dismiss, true);
    return () => document.removeEventListener("pointerdown", dismiss, true);
  }, [open]);
  const close = () => {
    setOpen(false);
    trigger.current?.focus({ preventScroll: true });
  };
  return (
    <div className="image-pane-menu" ref={root}
      onBlur={e => { if (!e.currentTarget.contains(e.relatedTarget)) setOpen(false); }}
      onKeyDown={e => {
        if (open && (e.key === "ArrowDown" || e.key === "ArrowUp")) {
          e.preventDefault();
          e.stopPropagation();
          const items = Array.from(e.currentTarget.querySelectorAll<HTMLButtonElement>('[role="menuitem"]'));
          const index = items.indexOf(e.target as HTMLButtonElement);
          items[(index + items.length + (e.key === "ArrowDown" ? 1 : -1)) % items.length]?.focus();
        }
        if (open && e.key === "Escape") {
          e.preventDefault();
          e.stopPropagation();
          close();
        }
      }}>
      <button type="button" ref={trigger} title="窗口菜单" aria-label="窗口菜单"
        aria-haspopup="menu" aria-expanded={open} onClick={() => setOpen(!open)}>
        <svg viewBox="0 0 20 20" fill="currentColor" aria-hidden="true">
          {[4, 10, 16].map(x => <circle key={x} cx={x} cy="10" r="1.5" />)}
        </svg>
      </button>
      {open && (
        <div role="menu" aria-label="窗口菜单" className="image-pane-menu__popup">
          {image && (
            <button type="button" role="menuitem" onClick={() => {
              close();
              dispatch({ type: "toolbar", id, hidden: !pane.toolbarHidden });
            }}>{pane.toolbarHidden ? "显示底部工具栏" : "隐藏底部工具栏"}</button>
          )}
          <button type="button" role="menuitem" onClick={() => {
            close();
            dispatch({ type: "solo", id: state.solo ? null : id });
          }}>{state.solo ? "退出独占" : "独占窗口"}</button>
          {!state.solo && <button type="button" role="menuitem" onClick={() => { close(); onHide(); }}>收起窗口</button>}
          {pane.kind === "file" && <button type="button" role="menuitem" onClick={() => {
            close();
            dispatch({ type: "close", id });
          }}>关闭窗口</button>}
        </div>
      )}
    </div>
  );
}

function paneSymbol(pane: WorkspacePane) {
  if (pane.kind === "canvas") return (
    <LineIcon>
      <rect x="3" y="3" width="18" height="18" rx="4" />
      <path d="M3 9h18M9 9v12" />
    </LineIcon>
  );
  if (pane.kind === "grid") return gridViewIcon;
  if (pane.file.kind === "html") return <LineIcon><path d="m7 7-5 5 5 5m10-10 5 5-5 5M14 4l-4 16" /></LineIcon>;
  return fileIcon;
}

function PaneTitle({
  pane,
  title,
  paneIcon,
  fullTitle,
  children,
  single,
  onHide,
}: {
  pane: WorkspacePane;
  title: string;
  paneIcon?: ReactNode;
  fullTitle?: string;
  children?: ReactNode;
  single: boolean;
  onHide: () => void;
}) {
  const workspace = useWorkspace()!;
  const { dispatch, state } = workspace;
  const drag = useRef<{ x: number; y: number; rail: HTMLElement; placement?: Placement } | null>(null);
  const cancel = () => {
    if (!drag.current) return;
    const { rail } = drag.current;
    clearPreview(rail);
    delete rail.dataset.moving;
    drag.current = null;
  };
  useEffect(() => {
    const escape = (event: KeyboardEvent) => {
      if (event.key !== "Escape" || !drag.current) return;
      event.preventDefault();
      event.stopPropagation();
      cancel();
    };
    window.addEventListener("keydown", escape, true);
    return () => { cancel(); window.removeEventListener("keydown", escape, true); };
  }, []);
  const stopDrag = (e: PointerEvent<HTMLElement>) => {
    const placement = drag.current?.placement;
    cancel();
    if (e.type === "pointerup" && placement) dispatch({ type: "dock", id: pane.id, placement });
  };
  const labels = copy.workspace;
  const source = fullTitle || (pane.kind === "file" ? fileTitle(pane.file) : title);
  return (
    <div className="workspace-heading">
      <div
        className="workspace-caption"
        title={source}
        onPointerDown={(e) => {
          if (single || e.button !== 0) return;
          e.currentTarget.setPointerCapture(e.pointerId);
          drag.current = { x: e.clientX, y: e.clientY, rail: e.currentTarget.closest<HTMLElement>(".workspace-rail")! };
        }}
        onPointerMove={(e) => {
          const g = drag.current;
          if (!g || (!g.rail.dataset.moving && Math.hypot(e.clientX - g.x, e.clientY - g.y) < 5)) return;
          g.rail.dataset.moving = pane.id;
          g.placement = previewDrop(g.rail, workspace, e.clientX, e.clientY, pane.id);
        }}
        onPointerUp={stopDrag}
        onPointerCancel={stopDrag}
        onLostPointerCapture={stopDrag}
      >
        <div className="workspace-caption__icon" aria-hidden="true">{paneIcon ?? paneSymbol(pane)}</div>
        <span>{title}</span>
      </div>
      {children}
      {pane.kind === "file" && pane.preview && (
        <button
          type="button"
          title={labels.pinPreview}
          aria-label={labels.pinPreview}
          onClick={() => dispatch({ type: "open", files: [pane.file], ids: [pane.file.id] })}
        >
          <LineIcon>
            <path d="m14 3 7 7-3 1-4.5 4.5-1 4-8-8 4-1L13 6zM8.5 15.5 3 21" />
          </LineIcon>
        </button>
      )}
      <PaneMenu pane={pane} onHide={onHide} />
      {!state.solo && (
        <button
          type="button"
          aria-label={labels.expand(title)}
          title={labels.expand(title)}
          onClick={() => dispatch({ type: "solo", id: pane.id })}
        >
          {paneExpandIcon}
        </button>
      )}
      {state.solo === pane.id && (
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
  const layout = useGeometry(rail, workspace);
  const canvasRect = layout?.boxes.get("canvas");
  const lastCanvasRect = useRef(canvasRect);
  useLayoutEffect(() => {
    // A pure translation does not trigger the canvas ResizeObserver.
    const previous = lastCanvasRect.current;
    lastCanvasRect.current = canvasRect;
    if (previous && canvasRect && (previous.left !== canvasRect.left || previous.top !== canvasRect.top)) {
      onCanvasMove();
    }
  }, [canvasRect, onCanvasMove]);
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
      onDragStartCapture={() => { workspace.materialDrop.current = null; }}
      onDragEndCapture={e => {
        clearPreview(e.currentTarget);
        workspace.materialDrop.current = null;
        delete e.currentTarget.dataset.draggingMaterial;
      }}
      onDragLeaveCapture={e => {
        if (e.relatedTarget instanceof Node && e.currentTarget.contains(e.relatedTarget)) return;
        if (workspace.materialDrop.current) clearPreview(e.currentTarget);
      }}
      onDragOverCapture={e => {
        if (!workspace.materialDrop.current) return;
        e.currentTarget.dataset.draggingMaterial = "true";
        if (!previewDrop(e.currentTarget, workspace, e.clientX, e.clientY)) return;
        e.preventDefault();
        e.stopPropagation();
        e.dataTransfer.dropEffect = "copy";
      }}
      onDropCapture={e => {
        const open = workspace.materialDrop.current;
        if (!open) return;
        workspace.materialDrop.current = null;
        delete e.currentTarget.dataset.draggingMaterial;
        const placement = previewDrop(e.currentTarget, workspace, e.clientX, e.clientY);
        clearPreview(e.currentTarget);
        if (!placement) {
          // A project thumbnail is not an external file. Don't let the browser
          // import its thumbnail URL. Linked files keep the normal canvas drop.
          if (e.dataTransfer.types.includes("application/x-corestudio-project-image")) {
            e.preventDefault();
            e.stopPropagation();
          }
          return;
        }
        e.preventDefault();
        e.stopPropagation();
        open(placement);
      }}
    >
      {split && layout && (
        <div aria-hidden="true" className="workspace-scroll-extent"
          style={{ width: layout.minWidth, height: layout.minHeight }} />
      )}
      <PaneGeometry.Provider value={layout}>
        <WorkspacePanel pane={canvas}>{children}</WorkspacePanel>
        {panels}
      </PaneGeometry.Provider>
      {layout?.dividers.map(divider => (
        <PaneDivider key={`${divider.axis}:${divider.a}:${divider.b}`} divider={divider} dispatch={workspace.dispatch} />
      ))}
    </div>
  );
}

export function WorkspacePanel({
  label,
  fullTitle,
  paneIcon,
  pane,
  actions,
  dropHandlers,
  children,
}: {
  dropHandlers?: Pick<React.HTMLAttributes<HTMLElement>, "onDragOver" | "onDragLeave" | "onDrop">;
  label?: string;
  fullTitle?: string;
  paneIcon?: ReactNode;
  pane?: WorkspacePane;
  actions?: ReactNode;
  children: ReactNode;
}) {
  const workspace = useWorkspace();
  const root = useRef<HTMLElement>(null);
  const layout = useContext(PaneGeometry);
  const boxStyle = pane && layout?.boxes.get(pane.id);
  const focused = !!pane && workspace?.state.focus === pane.id;
  useLayoutEffect(() => {
    // Expanding a hidden grid to window width changes its row count and clamps scrollTop.
    // Keep the last visible viewport while the pane has no layout rectangle.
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
    if (!node || !focused || pane?.hidden || !layout?.overflows) return;
    // Only scroll the rail. Scrolling the body would move the canvas or a dialog.
    const rail = node.parentElement;
    if (!rail || !boxStyle) return;
    const box = node.getBoundingClientRect(),
      bounds = rail.getBoundingClientRect();
    if (box.left < bounds.left - 1) rail.scrollLeft += box.left - bounds.left;
    else if (box.right > bounds.right + 1)
      rail.scrollLeft += box.right - bounds.right;
    if (box.top < bounds.top - 1) rail.scrollTop += box.top - bounds.top;
    else if (box.bottom > bounds.bottom + 1) rail.scrollTop += box.bottom - bounds.bottom;
  }, [focused, pane?.hidden, workspace?.state.order, !!boxStyle, layout?.overflows]);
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
  const { state, dispatch, visible } = workspace;
  const title = label ?? titleOf(pane);
  const single = visible.length === 1;
  const minimize = () => dispatch({ type: "hide", id: pane.id });
  const heading = !pane.hidden && !(single && pane.kind === "canvas") && (
    <PaneTitle pane={pane} title={title} paneIcon={paneIcon} fullTitle={fullTitle} single={single} onHide={minimize}>
      {actions}
    </PaneTitle>
  );
  return (
    <section
      ref={root}
      className="workspace-panel"
      {...dropHandlers}
      aria-label={title}
      data-workspace-id={pane.id}
      data-kind={pane.kind}
      data-focused={focused}
      data-solo={state.solo === pane.id || undefined}
      inert={pane.hidden}
      aria-hidden={pane.hidden || undefined}
      style={boxStyle}
      onFocusCapture={() => {
        if (!focused) dispatch({ type: "focus", id: pane.id });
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
    </section>
  );
}
