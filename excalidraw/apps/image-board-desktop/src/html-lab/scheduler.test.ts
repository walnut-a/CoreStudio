import { expect, it } from "vitest";
import { layout, fit, tour } from "./model";
import { createPlan, typescriptScheduler, pack, MAX_BOXES } from "./scheduler";

it("shares a decision across a frame and invalidates it on moving or resizing", () => {
  const engine = typescriptScheduler();
  const run = engine.scan;
  let calls = 0;
  engine.scan = (...args) => {
    calls++;
    return run(...args);
  };
  const boxes = layout(2, 1200, 740);
  const plan = createPlan(engine, boxes);
  const view = {
    scrollX: 0,
    scrollY: 0,
    zoom: { value: 1 },
    width: 1440,
    height: 792,
  };
  expect(plan.visible(0, view)).toBe(true);
  expect(plan.visible(1, view)).toBe(true);
  expect(calls).toBe(1);
  expect(plan.visible(1, { ...view, width: 1000 })).toBe(false);
  boxes[1].x = 1800;
  plan.replace(boxes);
  expect(plan.visible(1, view)).toBe(false);
  boxes[1].x = 900;
  plan.replace(boxes);
  expect(plan.visible(1, view)).toBe(true);
  expect(calls).toBe(4);
});

it("keeps the same edge rules as the original HTML viewport test", () => {
  const boxes = [-10, -9.999, 99.99, 100, 101].map((x) => ({
    x,
    y: 0,
    width: 10,
    height: 20,
  }));
  const engine = typescriptScheduler();
  pack(engine.input, boxes);
  expect(
    Array.from(engine.scan(boxes.length, 0, 0, 1, 100, 100).subarray(0, 5)),
  ).toEqual([0, 1, 1, 0, 0]);
  boxes[0].x = 1;
  pack(engine.input, boxes);
  expect(engine.scan(5, 0, 0, 1, 100, 100)[0]).toBe(1);
  expect(() => engine.scan(MAX_BOXES + 1, 0, 0, 1, 100, 100)).toThrow();
});
it("matches every original visibility decision across camera moves", () => {
  const boxes = layout(100, 1200, 740),
    start = fit(boxes, 1440, 792);
  const engine = typescriptScheduler();
  pack(engine.input, boxes);
  for (let i = 0; i <= 50; i++) {
    const { x, y, z } = tour(start, i / 50, 1440, 792);
    const result = engine.scan(100, x / z, y / z, z, 1440, 792);
    expect(Array.from(result.subarray(0, 100))).toEqual(
      boxes.map((b) => {
        const left = (b.x + x / z) * z,
          top = (b.y + y / z) * z;
        return Number(
          left < 1440 &&
            top < 792 &&
            left + b.width * z > 0 &&
            top + b.height * z > 0,
        );
      }),
    );
  }
});
