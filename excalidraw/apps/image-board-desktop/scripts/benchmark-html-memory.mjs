// Run against dev:html. Each scenario owns a fresh headless browser.
import { chromium } from "playwright";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdirSync } from "node:fs";
import { fileURLToPath } from "node:url";

const dir = fileURLToPath(new URL("../html-lab-build/", import.meta.url));
mkdirSync(dir, { recursive: true });
const helper = dir + "footprint";
execFileSync("clang", [
  "-O2",
  fileURLToPath(new URL("./html-lab-footprint.c", import.meta.url)),
  "-o",
  helper,
]);

async function footprint(cdp) {
  // A renderer can exit between enumeration and reading. Retry the entire sample.
  for (let attempt = 0; attempt < 3; attempt++) {
    const { processInfo } = await cdp.send("SystemInfo.getProcessInfo");
    const pids = [...new Set(processInfo.map((p) => String(p.id)))];
    assert(
      processInfo.some((p) => p.type === "browser") &&
        processInfo.some((p) => p.type === "renderer"),
    );
    try {
      return Math.round(
        Number(execFileSync(helper, pids, { stdio: "pipe" })) / 1048576,
      );
    } catch (e) {
      if (attempt === 2) throw e;
    }
  }
}
async function run(policy, round, isolated = false) {
  const b = await chromium.launch({
    channel: "chrome",
    headless: true,
    args: ["--force-device-scale-factor=2"],
  });
  try {
    const cdp = await b.newBrowserCDPSession();
    const page = await b.newPage({
      viewport: { width: 1440, height: 900 },
      deviceScaleFactor: 2,
    });
    const errors = [];
    page.on("pageerror", (e) => errors.push(e.message));
    await page.goto(
      "http://127.0.0.1:5198/html-canvas-lab.html?renderer=smooth" +
        (isolated ? "&origin=isolated" : ""),
    );
    await page.locator('[data-renderer="smooth"]').waitFor();
    const select = (name, value) => page.getByLabel(name).selectOption(value);
    await select("运行策略", policy);
    if (policy === "adaptive")
      await page
        .locator('[data-pressure]:not([data-pressure="unknown"])')
        .waitFor({ timeout: 5000 });
    const started = performance.now();
    await select("网页数量", "100");
    const ready = () =>
      page.waitForFunction(
        () =>
          document.querySelectorAll(".lab-surface[data-ready]").length === 100,
      );
    await ready();
    const readyMs = Math.round(performance.now() - started);
    if (process.argv.includes("--origins")) {
      const origins = await page
        .locator(".lab-web")
        .evaluateAll((nodes) => nodes.map((f) => new URL(f.src).origin));
      assert.equal(new Set(origins).size, isolated ? 100 : 1);
    }
    assert.equal(
      await page
        .frameLocator("iframe")
        .first()
        .locator("body")
        .evaluate((n) => n.ownerDocument.defaultView.innerWidth),
      1200,
    );
    const pressure = () =>
      page.locator(".html-lab").getAttribute("data-pressure");
    const mounted = () => page.locator(".lab-web").count();
    const measure = async () => {
      const samples = [];
      for (let i = 0; i < 3; i++) {
        samples.push(await footprint(cdp));
        if (i < 2) await page.waitForTimeout(150);
      }
      return {
        mounted: await mounted(),
        MiB: samples.sort((a, b) => a - b)[1],
        pressure: await pressure(),
      };
    };
    const report = { round, policy, browser: b.version() };
    if (process.argv.includes("--origins")) {
      const { processInfo } = await cdp.send("SystemInfo.getProcessInfo");
      Object.assign(report, {
        isolated,
        readyMs,
        renderers: processInfo.filter((p) => p.type === "renderer").length,
      });
    }
    await page.getByRole("button", { name: "性能测试" }).click();
    const row = page.locator(".reports tbody tr").first();
    await row.waitFor({ timeout: 30000 });
    report.tour = await row.locator("td").allTextContents();
    await page.getByRole("button", { name: "关闭记录" }).click();
    await ready();
    await page.waitForTimeout(1000);
    report.overview = await measure();
    for (const [phase, wait] of [
      ["brief", 5000],
      ["extended", 14000],
    ]) {
      await page.getByTitle("实际大小").click();
      await page.waitForFunction(
        () => document.querySelector(".lab-scale").textContent === "100%",
      );
      await page.waitForTimeout(wait);
      const memory = await measure();
      const back = await page.evaluate(async () => {
        const frame = () =>
          new Promise((resolve) => requestAnimationFrame(resolve));
        let prev = await frame(),
          peak = 0;
        const start = prev;
        document.querySelector('[aria-label="适应全部"]').click();
        do {
          const now = await frame();
          peak = Math.max(peak, now - prev);
          prev = now;
          if (prev - start > 20000) throw new Error("Reload timeout");
        } while (
          document.querySelectorAll(".lab-surface[data-ready]").length < 100
        );
        return { readyMs: Math.round(prev - start), peakMs: Math.round(peak) };
      });
      report[phase] = { ...memory, ...back };
      await page.waitForTimeout(700);
    }
    assert.deepEqual(errors, []);
    console.log(JSON.stringify(report));
  } finally {
    await b.close();
  }
}
if (process.argv.includes("--origins")) {
  const policy = process.argv.includes("--adaptive") ? "adaptive" : "all";
  for (const [round, modes] of [
    [false, true],
    [true, false],
  ].entries()) {
    for (const isolated of modes) await run(policy, round + 1, isolated);
    if (process.argv.includes("--once")) break;
  }
} else {
  const order = ["adaptive", "all", "auto"];
  for (const [i, modes] of [order, [...order].reverse()].entries()) {
    for (const policy of modes) await run(policy, i + 1);
    if (process.argv.includes("--once")) break;
  }
}
