import { flushSync } from "react-dom";
import { wallZoom, type GalleryPosition } from "./galleryWall";

// Keep the same point on the closest photo even when a reflow moves it to a different row.
function pinchAnchor(wall: HTMLElement, tiles: Map<string, HTMLButtonElement>, x: number, y: number) {
  let nearest = Infinity;
  let position: GalleryPosition | undefined;
  for (const [key, node] of tiles) {
    const rect = node.getBoundingClientRect();
    if (!rect.height) continue;
    const distance = Math.hypot(
      Math.max(0, rect.left - x, x - rect.right),
      Math.max(0, rect.top - y, y - rect.bottom),
    );
    if (distance >= nearest) continue;
    nearest = distance;
    const point = Math.max(rect.top, Math.min(rect.bottom, y));
    position = {
      key,
      offset: point - wall.getBoundingClientRect().top,
      fraction: (point - rect.top) / rect.height,
    };
    if (!distance) break;
  }
  return position;
}

export function bindGalleryPinch(
  wall: HTMLElement,
  tiles: Map<string, HTMLButtonElement>,
  getZoom: () => number,
  apply: (zoom: number, position?: GalleryPosition) => void,
) {
  const win = wall.ownerDocument.defaultView!;
  const content = wall.querySelector<HTMLElement>(".cs-gallery-content")!;
  const settling = new Set<Animation>();
  function stopSettling() {
    for (const animation of settling) animation.cancel();
    settling.clear();
  }
  let timer: number | undefined;
  let scale = 0;
  let position: GalleryPosition | undefined;

  function reset() {
    win.clearTimeout(timer);
    timer = undefined;
    content.style.transform = "";
    content.style.transformOrigin = "";
  }

  function finish() {
    if (timer === undefined) return;
    const next = Math.round(scale / wallZoom.step) * wallZoom.step;
    // Measure the preview before the virtualized rows are replaced.
    const before = new Map<Element, DOMRect>();
    if (
      typeof content.animate === "function" &&
      !win.matchMedia("(prefers-reduced-motion: reduce)").matches
    ) {
      for (const child of content.children) before.set(child, child.getBoundingClientRect());
    }
    // Capture interrupted animations at their visible position, then measure the clean destination.
    stopSettling();
    reset();
    if (next !== getZoom()) flushSync(() => apply(next, position));
    if (!before.size) return;
    const after = Array.from(content.children, (child) => ({ child, rect: child.getBoundingClientRect() }));
    const bounds = wall.getBoundingClientRect();
    // Keep every tile on the same timeline. Start at rest after the pause between pinch and reflow.
    let travel = 0;
    for (const { child, rect } of after) {
      const from = before.get(child);
      if (!from || from.bottom < bounds.top || from.top > bounds.bottom) continue;
      travel = Math.max(
        travel,
        Math.hypot(from.x - rect.x, from.y - rect.y),
        Math.abs(from.width - rect.width),
      );
    }
    const duration = Math.min(380, 190 + 8 * Math.sqrt(travel));
    for (const { child, rect } of after) {
      const from = before.get(child);
      if (
        !rect.width ||
        (rect.bottom < bounds.top && (!from || from.bottom < bounds.top)) ||
        (rect.top > bounds.bottom && (!from || from.top > bounds.bottom))
      )
        continue;
      const start = from
        ? {
            transform: `translate(${from.x - rect.x}px, ${from.y - rect.y}px) scale(${
              from.width / rect.width
            })`,
            transformOrigin: "0 0",
          }
        : { opacity: 0 };
      const animation = child.animate(
        [start, from ? { transform: "none", transformOrigin: "0 0" } : { opacity: 1 }],
        {
          duration,
          easing: "cubic-bezier(.35,0,.3,1)",
        },
      );
      settling.add(animation);
      animation.onfinish = () => settling.delete(animation);
    }
  }

  function wheel(event: WheelEvent) {
    // Chromium reports a trackpad pinch as a Ctrl-modified pixel wheel event.
    if (!event.ctrlKey || event.deltaMode !== 0) {
      finish();
      return;
    }
    event.preventDefault();
    event.stopPropagation();
    if (!event.deltaY || !tiles.size) return;
    if (timer === undefined) {
      position = pinchAnchor(wall, tiles, event.clientX, event.clientY);
      scale = getZoom();
      const rect = content.getBoundingClientRect();
      content.style.transformOrigin = `${event.clientX - rect.x}px ${event.clientY - rect.y}px`;
    }
    scale = Math.min(wallZoom.max, Math.max(wallZoom.min, scale * Math.exp(-event.deltaY * 0.01)));
    // Preview continuously without changing row membership until the gesture ends.
    content.style.transform = `scale(${scale / getZoom()})`;
    win.clearTimeout(timer);
    timer = win.setTimeout(finish, 75);
  }
  wall.addEventListener("wheel", wheel, { passive: false });
  return () => {
    wall.removeEventListener("wheel", wheel);
    stopSettling();
    reset();
  };
}
