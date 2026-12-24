import { describe, it, expect, vi, afterEach } from "vitest";
import { createMotion, gridTransform, titleScale } from "./motion";

afterEach(() => {
  vi.useRealTimers();
});
describe("moving the HTML layer", () => {
  it("keeps the dots anchored through negative pans and zoom band changes", () => {
    for (const z of [0.01, 0.068, 0.12, 0.31, 0.5, 0.9, 1, 1.93, 4]) {
      const x = -4321.123,
        y = 1620.3;
      const grid = gridTransform({ x, y, z });
      const step = 32 * z * 2 ** Math.floor(Math.log2(30 / (32 * z)));
      expect(grid.scale).toBeGreaterThanOrEqual(1);
      expect(grid.scale).toBeLessThanOrEqual(1.2);
      expect(grid.pitch * grid.scale).toBeCloseTo(step);
      for (const [offset, origin] of [
        [grid.x, x],
        [grid.y, y],
      ]) {
        expect(offset).toBeLessThanOrEqual(0);
        expect(offset).toBeGreaterThanOrEqual(-30);
        expect((origin - offset) / step).toBeCloseTo(
          Math.round((origin - offset) / step),
        );
      }
    }
  });
  it("keeps small zoom changes from triggering a new layout for every title", () => {
    expect(titleScale(0.5, 0.51)).toBe(0.5);
    expect(titleScale(0.5, 0.8)).toBe(0.8);
    expect(titleScale(0.09, 0.096)).toBe(0.096);
  });
  it("defers offscreen releases through a gesture, cancels reentered pages and drains gradually", () => {
    vi.useFakeTimers();
    const queue = createMotion(window);
    let settled = 0;
    const calls: number[] = [];
    const move = () => queue.move(() => settled++);
    move();
    const cancel = queue.enqueue(() => calls.push(0));
    for (let i = 1; i <= 5; i++) queue.enqueue(() => calls.push(i));
    for (let i = 0; i < 30; i++) {
      vi.advanceTimersByTime(100);
      move();
    }
    expect(calls).toEqual([]);
    cancel();
    vi.advanceTimersByTime(170);
    expect(settled).toBe(1);
    expect(calls).toEqual([1, 2]);
    move();
    vi.advanceTimersByTime(120);
    expect(calls).toEqual([1, 2]);
    vi.advanceTimersByTime(300);
    expect(calls).toEqual([1, 2, 3, 4, 5]);
    move();
    queue.enqueue(() => calls.push(6));
    queue.dispose();
    vi.runAllTimers();
    expect(calls).toHaveLength(5);
    expect(settled).toBe(2);
  });
});
