export type Box = { x: number; y: number; width: number; height: number };
export type Camera = { x: number; y: number; z: number };

export function layout(count: number, width: number, height: number) {
  const columns = count === 2 ? 2 : Math.ceil(Math.sqrt(count));
  const gap = Math.max(80, Math.round(width * 0.072));
  return Array.from({ length: count }, (_, i) => ({
    x: (i % columns) * (width + gap),
    y: Math.floor(i / columns) * (height + gap + 46),
    width,
    height,
  }));
}

export function fit(boxes: Box[], w: number, h: number): Camera {
  if (!boxes.length) return { x: 0, y: 0, z: 1 };
  const left = Math.min(...boxes.map((b) => b.x)),
    top = Math.min(...boxes.map((b) => b.y));
  const right = Math.max(...boxes.map((b) => b.x + b.width)),
    bottom = Math.max(...boxes.map((b) => b.y + b.height));
  const z = Math.max(
    0.01,
    Math.min(4, (w - 56) / (right - left), (h - 82) / (bottom - top)),
  );
  return {
    x: (w - (right + left) * z) / 2,
    y: (h - (top + bottom) * z) / 2 + 11,
    z,
  };
}

export function zoomAt(view: Camera, desired: number, x: number, y: number) {
  const z = Math.max(0.01, Math.min(4, desired));
  return {
    x: x - ((x - view.x) * z) / view.z,
    y: y - ((y - view.y) * z) / view.z,
    z,
  };
}

export function tour(start: Camera, t: number, w: number, h: number) {
  if (t <= 0 || t >= 1) return start;
  const phase = t * Math.PI * 2;
  const k = Math.sin(t * Math.PI) ** 2;
  const view = zoomAt(start, start.z * (1 + 1.6 * k), w / 2, h / 2);
  return {
    ...view,
    x: view.x + w * 0.42 * k * Math.sin(phase),
    y: view.y + h * 0.32 * k * Math.cos(phase),
  };
}

export function summarize(values: readonly number[]) {
  if (!values.length) return null;
  const sorted = [...values].sort((a, b) => a - b);
  return {
    fps: Math.round((1000 * values.length) / values.reduce((s, v) => s + v, 0)),
    p95: Math.round(sorted[Math.ceil(0.95 * values.length) - 1] * 10) / 10,
    slow:
      Math.round((1000 * values.filter((v) => v > 32).length) / values.length) /
      10,
  };
}

export const canRelease = (visible: boolean, touched: boolean, auto: boolean) =>
  auto && !visible && !touched;
