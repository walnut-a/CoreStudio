import type { Box } from "./model";

export type View = {
  scrollX: number;
  scrollY: number;
  zoom: { value: number };
  width: number;
  height: number;
};

// Lab scene order is fixed. Repack on geometry changes only, then compute all
// visibility flags in one call for each Excalidraw render, including offscreen pages.
export function createPlan(engine: Scheduler, initial: readonly Box[]) {
  let last: View | undefined;
  let flags: Uint8Array;
  let count = initial.length;
  pack(engine.input, initial);
  return {
    replace(boxes: readonly Box[]) {
      pack(engine.input, boxes);
      count = boxes.length;
      last = undefined;
    },
    visible(index: number, view: View) {
      if (last !== view) {
        flags = engine.scan(
          count,
          view.scrollX,
          view.scrollY,
          view.zoom.value,
          view.width,
          view.height,
        );
        last = view;
      }
      return flags[index] === 1;
    },
  };
}

export const MAX_BOXES = 10_000;
export type ScanArgs = [
  count: number,
  sx: number,
  sy: number,
  z: number,
  width: number,
  height: number,
];
export type Scheduler = {
  input: Float64Array;
  scan: (...args: ScanArgs) => Uint8Array;
};

function checkCount(n: number) {
  if (!Number.isInteger(n) || n < 0 || n > MAX_BOXES)
    throw new RangeError("Invalid HTML surface count");
}
export function pack(input: Float64Array, boxes: readonly Box[]) {
  checkCount(boxes.length);
  for (let i = 0; i < boxes.length; i++) {
    const b = boxes[i],
      j = 4 * i;
    input[j] = b.x;
    input[j + 1] = b.y;
    input[j + 2] = b.width;
    input[j + 3] = b.height;
  }
}

// Both backends reuse their buffers. The result is valid until the next scan.
export function typescriptScheduler(): Scheduler {
  const input = new Float64Array(MAX_BOXES * 4),
    flags = new Uint8Array(MAX_BOXES);
  return {
    input,
    scan(n, sx, sy, z, width, height) {
      checkCount(n);
      for (let i = 0; i < n; i++) {
        const j = 4 * i;
        const x = (input[j] + sx) * z,
          y = (input[j + 1] + sy) * z;
        flags[i] = Number(
          x < width &&
            y < height &&
            x + input[j + 2] * z > 0 &&
            y + input[j + 3] * z > 0,
        );
      }
      return flags;
    },
  };
}

export async function rustScheduler(bytes: ArrayBuffer): Promise<Scheduler> {
  const { instance } = await WebAssembly.instantiate(bytes);
  const wasm = instance.exports as {
    memory: WebAssembly.Memory;
    input: () => number;
    output: () => number;
    capacity: () => number;
    scan: (...args: ScanArgs) => void;
  };
  if (wasm.capacity() !== MAX_BOXES)
    throw new Error("Rust scheduler version mismatch");
  const input = new Float64Array(
    wasm.memory.buffer,
    wasm.input(),
    4 * MAX_BOXES,
  );
  const flags = new Uint8Array(wasm.memory.buffer, wasm.output(), MAX_BOXES);
  return {
    input,
    scan(n, sx, sy, z, width, height) {
      checkCount(n);
      wasm.scan(n, sx, sy, z, width, height);
      return flags;
    },
  };
}
