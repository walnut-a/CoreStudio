import React, { useEffect, useLayoutEffect, useRef, useState } from "react";
import { CaptureUpdateAction } from "@excalidraw/excalidraw";
import type { AppState, ExcalidrawImperativeAPI, UIOptions } from "@excalidraw/excalidraw/types";
import { cardOf } from "../../kernel/cards";
import { describeSelection } from "../../artifactReference";
import type { KernelHttpClient } from "../client/kernelClient";
import type { ProjectSnapshotPayload } from "../client/types";
import { PresentationFrame } from "../workspace/PresentationFrame";
import { closeIcon, fitImageIcon, LineIcon } from "../ui/CoreStudioIcons";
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

const widthIcons = {
  auto: fitImageIcon,
  desktop: <LineIcon><rect x="3" y="4" width="18" height="13" rx="2" /><path d="M12 17v3M8 20h8" /></LineIcon>,
  slides: <LineIcon><path d="M3 4h18M5 4v11h14V4M12 15v3m-4 3 4-3 4 3" /></LineIcon>,
  phone: <LineIcon><rect x="6.5" y="2.5" width="11" height="19" rx="2" /><path d="M11 18.5h2" /></LineIcon>,
};

function widthLabel(key: Width) {
  return copy.htmlPresentation.viewports[key] + (widths[key] ? " " + widths[key] : "");
}

function WidthPicker({ value, change, onDismiss }: {
  value: Width;
  change: (width: Width) => void;
  onDismiss?: () => void;
}) {
  const menuId = React.useId();
  const trigger = useRef<HTMLButtonElement>(null);
  return <>
    <button ref={trigger} type="button" className="html-width" popoverTarget={menuId}
      aria-label="网页宽度" title={`网页宽度 · ${widthLabel(value)}`}>
      {widthIcons[value]}
    </button>
    <div id={menuId} popover="auto" className="html-width-menu" role="group" aria-label="网页宽度"
      onToggle={event => {
        // Light dismissal can focus a new input. Only reclaim focus returned to the trigger.
        if (event.newState === "closed" && event.currentTarget.ownerDocument.activeElement === trigger.current) {
          onDismiss?.();
        }
      }}>
      {(Object.keys(widths) as Width[]).map(key =>
        <button key={key} type="button" title={widthLabel(key)} aria-label={widthLabel(key)}
          aria-pressed={key === value} popoverTarget={menuId} popoverTargetAction="hide"
          onClick={() => change(key)}>{widthIcons[key]}</button>)}
    </div>
  </>;
}

export function useHtmlWorkspace(
  apiRef: React.RefObject<ExcalidrawImperativeAPI | null>,
  snapshot: ProjectSnapshotPayload, selected: readonly string[],
  onCopy: (text: string) => void, onNotice?: (message: string) => void,
) {
  const host = useRef<HTMLDivElement>(null);
  // Toolbar buttons live outside the editor and return focus after use.
  const focusCanvas = React.useCallback(() => {
    host.current?.querySelector<HTMLElement>(".excalidraw")?.focus({ preventScroll: true });
  }, []);
  const [widthsById, setWidths] = useState<Record<string, Width>>({});
  const [pair, setPair] = useState<string[]>([]);
  const [compareWidth, setCompareWidth] = useState<Width>("auto");
  const comparing = pair.length === 2;
  const [hand, setHand] = useState(false);
  const [space, setSpace] = useState(false);
  const saved = useRef<Pick<AppState, "scrollX" | "scrollY" | "zoom"> & { id: string } | null>(null);
  const exit = React.useCallback(() => {
    if (host.current?.querySelector(".html-compare-bar:focus-within")) focusCanvas();
    setPair([]);
    setHand(false);
  }, [focusCanvas]);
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
      if (e.key === "Escape" && host.current?.querySelector(".html-width-menu:popover-open")) {
        e.stopPropagation();
        return;
      }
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
    focusCanvas();
    const ids = new Set(selected);
    const items = describeSelection(snapshot.scene.elements.filter(el => !el.isDeleted && ids.has(el.id)));
    if (!items.length || items.length !== ids.size || items.length > 256) {
      onNotice?.("请重新选择 1 至 256 个画布对象");
      return;
    }
    onCopy(JSON.stringify({ project: snapshot.meta.name, reference: { projectId: snapshot.projectId, items } }));
  }

  const focus = React.useCallback((id: string) => {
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
  }, [apiRef]);

  const getEmbeddableInteraction = React.useCallback<NonNullable<UIOptions["getEmbeddableInteraction"]>>(
    (element) => {
      const card = cardOf(element);
      if (card?.kind !== "html") return undefined;
      return {
        controls: "layout",
        link: false,
        renderLabel(position) {
          const left = Math.max(8, Math.min(position.viewportWidth - 140, position.left));
          const top = Math.max(6, position.top - 24);
          return (
            <div
              className="canvas-file-hud__label"
              data-kind="html"
              data-selected={position.selected}
              title="拖动移动，Shift 多选，双击聚焦或返回"
              onDoubleClick={() => focus(element.id)}
              style={{
                transform: `translate(${left}px, ${top}px)`,
                maxWidth: Math.max(110, Math.min(280, position.width + 80)),
              }}
            >
              <span className="canvas-file-hud__kind">HTML</span>
              <span className="canvas-file-hud__name" title={card.title}>{card.title}</span>
            </div>
          );
        },
      };
    },
    [focus],
  );

  const names = pair.map(id => {
    const el = snapshot.scene.elements.find(el => el.id === id);
    return el && cardOf(el)?.title;
  });
  const id = selected[0];
  return {
    host, pair, comparing, space, exit, startHand, getEmbeddableInteraction,
    mode: React.useCallback((id: string) => pair.includes(id) ? compareWidth : widthsById[id] ?? "auto", [pair, compareWidth, widthsById]),
    hud: {
      onCopySelection: copySelection, onFocusCanvas: focusCanvas,
      onCompare: (ids: string[]) => { focusCanvas(); setPair(ids); },
      viewportControl: <WidthPicker key={id} value={widthsById[id] ?? "auto"} onDismiss={focusCanvas} change={width => {
        focusCanvas();
        setWidths(prev => ({ ...prev, [id]: width }));
      }} />,
    },
    controls: comparing ? (
      <div className="html-compare-bar" role="toolbar" aria-label="并排看">
        <span>{names[0]}</span>
        <WidthPicker value={compareWidth} change={setCompareWidth} />
        <button type="button" title="退出并排看 (Esc)" aria-label="退出并排看" onClick={exit}>{closeIcon}</button>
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
