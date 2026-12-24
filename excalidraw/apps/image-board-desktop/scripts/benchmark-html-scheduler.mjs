// Requires dev:html and build-html-scheduler.mjs. No iframes or React in this test.
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright";

async function measureBrowser(count) {
  const { layout, fit, tour } = await import("/src/html-lab/model.ts");
  const { typescriptScheduler, rustScheduler, pack } = await import(
    "/src/html-lab/scheduler.ts"
  );
  const boxes = layout(count, 1200, 740);
  const w = 1440,
    h = 792,
    start = fit(boxes, w, h);
  const views = Array.from({ length: 121 }, (_, i) => {
    const { x, y, z } = tour(start, i / 120, w, h);
    return [x / z, y / z, z, w, h];
  });
  const ts = typescriptScheduler(),
    rust = await rustScheduler(
      await (await fetch("/html-lab-build/scheduler.wasm")).arrayBuffer(),
    );
  pack(ts.input, boxes);
  pack(rust.input, boxes);
  for (const view of views) {
    const a = ts.scan(count, ...view),
      b = rust.scan(count, ...view);
    const [sx, sy, z, width, height] = view;
    for (let i = 0; i < count; i++) {
      const box = boxes[i],
        x = (box.x + sx) * z,
        y = (box.y + sy) * z;
      const visible = Number(
        x < width &&
          y < height &&
          x + box.width * z > 0 &&
          y + box.height * z > 0,
      );
      if (a[i] !== visible || b[i] !== visible)
        throw new Error("Scheduler mismatch at " + i);
    }
  }
  const repeats = Math.ceil(2e6 / count / views.length);
  function sample(engine) {
    let sum = 0;
    const begin = performance.now();
    for (let r = 0; r < repeats; r++)
      for (let i = 0; i < views.length; i++) {
        const [sx, sy, z, width, height] = views[i];
        sum += engine.scan(count, sx, sy, z, width, height)[i % count];
      }
    return {
      sum,
      us: (1000 * (performance.now() - begin)) / (repeats * views.length),
    };
  }
  const typescript = [],
    wasm = [];
  for (let i = 0; i < 26; i++) {
    const [a, b] =
      i % 2 ? [sample(ts), sample(rust)] : [sample(rust), sample(ts)].reverse();
    if (a.sum !== b.sum) throw new Error("Checksum mismatch");
    if (i >= 5) {
      typescript.push(a.us);
      wasm.push(b.us);
    }
  }
  return {
    typescript,
    wasm,
    views,
    geometry: [...ts.input.subarray(0, 4 * count)],
  };
}

const median = (values) =>
  values.sort((a, b) => a - b)[Math.floor(values.length / 2)];
const binary = (numbers) => Buffer.from(new Float64Array(numbers).buffer);
async function measureNative(count, { geometry, views }) {
  const child = spawn(
    fileURLToPath(new URL("../html-lab-build/native", import.meta.url)),
    [String(count), String(views.length)],
    { stdio: ["pipe", "pipe", "inherit"] },
  );
  await once(child, "spawn");
  const output = child.stdout[Symbol.asyncIterator]();
  async function receive(n) {
    const chunks = [];
    while (n > 0) {
      const { value, done } = await output.next();
      assert(!done, "Unexpected EOF from native scheduler");
      chunks.push(value);
      n -= value.length;
    }
    assert.equal(n, 0);
    return chunks.length === 1 ? chunks[0] : Buffer.concat(chunks);
  }
  try {
    child.stdin.write(binary([...geometry, ...views.flat()]));
    const native = (await receive(8)).readDoubleLE();
    const samples = [];
    for (const [index, view] of views.entries()) {
      const data = binary(view);
      const begin = performance.now();
      child.stdin.write(data);
      const flags = await receive(count);
      if (index >= 10) samples.push((performance.now() - begin) * 1000);
      const [sx, sy, z, w, h] = view;
      for (let i = 0; i < count; i++) {
        const j = 4 * i,
          x = (geometry[j] + sx) * z,
          y = (geometry[j + 1] + sy) * z;
        assert.equal(
          flags[i],
          Number(
            x < w &&
              y < h &&
              x + geometry[j + 2] * z > 0 &&
              y + geometry[j + 3] * z > 0,
          ),
        );
      }
    }
    return { native, pipe: median(samples) };
  } finally {
    child.stdin.end();
    if (child.exitCode === null && child.signalCode === null)
      await once(child, "close");
    assert.equal(child.exitCode, 0);
  }
}

const browser = await chromium.launch({ channel: "chrome", headless: true });
try {
  const page = await browser.newPage();
  await page.route("**/blank.html", (route) =>
    route.fulfill({ contentType: "text/html", body: "<!doctype html>" }),
  );
  await page.goto("http://127.0.0.1:5198/blank.html");
  for (const count of [100, 1000, 10000]) {
    const result = await page.evaluate(measureBrowser, count);
    const timings = {
      typescript: median(result.typescript),
      wasm: median(result.wasm),
      ...(await measureNative(count, result)),
    };
    console.log(JSON.stringify({ count, microseconds: timings }));
  }
} finally {
  await browser.close();
}
