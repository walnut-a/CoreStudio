// Start corepack yarn dev:html before running this script.
import assert from "node:assert/strict";
import { chromium } from "playwright";
import { startTrace } from "./html-canvas-trace.mjs";

const resident = process.argv.includes("--all");
const rest = process.argv.includes("--rest");
const smooth = rest || process.argv.includes("--smooth");
const renderers = smooth || process.argv.includes("--renderers");
const tracing = process.argv.includes("--trace");
const url = "http://127.0.0.1:5198/html-canvas-lab.html";
const browser = await chromium.launch({
  channel: "chrome",
  headless: true,
  args: ["--force-device-scale-factor=2"],
});
try {
  const ctx = await browser.newContext({
    viewport: { width: 1440, height: 900 },
    deviceScaleFactor: 2,
  });
  const pair = smooth ? ["world", "smooth"] : ["scene", "world"];
  const modes = renderers
    ? tracing || rest
      ? [pair]
      : [pair, [...pair].reverse(), pair, [...pair].reverse()]
    : tracing
    ? [["original"]]
    : [
        ["original", "ts", "rust"],
        ["ts", "rust", "original"],
        ["rust", "original", "ts"],
      ];
  const counts = renderers
    ? process.argv.includes("--60")
      ? [60]
      : [100]
    : tracing
    ? [30, 100]
    : [100];
  console.log(
    JSON.stringify({ browser: browser.version(), tracing, counts, resident }),
  );
  for (const count of counts)
    for (const [round, order] of modes.entries())
      for (const variant of order) {
        const mode = renderers ? "original" : variant;
        const renderer = renderers ? variant : "scene";
        const page = await ctx.newPage();
        const errors = [];
        page.on("pageerror", (e) => errors.push(e.message));
        await page.goto(
          url +
            "?renderer=" +
            renderer +
            "&scheduler=" +
            mode +
            (tracing ? "&profile=1" : ""),
        );
        if (resident) await page.getByLabel("运行策略").selectOption("all");
        await page.getByLabel("网页数量").selectOption(String(count));
        await page.waitForFunction(
          (n) =>
            document.querySelectorAll(".lab-surface[data-ready]").length === n,
          count,
        );
        assert.equal(
          await page
            .frameLocator("iframe")
            .first()
            .locator("body")
            .evaluate((node) => node.ownerDocument.defaultView.innerWidth),
          1200,
        );
        await page.locator('[data-scheduler="' + mode + '"]').waitFor();
        await page.locator('[data-renderer="' + renderer + '"]').waitFor();
        if (rest) {
          const report = await checkRest(page, count);
          assert.deepEqual(errors, []);
          console.log(JSON.stringify({ renderer, count, ...report }));
          await page.close();
          continue;
        }
        const finish = tracing ? await startTrace(page) : null;
        await page.getByRole("button", { name: "性能测试" }).click();
        await page.locator(".reports tbody tr").waitFor({ timeout: 26000 });
        const trace = finish ? await finish() : undefined;
        const [label, fps, p95, slow, peak] = await page
          .locator(".reports tbody td")
          .allTextContents();
        assert(label.includes("× " + count));
        assert(
          label.includes(
            { scene: "逐页", world: "容器", smooth: "合成优化" }[renderer],
          ),
        );
        assert(
          label.startsWith(
            { original: "原版 TS", ts: "批量 TS", rust: "Rust WASM" }[mode],
          ),
        );
        assert.deepEqual(errors, []);
        console.log(
          JSON.stringify({
            round: round + 1,
            mode,
            renderer,
            count,
            fps: +fps,
            p95: parseFloat(p95),
            slow: parseFloat(slow),
            peak: parseFloat(peak),
            long: Number(
              await page
                .locator(".reports tbody tr")
                .first()
                .getAttribute("data-long"),
            ),
            mounted: await page.locator(".lab-web").count(),
            trace,
          }),
        );
        await page.close();
      }
} finally {
  await browser.close();
}

async function checkRest(page, count) {
  // Start zoomed in with just a few pages visible. Keep moving long enough that
  // the offscreen timer fires, pause, then measure the cost of returning.
  await page.getByTitle("实际大小").click();
  await page.waitForFunction(
    () => document.querySelector(".lab-scale").textContent === "100%",
  );
  const metrics = await page.evaluate(async () => {
    const stage = document.querySelector(".lab-stage");
    const mounts = () => stage.getElementsByTagName("iframe").length;
    const frame = () =>
      new Promise((resolve) => requestAnimationFrame(resolve));
    let last = await frame();
    const start = last;
    let maxMoving = 0,
      maxIdle = 0;
    while (last - start < 3100) {
      stage.dispatchEvent(
        new WheelEvent("wheel", {
          deltaX: Math.sin((last - start) / 100),
          bubbles: true,
          cancelable: true,
        }),
      );
      const t = await frame();
      maxMoving = Math.max(maxMoving, t - last);
      last = t;
    }
    const active = mounts();
    const stop = last;
    let largestDrop = 0,
      previous = active;
    while (last - stop < 2500) {
      const t = await frame();
      maxIdle = Math.max(maxIdle, t - last);
      last = t;
      const next = mounts();
      largestDrop = Math.max(largestDrop, previous - next);
      previous = next;
    }
    return { active, rest: mounts(), largestDrop, maxMoving, maxIdle };
  });
  const back = await page.evaluate(async (n) => {
    const frame = () =>
      new Promise((resolve) => requestAnimationFrame(resolve));
    let previous = await frame(),
      peak = 0;
    const begin = previous;
    document.querySelector('[aria-label="适应全部"]').click();
    do {
      const next = await frame();
      peak = Math.max(peak, next - previous);
      previous = next;
      if (previous - begin > 15000)
        throw new Error("Return to overview timed out");
    } while (document.querySelectorAll(".lab-surface[data-ready]").length < n);
    const readyMs = previous - begin;
    while (previous - begin < Math.max(1000, readyMs + 250)) {
      const next = await frame();
      peak = Math.max(peak, next - previous);
      previous = next;
    }
    return { readyMs, peakMs: peak };
  }, count);
  if (resident) assert.equal(metrics.rest, count);
  else assert(metrics.rest > 0 && metrics.rest < 10);
  if (await page.locator('[data-renderer="smooth"]').count())
    assert.equal(metrics.active, count);
  return { metrics, back };
}
