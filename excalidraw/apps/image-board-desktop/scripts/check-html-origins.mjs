// Run against dev:html. A real browser is needed for the sandbox and storage checks.
import assert from "node:assert/strict";
import { chromium } from "playwright";

const lab = "http://127.0.0.1:5198/html-canvas-lab.html?renderer=smooth";
const browser = await chromium.launch({ channel: "chrome", headless: true });
try {
  const page = await browser.newPage({
    viewport: { width: 1440, height: 900 },
  });
  page.setDefaultTimeout(10000);
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));

  const frames = page.locator("iframe.lab-web");
  const ready = async (count) => {
    await page.waitForFunction(
      (n) => document.querySelectorAll(".lab-surface[data-ready]").length === n,
      count,
    );
  };
  await page.goto(lab);
  await ready(4);
  assert.equal(
    await page
      .frameLocator("iframe.lab-web")
      .first()
      .locator("body")
      .evaluate(() => {
        try {
          void window.localStorage;
          return false;
        } catch (e) {
          return e.name === "SecurityError";
        }
      }),
    true,
  );
  await page.goto(lab + "&origin=isolated");
  await ready(4);
  const urls = await frames.evaluateAll((nodes) =>
    nodes.map((f) => new URL(f.src).origin),
  );
  assert.equal(new Set(urls).size, 4);
  for (const url of urls) {
    assert.match(url, /^http:\/\/[a-z0-9-]+\.localhost:\d+$/);
    assert.notEqual(new URL(url).port, "5198");
  }
  assert.equal(
    (await page.request.get(urls[0] + "/@vite/client")).status(),
    404,
  );
  assert.equal(
    (await page.request.get(urls[0] + "/api/projects")).status(),
    404,
  );
  // Repeat the exact same document. Each mounted instance needs its own storage.
  await page.locator("input[type=file]").setInputFiles({
    name: "probe.html",
    mimeType: "text/html",
    buffer: Buffer.from(`<button onclick="this.textContent='ok'">probe</button>
    <script>document.body.dataset.visits=localStorage.visits=Number(localStorage.visits||0)+1</script>`),
  });
  await ready(1);
  await page.getByLabel("网页数量").selectOption("2");
  await ready(2);
  const frame = async (i) =>
    (await frames.nth(i).elementHandle()).contentFrame();
  const a = await frame(0),
    b = await frame(1);
  const read = () => [
    localStorage.visits,
    localStorage.test,
    sessionStorage.test,
    window.origin,
  ];
  const checks = await a.evaluate(async () => {
    const denied = (fn) => {
      try {
        fn();
        return false;
      } catch (e) {
        return e.name === "SecurityError";
      }
    };
    document.cookie =
      "labDomain=A; Domain=localhost; SameSite=None; Secure; Partitioned";
    document.cookie = "labHost=A; SameSite=None; Secure; Partitioned";
    localStorage.test = "A";
    sessionStorage.test = "session";
    await new Promise((resolve, reject) => {
      const req = indexedDB.open("lab-test", 1);
      req.onupgradeneeded = () => req.result.createObjectStore("data");
      req.onsuccess = () => {
        req.result.close();
        resolve();
      };
      req.onerror = () => reject(req.error);
    });
    return {
      parent: denied(() => parent.document),
      sibling: denied(() => parent.frames[1].document),
      parentStorage: denied(() => parent.localStorage),
      network: await fetch("http://127.0.0.1:5198/__html-lab/pressure", {
        mode: "no-cors",
      }).then(
        () => false,
        () => true,
      ),
      popup: window.open("about:blank") === null,
      db: (await indexedDB.databases()).some((db) => db.name === "lab-test"),
    };
  });
  assert.deepEqual(checks, {
    parent: true,
    sibling: true,
    parentStorage: true,
    network: true,
    popup: true,
    db: true,
  });
  assert.equal(
    await a.evaluate(() => document.cookie.includes("labHost=A")),
    true,
  );
  assert.equal(await b.evaluate(() => document.cookie), "");
  const first = await a.evaluate(read),
    second = await b.evaluate(read);
  assert.notEqual(first[3], second[3]);
  assert.deepEqual(second.slice(0, 3), ["1", undefined, undefined]);
  assert.equal(
    await b.evaluate(async () => (await indexedDB.databases()).length),
    0,
  );
  assert.equal(await page.evaluate(() => localStorage.test), undefined);
  await a.evaluate(() => location.reload());
  await a.locator('body[data-visits="2"]').waitFor();
  assert.deepEqual(await a.evaluate(read), ["2", "A", "session", first[3]]);
  // Locate the click in the scaled canvas, not the unscaled OOPIF viewport.
  const box = await frames.first().boundingBox();
  const point = await a
    .getByRole("button", { name: "probe" })
    .evaluate((el) => {
      const r = el.getBoundingClientRect();
      return [
        (r.x + r.width / 2) / innerWidth,
        (r.y + r.height / 2) / innerHeight,
      ];
    });
  await page.mouse.click(
    box.x + point[0] * box.width,
    box.y + point[1] * box.height,
  );
  await a.getByText("ok").waitFor();
  await page.locator('[data-page="0"] .lab-caption span').dblclick();
  await page.getByLabel("放大", { exact: true }).click();
  await page.getByLabel("放大", { exact: true }).click();
  await page.waitForFunction(
    () => document.querySelectorAll(".lab-web").length === 1,
  );
  await page.getByLabel("适应全部").click();
  await ready(2);
  assert.deepEqual(await (await frame(1)).evaluate(read), [
    "2",
    undefined,
    undefined,
    second[3],
  ]);
  assert.deepEqual(errors, []);
  console.log(
    browser.version(),
    "PASS",
    checks,
    "storage separation, reload, click",
  );
} finally {
  await browser.close();
}
