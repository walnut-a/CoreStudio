import type { Box, Camera } from "./model";
import type { createPlan } from "./scheduler";

// Excalidraw lays out all HTML once at the overview. Map that coordinate
// system into the live camera without changing any individual page transform.
export function relativeCamera(base: Camera, view: Camera): Camera {
  const z = view.z / base.z;
  return { x: view.x - base.x * z, y: view.y - base.y * z, z };
}
function pageVisibility() {
  let value = true;
  const listeners = new Set<() => void>();
  return {
    read: () => value,
    subscribe(listener: () => void) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    set(next: boolean) {
      if (value === next) return;
      value = next;
      for (const listener of listeners) listener();
    },
  };
}
export function createVisibility(count: number) {
  const pages = Array.from({ length: count }, pageVisibility);
  return {
    pages,
    update(
      boxes: readonly Box[],
      view: Camera,
      width: number,
      height: number,
      plan: ReturnType<typeof createPlan> | null,
    ) {
      const { x, y, z } = view;
      const state = {
        scrollX: x / z,
        scrollY: y / z,
        zoom: { value: z },
        width,
        height,
      };
      for (let i = 0; i < boxes.length; i++) {
        if (plan) pages[i].set(plan.visible(i, state));
        else {
          const b = boxes[i],
            left = (b.x + state.scrollX) * z,
            top = (b.y + state.scrollY) * z;
          pages[i].set(
            left < width &&
              top < height &&
              left + b.width * z > 0 &&
              top + b.height * z > 0,
          );
        }
      }
    },
  };
}
