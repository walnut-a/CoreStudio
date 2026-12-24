const { test } = process.env.VITEST
  ? await import("vitest")
  : process.getBuiltinModule("node:test");
import assert from "node:assert/strict";
import { summarizeTrace } from "./html-canvas-trace.mjs";

test("counts time only in the measured interval and on the marked renderer, merging nested paints", () => {
  const event = (name, ts, dur = 0, tid = 2, pid = 1) => ({
    name,
    ts,
    dur,
    tid,
    pid,
  });
  const trace = [
    event("lab-start", 1000),
    event("Paint", 0, 2400),
    event("Paint", 1300, 500),
    event("Paint", 2600, 700),
    event("Paint", 1100, 350, 3),
    event("Paint", 1800, 500, 2, 4),
    event("Layout", 1500, 300),
    event("lab-end", 3000),
  ];
  const result = summarizeTrace(trace);
  assert.equal(result.Paint, 1.8);
  assert.equal(result.Layout, 0.3);
  assert.equal(result.interval, 2);
  assert.throws(() => summarizeTrace([]));
});
