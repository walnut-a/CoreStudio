import React, {
  memo,
  useCallback,
  useEffect,
  useLayoutEffect,
  useImperativeHandle,
  useMemo,
  useRef,
  useState,
} from "react";
import { Excalidraw, CaptureUpdateAction } from "@excalidraw/excalidraw";
import type {
  ExcalidrawImperativeAPI,
  NormalizedZoomValue,
  ExcalidrawProps,
} from "@excalidraw/excalidraw/types";
import type { ExcalidrawElement } from "@excalidraw/element/types";
import { htmlCard } from "../../kernel/cards";
import { ArtifactViewer } from "@corestudio/artifact-engine/react";
import type { Options } from "@corestudio/artifact-engine";
import { canRelease, fit, layout, tour, zoomAt, type Camera } from "./model";
import { createPlan, type Scheduler } from "./scheduler";
import {
  chooseReleases,
  type Pressure,
  type WaitingPages,
  type Policy,
} from "./residency";
import { createMotion, titleScale, labelCutoff, gridTransform } from "./motion";
import { createVisibility, relativeCamera } from "./world";
import { LabClient, type Page } from "./pages";

export type StageApi = {
  reset: () => void;
  fit: () => void;
  zoom: (factor: number) => void;
  compare: () => void;
  tour: (t: number) => void;
  stats: () => { visible: number; mounted: number; ready: number };
};
type Props = {
  ref: React.Ref<StageApi>;
  pages: Page[];
  port?: number;
  scheduler?: Scheduler;
  grouped: boolean;
  smooth: boolean;
  count: number;
  width: number;
  policy: Policy;
  pressure: Pressure;
  hand: boolean;
  testing: boolean;
  picks: number[];
  pick: (i: number) => void;
  setZoom: (z: number) => void;
};
type Drag = { id?: string; x: number; y: number; view: Camera };
type Wheel = { x: number; y: number; dx: number; dy: number; pinch: boolean };

const skipSubscription = () => () => {};
const alwaysVisible = () => true;
function Surface({
  client,
  index,
  title,
  asset,
  visible: sceneVisible,
  visibility,
  motion,
  waiting,
  auto,
  selected,
  pick,
  move,
  focus,
  onInput,
}: {
  onInput: Options["onEvent"];
  client: LabClient;
  index: number;
  title: string;
  asset: string;
  visible: boolean;
  waiting?: WaitingPages;
  motion?: React.RefObject<ReturnType<typeof createMotion> | null>;
  visibility?: ReturnType<typeof createVisibility>["pages"][number];
  auto: boolean;
  selected: boolean;
  pick: () => void;
  move: React.PointerEventHandler;
  focus: () => void;
}) {
  const inView = React.useSyncExternalStore(
    visibility?.subscribe ?? skipSubscription,
    visibility?.read ?? alwaysVisible,
  );
  const visible = visibility ? inView : sceneVisible;
  const node = useRef<HTMLDivElement>(null);
  const [released, setReleased] = useState(false);
  useEffect(() => {
    const el = node.current!;
    if (visible || !auto) {
      setReleased(false);
      return;
    }
    if (released) return;
    let cancel: (() => void) | undefined;
    const release = () => {
      if (
        canRelease(visible, !!el.dataset.touched, auto) &&
        (!motion || el.hidden)
      ) {
        delete el.dataset.ready;
        setReleased(true);
      }
    };
    const win = el.ownerDocument.defaultView!;
    if (waiting) {
      waiting.set(index, {
        since: win.performance.now(),
        release,
        eligible: () =>
          el.isConnected &&
          el.dataset.visible === "false" &&
          !el.dataset.touched &&
          !el.classList.contains("picked") &&
          !el.contains(el.ownerDocument.activeElement),
      });
      return () => {
        waiting.delete(index);
      };
    }
    const id = win.setTimeout(() => {
      if (motion?.current) cancel = motion.current.enqueue(release);
      else release();
    }, 2200);
    return () => {
      win.clearTimeout(id);
      cancel?.();
    };
  }, [visible, auto, motion, waiting, index, released]);
  return (
    <div
      ref={node}
      data-page={index}
      data-visible={visible}
      hidden={!!visibility && !visible}
      className={"lab-surface" + (selected ? " picked" : "")}
    >
      <div className="lab-caption" onPointerDown={move} onDoubleClick={focus}>
        <button
          title={selected ? "取消对比" : "加入对比"}
          aria-label={title + " 加入对比"}
          aria-pressed={selected}
          onPointerDown={(e) => e.stopPropagation()}
          onClick={pick}
        >
          {selected ? "✓" : String(index + 1).padStart(2, "0")}
        </button>
        <span>{title}</span>
        <button
          title="聚焦此页"
          aria-label={title + " 聚焦"}
          onPointerDown={(e) => e.stopPropagation()}
          onClick={focus}
        >
          ⤢
        </button>
      </div>
      {!released && (
        <ArtifactViewer
          host={client}
          source={{ id: asset, format: "html", title: title + " " + (index + 1) }}
          placement={String(index)}
          viewport={{ mode: "auto" }}
          input="embedded"
          className="lab-web"
          onEvent={onInput}
        />
      )}
    </div>
  );
}

function updateCamera(board: ExcalidrawImperativeAPI, { x, y, z }: Camera) {
  board.updateScene({
    appState: {
      scrollX: x / z,
      scrollY: y / z,
      zoom: { value: z as NormalizedZoomValue },
    },
    captureUpdate: CaptureUpdateAction.NEVER,
  });
}

export const Stage = memo(function Stage({
  ref,
  pages,
  port,
  scheduler,
  grouped,
  smooth,
  count,
  width,
  policy,
  pressure,
  hand,
  testing,
  picks,
  pick,
  setZoom,
}: Props) {
  const root = useRef<HTMLDivElement>(null);
  const api = useRef<ExcalidrawImperativeAPI | null>(null);
  const pool = useMemo<WaitingPages>(() => new Map(), []);
  const waiting = policy === "adaptive" ? pool : undefined;
  const lastMove = useRef(-Infinity);
  const camera = useRef<Camera>({ x: 0, y: 0, z: 1 });
  useEffect(() => {
    if (!waiting) return;
    const el = root.current!,
      win = el.ownerDocument.defaultView!;
    const id = win.setInterval(() => {
      if (!waiting.size || !api.current) return;
      const now = win.performance.now();
      if (pressure !== "critical" && now - lastMove.current < 160) return;
      const boxes = api.current.getSceneElements(),
        { x, y, z } = camera.current;
      const cx = (el.clientWidth / 2 - x) / z,
        cy = (el.clientHeight / 2 - y) / z;
      const candidates = [];
      for (const [index, item] of waiting) {
        const box = boxes[index];
        if (!box || !item.eligible()) continue;
        candidates.push({
          id: index,
          since: item.since,
          distance: Math.hypot(
            box.x + box.width / 2 - cx,
            box.y + box.height / 2 - cy,
          ),
        });
      }
      for (const index of chooseReleases(
        candidates,
        pressure,
        now,
        lastMove.current,
      )) {
        const item = waiting.get(index);
        if (item?.eligible()) {
          waiting.delete(index);
          item.release();
        }
      }
    }, 100);
    return () => win.clearInterval(id);
  }, [waiting, pressure]);
  const height = Math.round((width * 740) / 1200);
  const grid = useMemo(
    () => layout(count, width, height),
    [count, width, height],
  );
  const plan = useMemo(
    () =>
      scheduler
        ? createPlan(scheduler, api.current?.getSceneElements() ?? grid)
        : null,
    [scheduler, grid],
  );
  const world = useRef<HTMLDivElement>(null);
  const dots = useRef<HTMLDivElement>(null);
  const titleZoom = useRef(0);
  const motion = useRef<ReturnType<typeof createMotion> | null>(null);
  useLayoutEffect(() => {
    if (!smooth) return;
    motion.current = createMotion(root.current!.ownerDocument.defaultView!);
    return () => {
      motion.current?.dispose();
      motion.current = null;
    };
  }, [smooth]);
  const base = useRef<Camera | null>(null);
  const visibility = useMemo(() => createVisibility(count), [count]);
  const mode = useRef({ grouped, plan });
  const [client, setClient] = useState<LabClient>();
  useLayoutEffect(() => {
    const next = new LabClient(pages, count, port);
    setClient(next);
    return () => next.dispose();
  }, [pages, count, port]);
  const initialData = useMemo(
    () => ({
      elements: grid.map((b, i) => ({
        ...htmlCard({
          name: pages[i % pages.length].name,
          assetRef: i + ".html",
          size: 0,
          sha256: "lab",
        }),
        ...b,
        id: "lab-" + i,
        strokeWidth: 0,
        locked: true,
      })) as unknown as ExcalidrawElement[],
      appState: { viewBackgroundColor: "transparent" },
      scrollToContent: false,
    }),
    [grid, pages],
  );

  const apply = useCallback(
    (view: Camera) => {
      if (!api.current || !root.current) return;
      lastMove.current =
        root.current.ownerDocument.defaultView!.performance.now();
      camera.current = view;
      const { x, y, z } = view;
      const el = root.current;
      const style = el.style;
      if (mode.current.grouped) {
        const boxes = api.current.getSceneElements();
        const w = el.clientWidth,
          h = el.clientHeight;
        const refresh = !base.current;
        const scene = (base.current ??= fit(
          boxes.length ? [...boxes] : grid,
          w,
          h,
        ));
        const delta = relativeCamera(scene, view);
        world.current!.style.transform = `translate(${delta.x}px,${delta.y}px) scale(${delta.z})`;
        visibility.update(boxes, view, w, h, mode.current.plan);
        if (refresh) updateCamera(api.current, scene);
      } else {
        world.current!.style.transform = "";
        updateCamera(api.current, view);
      }
      const writeTitle = (zoom: number) => {
        titleZoom.current = zoom;
        style.setProperty("--inverse", String(Math.min(9, 1 / zoom)));
        style.setProperty("--label", zoom < labelCutoff ? "none" : "flex");
      };
      if (motion.current) {
        const next = titleScale(titleZoom.current, z);
        if (next !== titleZoom.current) writeTitle(next);
        motion.current.move(() => {
          if (titleZoom.current !== z) writeTitle(z);
        });
        const tile = gridTransform(view);
        const layer = dots.current!.style;
        layer.backgroundSize = tile.pitch + "px " + tile.pitch + "px";
        layer.transform = `translate(${tile.x}px,${tile.y}px) scale(${tile.scale})`;
      } else {
        writeTitle(z);
        const step = 32 * z * 2 ** Math.floor(Math.log2(30 / (32 * z)));
        style.backgroundSize = step + "px " + step + "px";
        style.backgroundPosition = x + "px " + y + "px";
      }
      setZoom(Math.round(z * 1000) / 10);
    },
    [setZoom, grid, visibility],
  );
  useLayoutEffect(() => {
    mode.current = { grouped, plan };
    base.current = null;
    if (api.current) apply(camera.current);
  }, [grouped, plan, apply, smooth]);

  const overview = useCallback(
    (boxes = api.current?.getSceneElements()) => {
      const el = root.current!;
      return fit(
        [...(boxes?.length ? boxes : grid)],
        el.clientWidth,
        el.clientHeight,
      );
    },
    [grid],
  );
  const focus = useCallback(
    (i: number) => {
      const page = api.current?.getSceneElements()[i];
      if (!page) return;
      const view = overview([page]);
      apply(
        Math.abs(camera.current.z - view.z) < 0.001 &&
          Math.abs(camera.current.x - view.x) < 1 &&
          Math.abs(camera.current.y - view.y) < 1
          ? overview()
          : view,
      );
    },
    [apply, overview],
  );

  // Keep the original scene IDs so comparing, moving and fitting never reload
  // a live page. Other frames stay in the scene, outside the comparison area.
  const arrange = useCallback(
    (ids?: number[]) => {
      const board = api.current;
      if (!board) return;
      const order = ids ?? grid.map((_, i) => i);
      const positions = ids ? layout(ids.length, width, height) : grid;
      const elements = board.getSceneElements();
      const bottom = Math.max(
        0,
        ...elements
          .filter((_, i) => !order.includes(i))
          .map((b) => b.y + b.height),
      );
      const next = elements.map((el, i) => {
        const j = order.indexOf(i);
        if (j < 0) return el;
        const box = positions[j];
        return {
          ...el,
          ...box,
          y: box.y + (ids ? bottom + width : 0),
          version: el.version + 1,
          versionNonce: Math.floor(Math.random() * 2 ** 30),
        };
      });
      base.current = null;
      plan?.replace(next);
      board.updateScene({
        elements: next,
        captureUpdate: CaptureUpdateAction.NEVER,
      });
      apply(overview(order.map((i) => next[i])));
    },
    [grid, width, height, overview, apply, plan],
  );

  useImperativeHandle(
    ref,
    () => ({
      fit: () => apply(overview()),
      reset: () => arrange(),
      compare: () => {
        if (picks.length === 2) arrange(picks);
      },
      zoom: (factor) => {
        const el = root.current!,
          v = camera.current;
        apply(
          zoomAt(
            v,
            factor ? v.z * factor : 1,
            el.clientWidth / 2,
            el.clientHeight / 2,
          ),
        );
      },
      tour: (t) => {
        const el = root.current!;
        apply(tour(overview(), t, el.clientWidth, el.clientHeight));
      },
      stats: () => {
        const el = root.current!,
          v = camera.current;
        const w = el.clientWidth,
          h = el.clientHeight;
        const visible =
          api.current
            ?.getSceneElements()
            .filter(
              (b) =>
                b.x * v.z + v.x < w &&
                b.y * v.z + v.y < h &&
                (b.x + b.width) * v.z + v.x > 0 &&
                (b.y + b.height) * v.z + v.y > 0,
            ).length ?? 0;
        return {
          visible,
          mounted: el.querySelectorAll(".lab-web").length,
          ready: el.querySelectorAll("[data-ready]").length,
        };
      },
    }),
    [apply, overview, arrange, picks],
  );

  const drag = useRef<Drag | null>(null);
  const [space, setSpace] = useState(false);
  const begin = useCallback(
    (e: React.PointerEvent, id?: string) => {
      if (testing || e.button > 1) return;
      e.preventDefault();
      e.stopPropagation();
      const el = root.current!;
      el.focus({ preventScroll: true });
      el.setAttribute("data-dragging", "");
      // Capture on the title itself so the browser still dispatches dblclick there.
      (id ? e.currentTarget : el).setPointerCapture(e.pointerId);
      const item = api.current?.getSceneElements().find((b) => b.id === id);
      drag.current = {
        id,
        x: e.clientX - (item?.x ?? 0) * camera.current.z,
        y: e.clientY - (item?.y ?? 0) * camera.current.z,
        view: camera.current,
      };
    },
    [testing],
  );
  const endDrag = useCallback(() => {
    drag.current = null;
    root.current?.removeAttribute("data-dragging");
  }, []);
  const move = (e: React.PointerEvent) => {
    const d = drag.current;
    if (!d) return;
    const x = e.clientX - d.x,
      y = e.clientY - d.y;
    if (!d.id) {
      apply({ ...d.view, x: d.view.x + x, y: d.view.y + y });
      return;
    }
    const board = api.current!;
    const target = board.getSceneElements().find((el) => el.id === d.id);
    if (target) {
      const position = { x: x / d.view.z, y: y / d.view.z };
      if (plan)
        plan.replace(
          board
            .getSceneElements()
            .map((b) => (b === target ? { ...b, ...position } : b)),
        );
      board.mutateElement(target, position);
      if (grouped) {
        base.current = null;
        apply(camera.current);
      }
    }
  };

  useEffect(() => {
    const el = root.current!;
    const resize = new ResizeObserver(() => {
      base.current = null;
      apply(overview());
    });
    resize.observe(el);
    return () => resize.disconnect();
  }, [apply, overview]);
  useEffect(() => {
    const el = root.current!,
      win = el.ownerDocument.defaultView!;
    function wheel({ x, y, dx, dy, pinch }: Wheel) {
      if (testing || drag.current || ![x, y, dx, dy].every(Number.isFinite))
        return;
      const v = camera.current;
      if (pinch) apply(zoomAt(v, v.z * Math.exp(-dy * 0.012), x, y));
      else apply({ ...v, x: v.x - dx, y: v.y - dy });
    }
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      e.stopPropagation();
      const r = el.getBoundingClientRect();
      wheel({
        x: e.clientX - r.left,
        y: e.clientY - r.top,
        dx: e.deltaX,
        dy: e.deltaY,
        pinch: e.metaKey || e.ctrlKey,
      });
    };
    const message = (e: MessageEvent) => {
      if (e.data?.lab !== 1) return;
      const frame = Array.from(
        el.querySelectorAll<HTMLIFrameElement>(".lab-web"),
      ).find((f) => f.contentWindow === e.source);
      const surface = frame?.closest<HTMLElement>("[data-page]");
      if (!frame || !surface) return;
      const index = Number(surface.dataset.page);
      if (e.origin !== (client?.origins[index] ?? "null")) return;
      const data = e.data;
      if (data.type === "shell") {
        client?.send(frame, index);
        return;
      }
      if (data.type === "ready") surface.dataset.ready = "1";
      if (data.type === "touch") surface.dataset.touched = "1";
    };
    const down = (e: KeyboardEvent) => {
      if (
        e.target instanceof HTMLInputElement ||
        e.target instanceof HTMLSelectElement ||
        e.target instanceof HTMLButtonElement
      )
        return;
      if (e.code === "Space") {
        e.preventDefault();
        setSpace(true);
      }
      if (e.key === "Escape") {
        setSpace(false);
        el.focus();
      }
      if (!testing && e.key === "1" && !e.metaKey && !e.ctrlKey)
        apply(overview());
    };
    const up = (e: KeyboardEvent) => {
      if (e.code === "Space") setSpace(false);
    };
    const blur = () => {
      setSpace(false);
      endDrag();
    };
    el.addEventListener("wheel", onWheel, { passive: false, capture: true });
    win.addEventListener("message", message);
    win.addEventListener("keydown", down, true);
    win.addEventListener("keyup", up, true);
    win.addEventListener("blur", blur);
    return () => {
      el.removeEventListener("wheel", onWheel, true);
      win.removeEventListener("message", message);
      win.removeEventListener("keydown", down, true);
      win.removeEventListener("keyup", up, true);
      win.removeEventListener("blur", blur);
    };
  }, [apply, overview, testing, endDrag, client]);

  const onInput = useCallback<Options["onEvent"]>((event, frame) => {
    const el = root.current;
    if (!el || !frame) return;
    if (event.kind === "escape" || event.kind === "panStart") {
      el.focus({ preventScroll: true });
      setSpace(event.kind === "panStart");
    } else if (event.kind === "wheel") {
      const rect = frame.getBoundingClientRect();
      frame.dispatchEvent(new frame.ownerDocument.defaultView!.WheelEvent("wheel", {
        bubbles: true, cancelable: true, ctrlKey: event.zoom,
        clientX: rect.left + event.x * rect.width, clientY: rect.top + event.y * rect.height,
        deltaX: event.dx, deltaY: event.dy,
      }));
    }
  }, []);
  const render = useCallback<NonNullable<ExcalidrawProps["renderEmbeddable"]>>(
    (el, state) => {
      const index = Number(el.id.slice(4)),
        asset = index % pages.length;
      let visible: boolean;
      if (grouped) visible = true;
      else if (plan) visible = plan.visible(index, state);
      else {
        const x = (el.x + state.scrollX) * state.zoom.value,
          y = (el.y + state.scrollY) * state.zoom.value;
        visible =
          x < state.width &&
          y < state.height &&
          x + el.width * state.zoom.value > 0 &&
          y + el.height * state.zoom.value > 0;
      }
      return client ? (
        <Surface
          title={pages[asset].name}
          index={index}
          client={client}
          onInput={onInput}
          asset={String(asset)}
          visible={visible}
          visibility={grouped ? visibility.pages[index] : undefined}
          motion={smooth ? motion : undefined}
          auto={policy !== "all"}
          waiting={waiting}
          selected={picks.includes(index)}
          pick={() => pick(index)}
          focus={() => focus(index)}
          move={(e) => begin(e, el.id)}
        />
      ) : (
        <div />
      );
    },
    [
      pages,
      onInput,
      client,
      policy,
      waiting,
      picks,
      pick,
      focus,
      begin,
      plan,
      grouped,
      visibility,
      smooth,
    ],
  );
  const ready = useCallback(
    (board: ExcalidrawImperativeAPI | null) => {
      api.current = board;
      if (board)
        root.current?.ownerDocument.defaultView?.requestAnimationFrame(() =>
          apply(overview()),
        );
    },
    [apply, overview],
  );
  return (
    <div
      ref={root}
      className={"lab-stage" + (hand || space || testing ? " hand" : "")}
      tabIndex={-1}
      onPointerDownCapture={(e) => {
        if (!(e.target as Element).closest(".lab-caption") || space || hand)
          begin(e);
      }}
      onPointerMove={move}
      onLostPointerCapture={endDrag}
      onPointerCancel={endDrag}
      onPointerUp={endDrag}
    >
      <div className="lab-dots" ref={dots} aria-hidden="true" />
      <div className="lab-world" ref={world}>
        <Excalidraw
          viewModeEnabled
          renderScrollbars={false}
          langCode="zh-CN"
          initialData={initialData}
          onExcalidrawAPI={ready}
          renderEmbeddable={render}
          validateEmbeddable={true}
        />
      </div>
    </div>
  );
});
