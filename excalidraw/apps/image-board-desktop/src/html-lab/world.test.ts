import { expect, it } from "vitest";
import { fit, layout, tour } from "./model";
import { relativeCamera, createVisibility } from "./world";
import { createPlan, typescriptScheduler } from "./scheduler";

it("moves a frozen overview as one layer without drifting from scene coordinates", () => {
  const boxes = layout(100, 1200, 740);
  boxes[0].x = -1700;
  const base = fit(boxes, 1440, 792);
  for (const view of [
    base,
    tour(base, 0.4, 1440, 792),
    fit([boxes[80]], 1440, 792),
  ]) {
    const delta = relativeCamera(base, view);
    for (const b of boxes) {
      expect((b.x * base.z + base.x) * delta.z + delta.x).toBeCloseTo(
        b.x * view.z + view.x,
      );
      expect((b.y * base.z + base.y) * delta.z + delta.y).toBeCloseTo(
        b.y * view.z + view.y,
      );
    }
  }
});
it.each([false, true])(
  "only notifies pages crossing a viewport boundary (batch %s)",
  (batch) => {
    const boxes = layout(2, 1200, 740);
    const plan = batch ? createPlan(typescriptScheduler(), boxes) : null;
    const store = createVisibility(2);
    const events: number[] = [];
    store.pages[0].subscribe(() => events.push(0));
    const stop = store.pages[1].subscribe(() => events.push(1));
    const move = (x: number) =>
      store.update(boxes, { x, y: 0, z: 1 }, 1200, 740, plan);
    move(0);
    move(-5);
    move(-5);
    expect(store.pages[1].read()).toBe(false);
    expect(events).toEqual([1]);
    move(-1200);
    expect(events).toEqual([1, 0, 1]);
    stop();
    move(0);
    expect(events).toEqual([1, 0, 1, 0]);
    expect(store.pages[1].read()).toBe(false);
  },
);
