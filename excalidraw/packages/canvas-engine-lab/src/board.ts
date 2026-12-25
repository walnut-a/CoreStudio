import {
  fit,
  layout,
  tour,
  type Camera,
} from "../../../apps/image-board-desktop/src/html-lab/model";
import {
  gridTransform,
  labelCutoff,
  titleScale,
} from "../../../apps/image-board-desktop/src/html-lab/motion";
import type { Page } from "../../../apps/image-board-desktop/src/html-lab/pages";
import type { ViewerEvent } from "@corestudio/artifact-engine";
import { Scene } from "./scene";
import { surfaces } from "./surfaces";

export function board(
  stage: HTMLElement,
  pages: Page[],
  count: number,
  width: number,
  port: number,
  notify: (message: string) => void
) {
  const doc = stage.ownerDocument,
    win = doc.defaultView!;
  const world = stage.querySelector<HTMLElement>("#world")!;
  world.classList.toggle("dense", count >= 30);
  const grid = stage.querySelector<HTMLElement>("#grid")!;
  const marquee = stage.querySelector<HTMLElement>("#marquee")!;
  const button = (id: string) => doc.querySelector<HTMLButtonElement>("#" + id)!;
  const scene = new Scene(count, width);
  const events = new AbortController();
  const { signal } = events;
  const view = surfaces(world, pages, scene.boxes, port, fromPage);
  let w = stage.clientWidth,
    h = stage.clientHeight;
  let selected: number[] = [],
    layer = 0,
    hand = false,
    space = false,
    testing = false;
  let focus: { i: number; before: Camera } | undefined;
  let labelZoom = 0,
    settle = 0;
  let drag:
    | { id: number; update: (x: number, y: number) => void; cancel: () => void }
    | undefined;
  function place(ids?: number[]) {
    const put = (i: number) => {
      const b = scene.boxes[i];
      view.cards[i].el.style.transform = "translate(" + b.x + "px," + b.y + "px)";
    };
    if (ids) ids.forEach(put);
    else view.cards.forEach((_, i) => put(i));
  }
  function labels(z: number) {
    labelZoom = z;
    world.style.setProperty("--inv", String(Math.min(9, 1 / z)));
    world.style.setProperty("--labels", z < labelCutoff ? "none" : "flex");
  }
  function paint() {
    const { x, y, z } = scene.camera;
    world.style.transform = "translate(" + x + "px," + y + "px) scale(" + z + ")";
    // Keep browsing contexts alive, but skip painting offscreen surfaces.
    for (const [i, b] of scene.boxes.entries()) {
      const hidden =
        b.x * z + x >= w ||
        b.y * z + y >= h ||
        (b.x + b.width) * z + x <= 0 ||
        (b.y + b.height) * z + y <= 0;
      const el = view.cards[i].el;
      if (el.hidden !== hidden) el.hidden = hidden;
    }
    const tile = gridTransform(scene.camera);
    grid.style.backgroundSize = tile.pitch + "px " + tile.pitch + "px";
    grid.style.transform =
      "translate(" + tile.x + "px," + tile.y + "px) scale(" + tile.scale + ")";
    if (titleScale(labelZoom, z) !== labelZoom) labels(z);
    win.clearTimeout(settle);
    if (labelZoom !== z) settle = win.setTimeout(() => labels(z), 150);
    const scale = button("scale"),
      value = Math.round(z * 1000) / 10 + "%";
    if (scale.textContent !== value) scale.textContent = value;
  }
  function select(ids: number[]) {
    selected = ids;
    view.cards.forEach(({ el, label }, i) => {
      const active = selected.includes(i);
      el.classList.toggle("selected", active);
      label.setAttribute("aria-pressed", String(active));
    });
    button("compare").setAttribute("aria-pressed", String(scene.comparing));
    button("compare").querySelector("span")!.textContent = scene.comparing
      ? "返回画布"
      : selected.length
      ? "并排对比 · " + selected.length
      : "并排对比";
  }
  function tool() {
    stage.classList.toggle("hand", hand || space);
    button("hand").setAttribute("aria-pressed", String(hand || space));
    button("pointer").setAttribute("aria-pressed", String(!hand && !space));
  }
  function overview() {
    scene.restore();
    focus = undefined;
    place();
    select([]);
    scene.fit(w, h);
    paint();
  }
  function reset() {
    scene.restore();
    scene.boxes = layout(count, width, scene.boxes[0].height);
    hand = space = false;
    tool();
    overview();
  }
  function compare() {
    focus = undefined;
    if (scene.comparing) scene.restore();
    else if (selected.length === 2) scene.compare(selected, w, h);
    else return notify("按住 Shift 选择两个标题，或从空白处框选两页");
    place();
    select(selected);
    paint();
  }
  function focusPage(i: number) {
    if (focus?.i === i) {
      scene.camera = focus.before;
      focus = undefined;
    } else {
      focus = { i, before: focus?.before ?? scene.camera };
      scene.camera = fit([scene.boxes[i]], w, h);
    }
    select([i]);
    paint();
  }
  function navigate(x: number, y: number, dx: number, dy: number, zoom: boolean) {
    if (drag || testing) return;
    if (zoom) scene.zoom(Math.exp(-dy * 0.012), x, y);
    else {
      const v = scene.camera;
      scene.camera = { ...v, x: v.x - dx, y: v.y - dy };
    }
    paint();
  }
  function fromPage(event: ViewerEvent, i: number, frame?: HTMLIFrameElement) {
    if (event.kind === "error") return notify("第 " + (i + 1) + " 页加载失败");
    if (testing) return;
    if (event.kind === "wheel" && frame) {
      const v = scene.camera,
        b = scene.boxes[i];
      navigate(
        v.x + (b.x + event.x * b.width) * v.z,
        v.y + (b.y + event.y * b.height) * v.z,
        event.dx,
        event.dy,
        event.zoom
      );
    }
    if (event.kind === "escape" || event.kind === "panStart") {
      stage.focus({ preventScroll: true });
      space = event.kind === "panStart";
      tool();
    }
  }
  stage.addEventListener(
    "wheel",
    (e) => {
      e.preventDefault();
      const r = stage.getBoundingClientRect();
      const unit = e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? h : 1;
      navigate(
        e.clientX - r.left,
        e.clientY - r.top,
        e.deltaX * unit,
        e.deltaY * unit,
        e.ctrlKey || e.metaKey
      );
    },
    { passive: false, signal }
  );
  const titleIndex = (el: EventTarget | null) => {
    const card = (el as HTMLElement)?.closest?.(".caption")?.closest<HTMLElement>("article");
    return card ? Number(card.dataset.page) : -1;
  };
  stage.addEventListener(
    "dblclick",
    (e) => {
      const i = titleIndex(e.target);
      if (!testing && !hand && !space && i >= 0) focusPage(i);
    },
    { signal }
  );
  stage.addEventListener(
    "pointerdown",
    (e) => {
      if (drag || testing || e.button > 1 || !e.isPrimary) return;
      const id = e.pointerId;
      const original = scene.camera;
      const initial = selected;
      const i = titleIndex(e.target);
      const x = e.clientX,
        y = e.clientY;
      const r = stage.getBoundingClientRect();
      const extend = e.shiftKey || e.metaKey || e.ctrlKey;
      stage.focus({ preventScroll: true });
      const capture = e.target as HTMLElement;
      capture.setPointerCapture(id);
      if (hand || space || e.button === 1) {
        stage.classList.add("dragging");
        drag = {
          id,
          update: (a, b) => {
            scene.camera = { ...original, x: original.x + a - x, y: original.y + b - y };
            paint();
          },
          cancel: () => {
            scene.camera = original;
            paint();
          },
        };
      } else if (i >= 0) {
        if (extend && initial.includes(i)) {
          select(initial.filter((n) => n !== i));
          return;
        }
        const ids = initial.includes(i) ? initial : extend ? [...initial, i] : [i];
        select(ids);
        for (const n of ids) view.cards[n].el.style.zIndex = String(++layer);
        stage.classList.add("holding");
        const move = scene.mover(ids);
        drag = {
          id,
          update: (a, b) => {
            if (Math.hypot(a - x, b - y) < 2 && !stage.classList.contains("dragging")) return;
            stage.classList.add("dragging");
            move(a - x, b - y);
            place(ids);
          },
          cancel: () => {
            move(0, 0);
            place(ids);
            select(initial);
          },
        };
      } else {
        stage.classList.add("selecting");
        const origin = scene.point(x - r.left, y - r.top);
        if (!extend) select([]);
        drag = {
          id,
          update: (a, b) => {
            if (a === x && b === y && marquee.hidden) return;
            marquee.hidden = false;
            Object.assign(marquee.style, {
              left: Math.min(x, a) - r.left + "px",
              top: Math.min(y, b) - r.top + "px",
              width: Math.abs(a - x) + "px",
              height: Math.abs(b - y) + "px",
            });
            const ids = scene.hits(origin, scene.point(a - r.left, b - r.top));
            select(extend ? [...new Set([...initial, ...ids])] : ids);
          },
          cancel: () => select(initial),
        };
      }
    },
    { signal }
  );
  stage.addEventListener(
    "pointermove",
    (e) => {
      if (e.pointerId === drag?.id) drag.update(e.clientX, e.clientY);
    },
    { signal }
  );
  function end(cancel: boolean) {
    if (cancel) drag?.cancel();
    drag = undefined;
    stage.classList.remove("dragging", "selecting", "holding");
    marquee.hidden = true;
    paint();
  }
  stage.addEventListener(
    "pointerup",
    (e) => {
      if (drag?.id !== e.pointerId) return;
      drag.update(e.clientX, e.clientY);
      end(false);
    },
    { signal }
  );
  stage.addEventListener(
    "lostpointercapture",
    (e) => {
      if (e.pointerId === drag?.id) end(true);
    },
    { signal }
  );
  const release = () => {
    space = false;
    tool();
    end(true);
  };
  win.addEventListener("blur", release, { signal });
  win.addEventListener(
    "keyup",
    (e) => {
      if (e.code === "Space") {
        space = false;
        tool();
      }
    },
    { signal }
  );
  win.addEventListener(
    "keydown",
    (e) => {
      if (testing || e.isComposing || e.altKey || e.metaKey || e.ctrlKey || e.repeat) return;
      if (e.key === "Escape") {
        if (drag) end(true);
        else if (focus) focusPage(focus.i);
        else if (scene.comparing) compare();
        else select([]);
        space = hand = false;
        tool();
        return;
      }
      if (drag || (e.target as HTMLElement)?.closest?.("input,button,select")) return;
      const i = titleIndex(e.target);
      if (e.key === "Enter" && i >= 0) focusPage(i);
      if (e.code === "Space") {
        e.preventDefault();
        space = true;
        tool();
      }
      if (e.code === "KeyH" || e.code === "KeyV") {
        hand = e.code === "KeyH";
        tool();
      }
      if (e.key === "1") overview();
    },
    { signal }
  );
  const actions: Record<string, () => void> = {
    pointer: () => {
      hand = false;
      tool();
    },
    hand: () => {
      hand = true;
      tool();
    },
    reset,
    fit: overview,
    compare,
    plus: () => scene.zoom(1.25, w / 2, h / 2),
    minus: () => scene.zoom(0.8, w / 2, h / 2),
    scale: () => scene.zoom(1 / scene.camera.z, w / 2, h / 2),
  };
  for (const [id, act] of Object.entries(actions))
    button(id).addEventListener(
      "click",
      () => {
        if (testing || drag) return;
        stage.focus({ preventScroll: true });
        act();
        paint();
      },
      { signal }
    );
  const resize = new win.ResizeObserver(() => {
    if (w === stage.clientWidth && h === stage.clientHeight) return;
    w = stage.clientWidth;
    h = stage.clientHeight;
    end(true);
    scene.resize(w, h);
    if (focus) {
      focus.before = scene.camera;
      scene.camera = fit([scene.boxes[focus.i]], w, h);
    }
    paint();
  });
  resize.observe(stage);
  reset();
  return {
    get ready() {
      return view.ready;
    },
    count,
    begin() {
      end(true);
      testing = true;
      stage.classList.add("busy");
      reset();
    },
    tick(t: number) {
      scene.camera = tour(fit(scene.boxes, w, h), t, w, h);
      paint();
    },
    stop() {
      testing = false;
      stage.classList.remove("busy");
      scene.fit(w, h);
      paint();
    },
    dispose() {
      end(true);
      events.abort();
      resize.disconnect();
      win.clearTimeout(settle);
      view.dispose();
    },
  };
}
