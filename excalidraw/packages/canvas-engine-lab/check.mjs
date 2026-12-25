import { chromium } from "playwright";
import assert from "node:assert/strict";

const browser = await chromium.launch({ channel: "chrome", headless: true });
try {
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  page.setDefaultTimeout(4500);
  await page.goto("http://127.0.0.1:5200/");
  const ready = (n) =>
    page.waitForFunction((n) => document.querySelectorAll("[data-ready]").length === n, n);
  await ready(4);
  const resources = await page.evaluate(() =>
    performance.getEntriesByType("resource").map((item) => item.name)
  );
  assert.ok(resources.some((url) => url.includes("artifact-engine")));
  assert.ok(
    !resources.some(
      (url) =>
        url.includes("/packages/excalidraw/") ||
        url.includes("@excalidraw") ||
        url.includes("Stage.tsx")
    )
  );
  const frame = (i) => page.locator('[data-page="' + i + '"]');
  const title = (i) => frame(i).locator(".caption");
  const first = frame(0);
  const web = (i) => frame(i).frameLocator("iframe");
  const btn = (name) => page.getByRole("button", { name, exact: true });
  const settle = () =>
    page.evaluate(
      () =>
        new Promise((resolve) =>
          requestAnimationFrame(() => requestAnimationFrame(() => resolve()))
        )
    );
  const near = (a, b) => assert.ok(Math.abs(a - b) < 1.2, a + " != " + b);
  const snap = async (name) => {
    if (process.env.OUT)
      await page.screenshot({ path: process.env.OUT + "/" + name + ".png" });
  };
  const initial = await first.boundingBox();
  const original = await first.locator("iframe").elementHandle();
  assert.equal(
    await web(0)
      .locator("body")
      .evaluate(() => {
        try {
          void parent.document;
          return false;
        } catch (e) {
          return e.name === "SecurityError";
        }
      }),
    true
  );
  await settle();
  await snap("overview");
  // Playwright offsets OOPIF locators but doesn't scale their CSS pixels.
  const clickInside = async (i, locator) => {
    const bounds = await frame(i).boundingBox();
    const [u, v] = await locator.evaluate((node) => {
      const r = node.getBoundingClientRect();
      return [(r.x + r.width / 2) / innerWidth, (r.y + r.height / 2) / innerHeight];
    });
    await page.mouse.click(bounds.x + u * bounds.width, bounds.y + v * bounds.height);
  };
  await clickInside(0, web(0).getByLabel("橙红色"));
  await web(0).getByText("Tangerine").waitFor();
  const input = web(3).getByLabel("工作区名称");
  await clickInside(3, input);
  await input.fill("Studio 02x");
  await input.press("Backspace");
  assert.equal(await input.inputValue(), "Studio 02");
  await input.press("Escape");
  await page.waitForFunction(() => document.activeElement.tagName === "MAIN");
  const scale = () => page.locator("#scale").innerText();
  const overview = await scale();
  await title(0).dblclick();
  await page.waitForFunction(
    (s) => document.querySelector("#scale").textContent !== s,
    overview
  );
  await title(0).dblclick();
  assert.equal(await scale(), overview);
  const drag = async (x, y, dx, dy, mid) => {
    await page.mouse.move(x, y);
    await page.mouse.down();
    await page.mouse.move(x + dx, y + dy, { steps: 8 });
    if (mid) await mid();
    await page.mouse.up();
    await settle();
  };
  const a = await title(0).boundingBox();
  await drag(a.x + 55, a.y + 12, 120, 100, async () => {
    const live = await first.boundingBox();
    near(live.x, initial.x + 120);
    near(live.y, initial.y + 100);
    const inner = await first.locator("iframe").boundingBox();
    near(live.x, inner.x);
    near(live.y, inner.y);
    assert.equal(
      await first.evaluate((el) => getComputedStyle(el, "::after").outlineStyle),
      "solid"
    );
    await snap("drag");
  });
  await btn("重排").click();
  await drag(110, 75, 870, 174);
  assert.equal(await page.locator(".selected").count(), 2);
  await snap("selection");
  await drag(a.x + 45, a.y + 12, 35, 50);
  near((await first.boundingBox()).x, initial.x + 35);
  const second = await frame(1).boundingBox();
  near(second.y, initial.y + 50);
  await btn("并排对比").click();
  await settle();
  const left = await first.boundingBox(),
    right = await frame(1).boundingBox();
  near(left.y, right.y);
  assert.ok(right.x > left.x + left.width);
  await snap("compare");
  await page.keyboard.press("Escape");
  near((await first.boundingBox()).x, initial.x + 35);
  near((await frame(1).boundingBox()).y, second.y);
  await btn("重排").click();
  await title(0).click();
  await title(2).click({ modifiers: ["Shift"] });
  assert.equal(await page.locator(".selected").count(), 2);
  await page.keyboard.press("Escape");
  await page.mouse.move(a.x + 55, a.y + 12);
  await page.mouse.down();
  await page.mouse.move(a.x + 100, a.y + 120);
  await settle();
  near((await first.boundingBox()).y, initial.y + 108);
  await page.keyboard.press("Escape");
  await page.mouse.up();
  near((await first.boundingBox()).y, initial.y);
  await btn("抓手").click();
  await drag(420, 240, -55, 40);
  near((await first.boundingBox()).x, initial.x - 55);
  await btn("指针").click();
  await page.keyboard.down("Space");
  await drag(460, 240, 55, -40);
  await page.keyboard.up("Space");
  near((await first.boundingBox()).x, initial.x);
  await page.mouse.move(410, 240);
  await page.keyboard.down("Control");
  await page.mouse.wheel(0, -36);
  await page.keyboard.up("Control");
  await page.waitForFunction(
    (s) => document.querySelector("#scale").textContent !== s,
    overview
  );
  const zoomed = await first.boundingBox();
  near(((410 - initial.x) * zoomed.width) / initial.width, 410 - zoomed.x);
  assert.ok(zoomed.width > initial.width);
  await btn("适应全部").click();
  assert.ok(await original.evaluate((el) => el.isConnected));
  assert.equal(await web(0).locator("#finish").innerText(), "Tangerine");
  assert.equal(await input.inputValue(), "Studio 02");
  await page.setViewportSize({ width: 820, height: 630 });
  await settle();
  assert.ok((await first.boundingBox()).width < initial.width);
  await snap("compact");
  await title(0).click();
  await title(3).click({ modifiers: ["Shift"] });
  await btn("并排对比").click();
  await page.setViewportSize({ width: 950, height: 650 });
  await settle();
  assert.equal(await page.locator("article:visible").count(), 2);
  assert.ok((await first.boundingBox()).width > 400);
  await page.keyboard.press("Escape");
  await settle();
  assert.equal(await page.locator("article:visible").count(), 4);
  const files = ["A", "B"].map((name) => ({
    name: name + ".html",
    mimeType: "text/html",
    buffer: Buffer.from(
      "<button onclick='this.textContent=42'>" +
        name +
        "</button><div style='height:300vh'></div>"
    ),
  }));
  await page.locator("#file").setInputFiles(files);
  await ready(2);
  await clickInside(0, web(0).getByText("A"));
  await web(0).getByText("42").waitFor();
  await page.mouse.wheel(0, 180);
  await web(0)
    .locator("body")
    .evaluate(
      () =>
        new Promise((resolve, reject) => {
          if (scrollY > 0) return resolve();
          addEventListener("scroll", resolve, { once: true });
          setTimeout(() => reject(Error("no page scroll")), 1500);
        })
    );
  assert.equal(await web(1).getByText("B").count(), 1);
  assert.equal(await original.evaluate((el) => el.isConnected), false);
  await btn("性能测试").click();
  await page.keyboard.press("Escape");
  assert.equal(await btn("性能测试").isEnabled(), true);
  assert.deepEqual(errors, []);
  console.log(
    "Passed: source isolation, direct interaction, focus, selection, group drag, compare, hand, zoom, state, resize, local documents, scrolling, cancel"
  );
} finally {
  await browser.close();
}
