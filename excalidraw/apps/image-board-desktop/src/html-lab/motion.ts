import type { Camera } from "./model";

// A grid tile repeats after one screen-space pitch. Limit the layer's
// translation to one tile and repaint only at four pitch bands per octave.
export function gridTransform({ x, y, z }: Camera) {
  const step = 32 * z * 2 ** Math.floor(Math.log2(30 / (32 * z)));
  const pitch = 15 * 2 ** (Math.floor(Math.log2(step / 15) * 4) / 4);
  return {
    x: x - Math.ceil(x / step) * step,
    y: y - Math.ceil(y / step) * step,
    pitch,
    scale: step / pitch,
  };
}

export const labelCutoff = 0.095;
export function titleScale(previous: number, z: number) {
  const wasHidden = previous < labelCutoff;
  const isHidden = z < labelCutoff;
  return wasHidden !== isHidden || Math.abs(z - previous) > 0.065 * previous
    ? z
    : previous;
}

// Surfaces enter this queue only after the existing offscreen timeout.
// Cancel on re-entry. A new gesture pauses even an in-progress drain.
export function createMotion(win: Window) {
  const pending = new Set<() => void>();
  let idle: number | undefined, drain: number | undefined;
  function pump() {
    drain = undefined;
    if (idle !== undefined) return;
    let remaining = 2;
    for (const release of pending) {
      pending.delete(release);
      release();
      if (--remaining === 0) break;
    }
    if (pending.size) drain = win.setTimeout(pump, 32);
  }
  return {
    move(settle: () => void) {
      win.clearTimeout(idle);
      idle = win.setTimeout(() => {
        idle = undefined;
        settle();
        if (drain === undefined) pump();
      }, 160);
    },
    enqueue(release: () => void) {
      pending.add(release);
      if (idle === undefined && drain === undefined)
        drain = win.setTimeout(pump, 0);
      return () => {
        pending.delete(release);
      };
    },
    dispose() {
      win.clearTimeout(idle);
      win.clearTimeout(drain);
      idle = drain = undefined;
      pending.clear();
    },
  };
}
