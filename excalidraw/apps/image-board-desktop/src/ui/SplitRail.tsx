import { createContext, useLayoutEffect, useMemo, useRef, useState, type RefObject } from "react";
import { flushSync } from "react-dom";
import { copy } from "./copy";
import { dock, dropEdge, geometry, type Divider, type Placement } from "./splitLayout";
import type { WorkspaceController } from "./workspaceState";

export const PaneGeometry = createContext<ReturnType<typeof geometry> | null>(null);

export function useGeometry(rail: RefObject<HTMLDivElement | null>, workspace: WorkspaceController | null) {
  const [size, setSize] = useState({ width: 0, height: 0 });
  useLayoutEffect(() => {
    const node = rail.current;
    if (!node) return;
    const measure = () => {
      const width = node.clientWidth, height = node.clientHeight;
      setSize(old => old.width === width && old.height === height ? old : { width, height });
    };
    measure();
    // Measure animated padding before paint, outside ResizeObserver delivery.
    // Updating descendants synchronously inside the observer can trigger a loop.
    const shell = node.closest<HTMLElement>(".desktop-shell");
    const view = node.ownerDocument.defaultView!;
    let frame = 0;
    const tick = () => {
      flushSync(measure);
      frame = view.requestAnimationFrame(tick);
    };
    const track = (event: TransitionEvent) => {
      if (event.target !== shell || event.propertyName !== "padding-left") return;
      view.cancelAnimationFrame(frame);
      frame = 0;
      const moving = event.type === "transitionrun";
      node.toggleAttribute("data-nav-moving", moving);
      if (moving) tick();
      else flushSync(measure);
    };
    const events = ["transitionrun", "transitionend", "transitioncancel"] as const;
    for (const name of events) shell?.addEventListener(name, track);
    const observer = new ResizeObserver(() => { if (!frame) measure(); });
    observer.observe(node);
    return () => {
      view.cancelAnimationFrame(frame);
      node.removeAttribute("data-nav-moving");
      for (const name of events) shell?.removeEventListener(name, track);
      observer.disconnect();
    };
  }, [rail, Boolean(workspace)]);
  const layout = workspace?.state.layout, panes = workspace?.state.panes;
  return useMemo(() => layout && panes && size.width && size.height
    ? geometry(layout, new Set(panes.filter(p => !p.hidden).map(p => p.id)), size.width, size.height)
    : null, [layout, panes, size]);
}

export function previewDrop(rail: HTMLElement, workspace: WorkspaceController, x: number, y: number, source?: string): Placement | undefined {
  clearPreview(rail);
  const frames = Array.from(rail.querySelectorAll<HTMLElement>(":scope > [data-workspace-id]:not([inert])"));
  const target = frames.find(el => {
    const box = el.getBoundingClientRect();
    return x >= box.left && y >= box.top && x < box.right && y < box.bottom;
  });
  const id = target?.dataset.workspaceId;
  if (!target || !id || id === source || workspace.state.solo) return;
  const edge = dropEdge(target.getBoundingClientRect(), x, y, !source);
  if (!edge) return;
  const placement = { target: id, edge };
  if (edge === "top" || edge === "bottom") {
    const moving = source ?? "new-preview";
    const layout = dock(workspace.state.layout, moving, placement);
    const visible = new Set(frames.map(el => el.dataset.workspaceId!));
    visible.add(moving);
    if (geometry(layout, visible, rail.clientWidth, rail.clientHeight).minHeight > rail.clientHeight) return;
  }
  target.dataset.dropEdge = edge;
  return placement;
}
export function clearPreview(rail: HTMLElement) {
  const target = rail.querySelector<HTMLElement>(":scope > [data-drop-edge]");
  if (target) delete target.dataset.dropEdge;
}

export function PaneDivider({ divider, dispatch }: { divider: Divider; dispatch: WorkspaceController["dispatch"] }) {
  const { axis, a, b, start, total, min, max, top, left, width, height } = divider;
  const x = axis === "x";
  const gesture = useRef<{ rail: HTMLElement; origin: number } | null>(null);
  const stop = () => {
    if (gesture.current) delete gesture.current.rail.dataset.resizing;
    gesture.current = null;
  };
  useLayoutEffect(() => stop, []);
  const set = (size: number) => {
    if (max <= min) return;
    dispatch({ type: "size", left: a, right: b, lengths: divider.lengths,
      share: Math.max(min, Math.min(max, size)) / total });
  };
  return <div className="workspace-divider" role="separator" tabIndex={0}
    style={{ top, left, width, height }} aria-label={copy.workspace.size}
    aria-orientation={x ? "vertical" : "horizontal"} aria-valuenow={Math.round(start / total * 100)}
    onPointerDown={event => {
      if (event.button !== 0) return;
      event.preventDefault();
      const rail = event.currentTarget.parentElement!;
      gesture.current = { rail, origin: (x ? event.clientX : event.clientY) - start };
      rail.dataset.resizing = axis;
      event.currentTarget.setPointerCapture(event.pointerId);
    }}
    onPointerMove={event => {
      if (gesture.current) set((x ? event.clientX : event.clientY) - gesture.current.origin);
    }}
    onLostPointerCapture={stop}
    onKeyDown={event => {
      const delta = event.key === (x ? "ArrowLeft" : "ArrowUp") ? -1 : event.key === (x ? "ArrowRight" : "ArrowDown") ? 1 : 0;
      if (!delta) return;
      event.preventDefault();
      event.stopPropagation();
      set(start + delta * total * .05);
    }} />;
}
