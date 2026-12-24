import React, { useEffect, useLayoutEffect, useRef, useState } from "react";
import { CaptureUpdateAction } from "@excalidraw/excalidraw";
import type { AppState, ExcalidrawImperativeAPI } from "@excalidraw/excalidraw/types";
import { cardOf } from "../../kernel/cards";
import { describeSelection } from "../../artifactReference";
import type { KernelHttpClient } from "../client/kernelClient";
import type { ProjectSnapshotPayload } from "../client/types";
import { PresentationFrame } from "../workspace/PresentationFrame";
import { copy } from "../ui/copy";
import "./HtmlWorkspace.css";

type Width = "auto" | "desktop" | "slides" | "phone";
const widths = { auto: 0, desktop: 1280, slides: 0, phone: 390 };

export function HtmlSurface({ client, projectId, title, asset, placement, width, slot, onExit, onHand }: {
  client: KernelHttpClient;
  projectId: string;
  title: string;
  asset: string;
  placement: string;
  width: Width;
  slot: number;
  onExit: () => void;
  onHand: () => void;
}) {
  const stage = useRef<HTMLDivElement>(null);
  const fixed = widths[width];
  useLayoutEffect(() => {
    const node = stage.current;
    const view = node?.ownerDocument.defaultView;
    if (!node || !view || !fixed) return;
    const observer = new view.ResizeObserver(([{ contentRect }]) => {
      if (contentRect.width <= 0) return;
      const scale = Math.min(1, contentRect.width / fixed);
      node.style.setProperty("--page-scale", String(scale));
    });
    observer.observe(node);
    return () => observer.disconnect();
  }, [fixed]);
  return (
    <div className="v2-html-card v2-html-card--frameless" data-slot={slot >= 0 ? slot : undefined}>
      <div ref={stage} className={`v2-html-card__stage v2-html-card__stage--${width}`}>
        <PresentationFrame
          title={title} client={client} projectId={projectId} asset={asset} placement={placement} onExit={onExit}
          className="v2-html-card__frame" canvas={{ compare: slot >= 0, onHand }}
          style={fixed ? {
            width: fixed, height: "calc(100% / var(--page-scale, 1))",
            transform: "scale(var(--page-scale, 1))", transformOrigin: "top center",
          } : undefined}
        />
      </div>
    </div>
  );
}

function widthPicker(value: Width, change: (width: Width) => void) {
  return <select className="html-width" aria-label="网页宽度" value={value}
    onChange={e => change(e.target.value as Width)}>
    {(Object.keys(widths) as Width[]).map(key =>
      <option key={key} value={key}>{copy.htmlPresentation.viewports[key]}{widths[key] ? " " + widths[key] : ""}</option>)}
  </select>;
}

export function useHtmlWorkspace(
  apiRef: React.RefObject<ExcalidrawImperativeAPI | null>,
  snapshot: ProjectSnapshotPayload, selected: readonly string[], readOnly: boolean,
  onEditEnd: () => void, onCopy: (text: string) => void, onNotice?: (message: string) => void,
) {
  const host = useRef<HTMLDivElement>(null);
  const [widthsById, setWidths] = useState<Record<string, Width>>({});
  const [pair, setPair] = useState<string[]>([]);
  const [compareWidth, setCompareWidth] = useState<Width>("auto");
  const comparing = pair.length === 2;
  const [hand, setHand] = useState(false);
  const [space, setSpace] = useState(false);
  const saved = useRef<Pick<AppState, "scrollX" | "scrollY" | "zoom"> & { id: string } | null>(null);
  const exit = React.useCallback(() => { setPair([]); setHand(false); }, []);
  const startHand = React.useCallback(() => setHand(true), []);

  useEffect(() => {
    if (comparing && pair.some(id => !selected.includes(id))) exit();
  }, [comparing, pair, selected, exit]);

  useEffect(() => {
    const win = host.current?.ownerDocument.defaultView;
    if (!win) return;
    const release = () => { setHand(false); setSpace(false); };
    const up = (e: KeyboardEvent) => { if (e.code === "Space") release(); };
    const down = (e: KeyboardEvent) => {
      if (e.isComposing || (e.target as Element)?.closest?.("input,textarea,select,[contenteditable]")) return;
      if (comparing) {
        if (e.key === "Escape") { exit(); e.preventDefault(); }
        if (e.key !== "Tab" && !e.metaKey && !e.ctrlKey) e.stopPropagation();
      } else if (e.code === "Space") setSpace(true);
      else if (e.key === "Escape") release();
    };
    win.addEventListener("keydown", down, true);
    win.addEventListener("keyup", up, true);
    win.addEventListener("blur", release);
    return () => {
      win.removeEventListener("keydown", down, true);
      win.removeEventListener("keyup", up, true);
      win.removeEventListener("blur", release);
    };
  }, [comparing, exit]);

  function copySelection() {
    const ids = new Set(selected);
    const items = describeSelection(snapshot.scene.elements.filter(el => !el.isDeleted && ids.has(el.id)));
    if (!items.length || items.length !== ids.size || items.length > 256) {
      onNotice?.("请重新选择 1 至 256 个画布对象");
      return;
    }
    onCopy(JSON.stringify({ project: snapshot.meta.name, reference: { projectId: snapshot.projectId, items } }));
  }

  function focus(id: string) {
    const api = apiRef.current;
    if (!api) return;
    if (saved.current?.id === id) {
      const { scrollX, scrollY, zoom } = saved.current;
      api.setViewport(null);
      api.updateScene({ appState: { scrollX, scrollY, zoom }, captureUpdate: CaptureUpdateAction.NEVER });
      saved.current = null;
    } else {
      const { scrollX, scrollY, zoom } = api.getAppState();
      saved.current = { id, scrollX, scrollY, zoom };
      const el = api.getSceneElements().find(el => el.id === id);
      if (el) api.setViewport({
        target: [el.x - 88, el.y - 88, el.x + el.width + 88, el.y + el.height + 88], fit: "contain", animation: { duration: 160 },
      });
    }
  }

  function titleDown(e: React.PointerEvent<HTMLDivElement>, id: string) {
    const api = apiRef.current;
    if (!api || e.button !== 0) return;
    e.preventDefault();
    const state = api.getAppState();
    const ids: Record<string, true> = e.shiftKey ? { ...state.selectedElementIds } : {};
    if (ids[id]) delete ids[id];
    else ids[id] = true;
    api.updateScene({ appState: { selectedElementIds: ids, selectedGroupIds: {} }, captureUpdate: CaptureUpdateAction.NEVER });
    const el = api.getSceneElements().find(el => el.id === id);
    if (!el || readOnly || el.locked || e.shiftKey) return;
    const node = e.currentTarget;
    const { x, y } = el;
    const startX = e.clientX, startY = e.clientY;
    let moved = false;
    const move = (event: PointerEvent) => {
      const dx = event.clientX - startX, dy = event.clientY - startY;
      if (!moved && Math.hypot(dx, dy) < 3) return;
      moved = true;
      node.style.translate = `${dx}px ${dy}px`;
      api.setElementRenderOverrides(new Map([[id, { offset: { x: dx / state.zoom.value, y: dy / state.zoom.value } }]]));
    };
    const finish = (event: PointerEvent) => {
      node.removeEventListener("pointermove", move);
      node.removeEventListener("pointerup", finish);
      node.removeEventListener("lostpointercapture", finish);
      if (!moved) return;
      node.style.removeProperty("translate");
      api.setElementRenderOverrides(null);
      if (event.type !== "pointerup") return;
      const all = api.getSceneElementsIncludingDeleted();
      const current = all.find(item => item.id === id);
      if (!current || current.isDeleted || current.locked || current.x !== x || current.y !== y) return;
      const nextX = x + (event.clientX - startX) / state.zoom.value;
      const nextY = y + (event.clientY - startY) / state.zoom.value;
      const frame = current.frameId && all.find(item => item.id === current.frameId && !item.isDeleted);
      const inside = frame && nextX < frame.x + frame.width && nextX + current.width > frame.x &&
        nextY < frame.y + frame.height && nextY + current.height > frame.y;
      api.updateScene({
        elements: all.map(item => item !== current ? item : {
          ...current, x: nextX, y: nextY, frameId: inside ? current.frameId : null,
          version: current.version + 1, versionNonce: Math.floor(Math.random() * 2_000_000_000), updated: Date.now(),
        }),
        captureUpdate: CaptureUpdateAction.IMMEDIATELY,
      });
      onEditEnd();
    };
    node.setPointerCapture(e.pointerId);
    node.addEventListener("pointermove", move);
    node.addEventListener("pointerup", finish);
    node.addEventListener("lostpointercapture", finish);
  }

  const names = pair.map(id => {
    const el = snapshot.scene.elements.find(el => el.id === id);
    return el && cardOf(el)?.title;
  });
  const id = selected[0];
  return {
    host, pair, comparing, space, exit, startHand,
    mode: React.useCallback((id: string) => pair.includes(id) ? compareWidth : widthsById[id] ?? "auto", [pair, compareWidth, widthsById]),
    hud: {
      onTitleDown: titleDown, onFocusHtml: focus, onCompare: setPair, onCopySelection: copySelection,
      viewportControl: widthPicker(widthsById[id] ?? "auto", width => setWidths(prev => ({ ...prev, [id]: width }))),
    },
    controls: comparing ? (
      <div className="html-compare-bar" role="toolbar" aria-label="并排看">
        <span>{names[0]}</span>
        {widthPicker(compareWidth, setCompareWidth)}
        <button type="button" onClick={exit}>退出并排看 (Esc)</button>
        <span>{names[1]}</span>
      </div>
    ) : hand ? (
      <div className="html-pan" onPointerDown={event => event.currentTarget.setPointerCapture(event.pointerId)}
        onPointerMove={event => {
          const api = apiRef.current;
          if (!api || !event.currentTarget.hasPointerCapture(event.pointerId)) return;
          const { scrollX, scrollY, zoom } = api.getAppState();
          api.updateScene({ appState: {
            scrollX: scrollX + event.movementX / zoom.value, scrollY: scrollY + event.movementY / zoom.value,
          }, captureUpdate: CaptureUpdateAction.NEVER });
        }} />
    ) : null,
  };
}
