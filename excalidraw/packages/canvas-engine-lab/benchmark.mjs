// Start dev:html and dev:canvas. Use new browser processes to isolate memory.
import { chromium } from "playwright";
import { execFileSync } from "node:child_process";
import assert from "node:assert/strict";

const dpr = process.argv.includes("--retina") ? 2 : 1;
const counts = process.argv
  .slice(2)
  .map(Number)
  .filter((n) => n > 0);
const old = "http://127.0.0.1:5198/html-canvas-lab.html?renderer=smooth&origin=isolated";
const lab = "http://127.0.0.1:5200/";
async function measure(url, n) {
  const browser = await chromium.launch({
    channel: "chrome",
    headless: true,
    args: ["--force-device-scale-factor=" + dpr],
  });
  try {
    const session = await browser.newBrowserCDPSession();
    const page = await browser.newPage({
      viewport: { width: 1440, height: 900 },
      deviceScaleFactor: dpr,
    });
    const errors = [];
    page.on("pageerror", (e) => errors.push(e.message));
    const start = performance.now();
    await page.goto(url);
    const ready = (n) =>
      page.waitForFunction(
        (n) => document.querySelectorAll("[data-page][data-ready]").length === n,
        n,
        { timeout: 45000 }
      );
    await ready(4);
    const initial = Math.round(performance.now() - start);
    if (url === old) {
      await page.locator('[data-renderer="smooth"]').waitFor();
      await page.getByLabel("运行策略").selectOption("all");
      await page.locator('[data-policy="all"]').waitFor();
    }
    const load = performance.now();
    if (n !== 4) await page.getByLabel("网页数量").selectOption(String(n));
    await ready(n);
    const readyMs = Math.round(performance.now() - load);
    const first = page.locator('[data-page="0"]');
    const frame = first.frameLocator("iframe");
    const btn = frame.locator("#save");
    await btn.waitFor();
    const point = await btn.evaluate((el) => {
      const r = el.getBoundingClientRect();
      return [
        (r.x + r.width / 2) / innerWidth,
        (r.y + r.height / 2) / innerHeight,
        innerWidth,
        innerHeight,
      ];
    });
    assert.deepEqual(point.slice(2), [1200, 740]);
    const bounds = await first.boundingBox();
    const click = performance.now();
    await page.mouse.click(
      bounds.x + point[0] * bounds.width,
      bounds.y + point[1] * bounds.height
    );
    await frame.getByText("已收藏", { exact: false }).waitFor({ timeout: 10000 });
    const clickMs = Math.round(performance.now() - click);
    const refs = await page.evaluateHandle(() => [
      ...document.querySelectorAll("[data-page] iframe"),
    ]);
    assert.equal(await refs.evaluate((arr) => arr.length), n);
    await page.evaluate(() => {
      window.reloads = 0;
      document.addEventListener(
        "load",
        (e) => {
          if (e.target instanceof HTMLIFrameElement) window.reloads++;
        },
        true
      );
    });
    await page.getByRole("button", { name: "性能测试", exact: true }).click();
    const row = page.locator("tbody tr").first();
    await row.waitFor({ timeout: 35000 });
    const metrics = await row.locator("td").allTextContents();
    assert.equal(await page.evaluate(() => window.reloads), 0);
    assert.equal(await refs.evaluate((arr) => arr.every((el) => el.isConnected)), true);
    assert.match(await btn.innerText(), /已收藏/);
    assert.deepEqual(errors, []);
    let footprintMiB;
    if (process.env.FOOTPRINT) {
      const ids = (await session.send("SystemInfo.getProcessInfo")).processInfo.map((p) =>
        String(p.id)
      );
      footprintMiB = Math.round(Number(execFileSync(process.env.FOOTPRINT, ids)) / 1048576);
    }
    console.log(
      JSON.stringify({
        engine: url === old ? "Excalidraw" : "Canvas",
        n,
        dpr,
        initial,
        readyMs,
        clickMs,
        metrics,
        footprintMiB,
        version: browser.version(),
      })
    );
  } finally {
    await browser.close();
  }
}
for (const n of counts.length ? counts : [4, 30, 100]) {
  const order = process.argv.includes("--reverse") ? [lab, old] : [old, lab];
  for (const url of order) await measure(url, n);
}
