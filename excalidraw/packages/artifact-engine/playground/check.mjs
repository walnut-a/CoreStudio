import { chromium } from "playwright";
import { createServer } from "vite";
import assert from "node:assert/strict";
import { fileURLToPath } from "node:url";

const server = await createServer({
  root: fileURLToPath(new URL(".", import.meta.url)),
  server: { host: "127.0.0.1", port: 0 },
});
let browser;
try {
  await server.listen();
  browser = await chromium.launch({ channel: "chrome", headless: true });
  const page = await browser.newPage({ viewport: { width: 1216, height: 760 } });
  page.setDefaultTimeout(5000);
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.goto(server.resolvedUrls.local[0]);
  const frames = page.locator("iframe");
  const left = frames.first().contentFrame(),
    right = frames.last().contentFrame();
  await right.locator("input").waitFor();
  assert.equal(await frames.count(), 2);
  assert.equal(await left.locator("img").evaluate((e) => e.naturalWidth > 0), true);
  assert.equal(await left.locator("body").evaluate((e) => getComputedStyle(e).margin), "0px");
  for (const frame of [left, right]) {
    assert(
      await frame.locator("body").evaluate(() => {
        try {
          void parent.document;
          return false;
        } catch (error) {
          return error.name === "SecurityError";
        }
      }),
    );
  }
  const note = left.locator("input");
  await note.fill("方案 A");
  await note.press("Backspace");
  assert.equal(await note.inputValue(), "方案 ");
  await note.evaluate(() => localStorage.setItem("proof", "left"));
  assert.equal(await right.locator("input").evaluate(() => localStorage.getItem("proof")), null);
  await page.getByRole("button", { name: "390" }).first().click();
  await page.waitForFunction(() => document.querySelector("iframe").offsetWidth === 390);
  assert.equal(await note.inputValue(), "方案 ");
  if (process.env.ARTIFACT_SCREENSHOT)
    await page.screenshot({ path: process.env.ARTIFACT_SCREENSHOT });
  await note.hover();
  await page.mouse.wheel(0, 380);
  await left.locator("footer").waitFor({ state: "visible" });
  await left.locator("body").evaluate(
    () =>
      new Promise((resolve, reject) => {
        if (scrollY > 0) return resolve();
        addEventListener("scroll", resolve, { once: true });
        setTimeout(reject, 1000);
      }),
  );
  await page.getByRole("button", { name: "重新加载" }).last().click();
  await right.locator("input").waitFor();
  assert.equal(await note.inputValue(), "方案 ");
  await page.getByRole("button", { name: "关闭" }).first().click();
  assert.equal(await frames.count(), 1);
  await page.getByRole("button", { name: "打开" }).click();
  await left.locator("input").waitFor();
  assert.equal(await frames.count(), 2);
  await page.locator("select").selectOption("missing");
  await left.getByText("缺少资源").waitFor();
  await page.locator("select").selectOption("single");
  await left.getByRole("button", { name: "计数 0" }).click();
  await left.getByText("计数 1").waitFor();
  assert.deepEqual(errors, []);
  console.log(
    "Playground passed: bundle, isolation, input, viewport, scroll, reload, dispose, missing asset, inline HTML.",
  );
} finally {
  await browser?.close();
  await server.close();
}
