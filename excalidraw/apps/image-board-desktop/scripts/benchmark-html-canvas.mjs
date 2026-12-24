// Start "corepack yarn dev:html" first. No Electron, user profile, or project data.
import assert from "node:assert/strict";
import { chromium } from "playwright";

// Match Chrome's device scale to Playwright's emulation. A mismatch can
// halve the CSS viewport of the sandboxed frames in headless Chrome.
const adaptive = process.argv.includes("--pressure");
const smooth = adaptive || process.argv.includes("--smooth");
const world = smooth || process.argv.includes("--world");
const renderer = smooth ? "smooth" : world ? "world" : "scene";
const scaleFactor = process.argv.includes("--retina") ? 2 : 1;
const browser = await chromium.launch({
  channel: "chrome",
  headless: true,
  args: ["--force-device-scale-factor=" + scaleFactor],
});
try {
  const page = await browser.newPage({
    viewport: { width: 1440, height: 900 },
    deviceScaleFactor: scaleFactor,
  });
  const errors = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await page.goto(
    "http://127.0.0.1:5198/html-canvas-lab.html" +
      "?renderer=" +
      renderer +
      (process.argv.includes("--isolated") ? "&origin=isolated" : ""),
  );
  await page.waitForFunction(
    () => document.querySelectorAll("[data-ready]").length === 4,
  );
  // Let Chrome publish iframe hit-test regions after changing pointer modes.
  const settled = () =>
    page.evaluate(
      () =>
        new Promise((resolve) =>
          requestAnimationFrame(() => requestAnimationFrame(() => resolve())),
        ),
    );
  await settled();
  const click = (name) =>
    page.getByRole("button", { name, exact: true }).click();
  const select = (label, value) =>
    page.getByLabel(label).selectOption(String(value));
  await page.locator('[data-renderer="' + renderer + '"]').waitFor();
  const first = page.locator('[data-page="0"]');
  const frame = first.frameLocator("iframe");
  const title = first.locator(".lab-caption span");
  const scale = page.locator(".lab-scale");
  const initial = await scale.innerText();
  assert.equal(
    await frame
      .locator("body")
      .evaluate((node) => node.ownerDocument.defaultView.innerWidth),
    1200,
  );
  // Map the iframe's local CSS pixels through the actual canvas transform.
  const box = await first.boundingBox();
  const point = await frame.getByLabel("橙红色").evaluate((node) => {
    const r = node.getBoundingClientRect();
    return [
      (r.x + r.width / 2) / innerWidth,
      (r.y + r.height / 2) / innerHeight,
    ];
  });
  await page.mouse.click(
    box.x + point[0] * box.width,
    box.y + point[1] * box.height,
  );
  await frame.getByText("Tangerine").waitFor({ timeout: 3000 });
  if (process.argv.includes("--schedulers")) {
    const element = await first.locator("iframe").elementHandle();
    for (const backend of ["ts", "original", "rust"]) {
      await select("可见性调度", backend);
      await page.locator('[data-scheduler="' + backend + '"]').waitFor();
      assert(await element.evaluate((node) => node.isConnected));
      assert.equal(await frame.locator("#finish").innerText(), "Tangerine");
    }
  }
  const pageTransform = () =>
    first.evaluate(
      (node) =>
        node.closest(".excalidraw__embeddable-container").style.transform,
    );
  const originalTransform = await pageTransform();
  await title.dblclick();
  await page.waitForFunction(
    (value) => document.querySelector(".lab-scale").innerText !== value,
    initial,
  );
  await page.waitForFunction(
    () => document.querySelectorAll(".lab-web").length < 4,
  );
  if (world) {
    assert.equal(await pageTransform(), originalTransform);
    const focused = await first.boundingBox();
    assert(focused.width > box.width * 2);
    const element = await first.locator("iframe").elementHandle();
    for (const mode of ["scene", renderer]) {
      await select("渲染方式", mode);
      await page.waitForFunction(
        ({ mode, w }) =>
          document.querySelector("[data-renderer]").dataset.renderer === mode &&
          Math.abs(
            document.querySelector('[data-page="0"]').getBoundingClientRect()
              .width - w,
          ) < 1,
        { mode, w: focused.width },
        { timeout: 3000 },
      );
      assert(await element.evaluate((node) => node.isConnected));
      assert.equal(await frame.locator("#finish").innerText(), "Tangerine");
    }
    await click("抓手");
    await settled();
    await page.mouse.move(630, 360);
    await page.mouse.down();
    await settled();
    await page.mouse.move(700, 400, { steps: 5 });
    await page.mouse.up();
    await settled();
    await click("指针");
    const panned = await first.boundingBox();
    assert(
      Math.abs(panned.x - focused.x - 70) < 1 &&
        Math.abs(panned.y - focused.y - 40) < 1,
    );
    assert.equal(await pageTransform(), originalTransform);
    await click("适应全部");
    await title.dblclick();
  }
  await title.dblclick();
  await page.waitForFunction(
    (value) => document.querySelector(".lab-scale").innerText === value,
    initial,
  );
  assert.equal(await frame.locator("#finish").innerText(), "Tangerine");
  await first.locator(".lab-caption button").first().click();
  await page.locator('[data-page="3"] .lab-caption button').first().click();
  await click("并排对比 2/2");
  const other = await page.locator('[data-page="3"]').boundingBox();
  const left = await first.boundingBox();
  assert(Math.abs(left.y - other.y) < 1 && other.x > left.x + left.width);
  await click("重排");
  if (world) {
    await settled();
    const bounds = await title.boundingBox();
    await page.mouse.move(bounds.x + 24, bounds.y + 12);
    await page.mouse.down();
    await settled();
    await page.mouse.move(bounds.x - 26, bounds.y + 42, { steps: 4 });
    await page.mouse.up();
    await settled();
    const moved = await first.boundingBox();
    assert(
      Math.abs(moved.x - box.x + 50) < 1 && Math.abs(moved.y - box.y - 30) < 1,
    );
    await page.setViewportSize({ width: 1180, height: 780 });
    await page.waitForFunction(
      () =>
        document.querySelector('[data-page="0"]').getBoundingClientRect()
          .width < 490,
    );
    await click("重排");
    assert.equal(await frame.locator("#finish").innerText(), "Tangerine");
    await page.setViewportSize({ width: 1440, height: 900 });
  }
  console.log(
    "Browser",
    browser.version(),
    await page.evaluate(() => [innerWidth, innerHeight, devicePixelRatio]),
  );
  if (adaptive) {
    await select("运行策略", "adaptive");
    await select("内存压力", "normal");
    await select("网页数量", "12");
    const loaded = () =>
      page.waitForFunction(
        () =>
          document.querySelectorAll(".lab-surface[data-ready]").length === 12,
      );
    await loaded();
    await settled();
    // Protect a changed page and a separate comparison choice.
    const r = await first.boundingBox();
    await page.mouse.click(r.x + point[0] * r.width, r.y + point[1] * r.height);
    await frame.getByText("Tangerine").waitFor({ timeout: 3000 });
    const picked = page.locator('[data-page="1"]');
    await picked.locator(".lab-caption button").first().click();
    await page.locator('[data-page="11"] .lab-caption span').dblclick();
    await settled();
    const count = async () => page.locator(".lab-web").count();
    const visible = await page
      .locator('[data-visible="true"].lab-surface')
      .count();
    assert(visible < 8);
    assert.equal(await first.getAttribute("data-visible"), "false");
    assert.equal(await picked.getAttribute("data-visible"), "false");
    assert.equal(await count(), 12);
    const waitCount = (n) =>
      page.waitForFunction(
        (expected) => document.querySelectorAll(".lab-web").length === expected,
        n,
        { timeout: 4200 },
      );
    await select("内存压力", "warning");
    await waitCount(visible + 4);
    await select("内存压力", "critical");
    await waitCount(visible + 2);
    assert.equal(await picked.locator("iframe").count(), 1);
    assert.equal(await first.locator("iframe").count(), 1);
    await select("内存压力", "normal");
    await page.waitForTimeout(400);
    assert.equal(await count(), visible + 2);
    await click("适应全部");
    await loaded();
    assert.equal(await frame.locator("#finish").innerText(), "Tangerine");
    await page.route("**/__html-lab/pressure", (route) =>
      route.fulfill({ json: { level: null } }),
    );
    await select("内存压力", "system");
    await page.locator('[data-pressure="unknown"]').waitFor();
    await page.locator('[data-page="11"] .lab-caption span').dblclick();
    await waitCount(visible + 2);
    await select("运行策略", "all");
    await loaded();
    await click("适应全部");
    console.log(
      "Pressure changes, fallback, protected pages and recovery passed",
    );
  }
  console.log("Interaction checks passed");
  if (!process.argv.includes("--smoke")) {
    const mode = process.argv.includes("--motion") ? "2" : "mix";
    await page.reload();
    await select("样例类型", mode);
    for (const count of [4, 12, 30, 60, 100]) {
      await select("网页数量", count);
      await page.waitForFunction(
        (n) =>
          document.querySelectorAll(".lab-surface[data-ready]").length === n,
        count,
      );
      await click("性能测试");
      await page.locator(".reports").waitFor();
      console.log(await page.locator("tbody tr").first().innerText());
      await click("关闭记录");
    }
  }
  assert.deepEqual(errors, []);
} finally {
  await browser.close();
}
