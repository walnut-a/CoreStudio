import assert from "node:assert/strict";

const phases = [
  "FireAnimationFrame",
  "UpdateLayoutTree",
  "Layout",
  "PrePaint",
  "Paint",
  "Layerize",
];
// Trace timestamps are microseconds. Events of one type may nest; phases can
// overlap each other, so report separate totals rather than summing them.
export function summarizeTrace(events) {
  const start = events.find((e) => e.name === "lab-start");
  const end = events.find((e) => e.name === "lab-end");
  assert(start && end && end.ts > start.ts, "Missing trace boundaries");
  const main = events
    .filter((e) => e.pid === start.pid && e.tid === start.tid && e.dur > 0)
    .sort((a, b) => a.ts - b.ts);
  const result = { interval: (end.ts - start.ts) / 1000 };
  for (const phase of phases) {
    let cursor = start.ts,
      total = 0;
    for (const event of main) {
      if (event.name !== phase) continue;
      const until = Math.min(end.ts, event.ts + event.dur);
      total += Math.max(0, until - Math.max(cursor, event.ts));
      cursor = Math.max(cursor, until);
    }
    result[phase] = total / 1000;
  }
  return result;
}

export async function startTrace(page) {
  const cdp = await page.context().newCDPSession(page);
  const events = [];
  cdp.on("Tracing.dataCollected", ({ value }) => {
    for (const { name, ts, dur, pid, tid } of value) {
      if (name === "lab-start" || name === "lab-end" || phases.includes(name))
        events.push({ name, ts, dur, pid, tid });
    }
  });
  await cdp.send("Tracing.start", {
    traceConfig: {
      excludedCategories: ["*"],
      includedCategories: ["blink.user_timing", "devtools.timeline"],
      traceBufferSizeInKb: 196608,
    },
    transferMode: "ReportEvents",
  });
  return async () => {
    const complete = new Promise((resolve) =>
      cdp.once("Tracing.tracingComplete", resolve),
    );
    await cdp.send("Tracing.end");
    assert(!(await complete).dataLossOccurred, "Trace buffer overflow");
    await cdp.detach();
    return {
      ...summarizeTrace(events),
      ...(await page.evaluate(
        () => performance.getEntriesByName("lab-end").at(-1).detail,
      )),
    };
  };
}
