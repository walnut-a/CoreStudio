import { expect, it } from "vitest";
import { layout, fit, zoomAt, summarize, tour, canRelease } from "./model";

it("frames the entire set and keeps the HTML viewport constant", () => {
  for (const n of [1, 2, 4, 12, 30, 60, 100]) {
    const boxes = layout(n, 1200, 740);
    expect(boxes).toHaveLength(n);
    for (const [w, h] of [
      [1440, 820],
      [390, 680],
    ]) {
      const view = fit(boxes, w, h);
      for (const b of boxes) {
        expect(b.width).toBe(1200);
        expect(b.height).toBe(740);
        expect(view.x + b.x * view.z).toBeGreaterThan(0);
        expect(view.y + b.y * view.z).toBeGreaterThan(0);
        expect(view.x + (b.x + b.width) * view.z).toBeLessThan(w);
        expect(view.y + (b.y + b.height) * view.z).toBeLessThan(h);
      }
    }
  }
});
it("zooms about the pointer and clamps both ends", () => {
  const view = { x: -45, y: 163, z: 0.25 };
  for (const z of [0, 0.1, 1, 12]) {
    const next = zoomAt(view, z, 103, 89);
    expect(next.z).toBeGreaterThanOrEqual(0.01);
    expect(next.z).toBeLessThanOrEqual(4);
    expect((103 - next.x) / next.z).toBeCloseTo((103 - view.x) / view.z);
    expect((89 - next.y) / next.z).toBeCloseTo((89 - view.y) / view.z);
  }
});
it("runs a repeatable camera motion that returns to overview", () => {
  const start = fit(layout(12, 1200, 740), 1280, 800);
  expect(tour(start, 0, 1280, 800)).toEqual(start);
  expect(tour(start, 0.5, 1280, 800).z).toBeGreaterThan(start.z);
  expect(tour(start, 1, 1280, 800)).toEqual(start);
});
it("reports elapsed-time FPS, p95 and slow frames including long stalls", () => {
  const frames = [...Array(18).fill(10), 40, 180];
  expect(summarize(frames)).toEqual({ fps: 50, p95: 40, slow: 10 });
  expect(summarize([])).toBeNull();
  expect(frames.at(-1)).toBe(180);
});
it("only releases untouched offscreen pages under automatic scheduling", () => {
  expect(canRelease(false, false, true)).toBe(true);
  expect(canRelease(true, false, true)).toBe(false);
  expect(canRelease(false, true, true)).toBe(false);
  expect(canRelease(false, false, false)).toBe(false);
});
