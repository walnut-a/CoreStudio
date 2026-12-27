// Browser integration check after yarn build. Real renderer, preload and kernel.
// Only the native IPC boundary is simulated, with a private temporary project.
import assert from "node:assert/strict";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";
import { build } from "esbuild";
import { chromium } from "playwright";

const app = fileURLToPath(new URL("../", import.meta.url));
const dir = await fs.mkdtemp(path.join(os.tmpdir(), "artifact-workbench-"));
let browser, server, kernel;
try {
  const bundle = path.join(dir, "kernel.cjs");
  await build({
    stdin: {
      contents:
        'export * from "./kernel/kernel";export * from "./kernel/server";export * from "./electron/prepareCanvasFiles"',
      resolveDir: app,
    },
    platform: "node",
    format: "cjs",
    bundle: true,
    outfile: bundle,
  });
  const { CoreStudioKernel, startKernelServer, prepareCanvasFiles } =
    createRequire(import.meta.url)(bundle);
  kernel = new CoreStudioKernel({
    settingsDir: path.join(dir, "settings"),
    persistDebounceMs: 20,
  });
  server = await startKernelServer({
    kernel,
    sessionFilePath: path.join(dir, "session.json"),
    webDistDir: path.join(app, "dist"),
  });
  const first = path.join(dir, "交互验证.html"),
    second = path.join(dir, "布局验证.html");
  await fs.writeFile(
    first,
    `<!doctype html><meta charset="utf-8"><input value="ABC">
    <main style="height:120px;overflow:auto"><div style="height:600px">滚动</div></main>
    <script>window.identity=Math.random();localStorage.setItem('probe','ok')</script>`,
  );
  await fs.writeFile(
    second,
    '<!doctype html><meta charset="utf-8"><h1>布局验证</h1>',
  );
  const files = [first, second];
  let room;
  browser = await chromium.launch({ headless: true, channel: "chrome" });
  const page = await browser.newPage({
    viewport: { width: 1420, height: 940 },
  });
  page.setDefaultTimeout(8000);
  const errors = [];
  let updateSession;
  let update = {phase:"idle"};
  const release = {
    version:"1.2.0",size:136616097,
    summary:{"zh-CN":["精简画布工具栏，点击缩放比例即可开关小地图。","更新应用图标和安装界面。"],en:["Updated toolbar."]},
  };
  page.on("pageerror", (error) => errors.push(error.message));
  await page.exposeBinding(
    "nativeInvoke",
    async ({ frame }, method, ...args) => {
      assert.equal(frame, page.mainFrame());
      assert.equal(new URL(frame.url()).origin, new URL(server.baseUrl).origin);
      switch (method) {
        case "corestudio:get-bootstrap":
          return {
            kernelBaseUrl: server.baseUrl,
            kernelToken: server.kernelToken,
            platform: "darwin",
            runtimeLabel: "",
            appVersion: "1.1.83",
            updatesEnabled: true,
            updateSession,
            buildId: "test",
          };
        case "corestudio:update": {
          const [action] = args;
          if (action === "status") return update;
          if (action === "install") {
            assert.equal(update.phase, "ready");
            updateSession = await page.evaluate(async () => {
              const {port1,port2}=new MessageChannel();
              const pending=new Promise(resolve=>{port1.onmessage=e=>resolve(e.data);});
              window.dispatchIPC("corestudio:update-prepare",{ports:[port2]});
              return pending;
            });
          }
          update = {...release,phase:{check:"available",download:"ready",install:"installing"}[action]};
          await page.evaluate(state=>window.dispatchIPC("corestudio:update-state",{},state),update);
          return update;
        }
        case "corestudio:pick-directory":
          return path.join(dir, "project");
        case "corestudio:prepare-canvas-files": {
          const [project, roomId, command] = args;
          assert.equal(command, "pick");
          room = kernel.room(project);
          return prepareCanvasFiles(kernel, project, roomId, [files.shift()]);
        }
        default:
          throw Error(method);
      }
    },
  );
  const preload = await fs.readFile(
    path.join(app, "dist-electron/preload.js"),
    "utf8",
  );
  await page.addInitScript({
    content: `if(window===window.top){
    window.ipc=new Map();
    window.dispatchIPC=(name,...args)=>window.ipc.get(name)?.(...args);
    const module={}; const require=()=>({
      ipcRenderer:{
        on(name,listener){window.ipc.set(name,listener)},
        removeListener(name,listener){if(window.ipc.get(name)===listener)window.ipc.delete(name)},
        send(){},invoke:window.nativeInvoke
      },
      contextBridge:{exposeInMainWorld:(name,v)=>window[name]=v}
    });
    ${preload}
  }`,
  });
  await page.goto(server.baseUrl + "/index.html");
  const button = (name) => page.getByRole("button", { name, exact: true });
  const pick = async () => {
    await button("添加素材").click();
    await page.getByRole("menuitem", { name: "选择文件…" }).click();
  };
  await button("新建项目").first().click();
  const canvas = page.locator("canvas.interactive").first();
  await canvas.waitFor();
  const checkText = async (selector, size, weight) => {
    const elements = page.locator(selector);
    await elements.first().waitFor();
    const styles = await elements.evaluateAll((nodes) => nodes.map((el) => {
      const { defaultView, body } = el.ownerDocument;
      const { fontSize, fontWeight, fontFamily } = defaultView.getComputedStyle(el);
      const systemFont = defaultView.getComputedStyle(body).fontFamily;
      return [fontSize, fontWeight, fontFamily === systemFont];
    }));
    for (const style of styles) {
      assert.deepEqual(style, [size, weight, true], selector);
    }
  };
  await button("关联目录").click();
  await checkText(".v2-materials-empty button", "13px", "400");
  await checkText(".material-sources button", "12px", "500");
  await button("项目素材").click();
  await page.locator(".project-nav__settings").click();
  await page.getByRole("tab", { name: "AI 生图" }).click();
  await checkText(".generation-settings h4", "13px", "600");
  await button("添加服务").click();
  await page.getByRole("menuitem", { name: "Gemini" }).click();
  const key = page.getByPlaceholder("粘贴 API Key");
  await key.fill("sk-ai-v1-local-fixture");
  await button("测试连接").click();
  await page.getByText("这是 ZenMux 密钥，请切换到 ZenMux。").waitFor();
  await key.clear();
  assert.equal(await button("测试连接").isDisabled(), true);
  await button("取消").click();
  await page.getByRole("tab", { name: "关联目录" }).click();
  await button("管理常用目录…").click();
  await checkText(".v2-linked-root__name", "13px", "500");
  await page.getByRole("tab", { name: "Agent 接入" }).click();
  await checkText(".app-settings-content .v2-settings-row strong", "13px", "600");
  await checkText(".v2-inspector__section-head > span", "13px", "600");
  const copies = page.getByRole("button", { name: /^(复制地址|复制链接|复制 JSON)$/ });
  assert.equal(await copies.count(), 3);
  await checkText(".app-settings-content .image-board-button", "13px", "400");
  await page.getByRole("tab",{name:"关于"}).click();
  await button("检查更新").click();
  await button("下载更新").waitFor();
  if(process.env.CORESTUDIO_UPDATE_SCREENSHOT) await page.getByRole("dialog").screenshot({path:process.env.CORESTUDIO_UPDATE_SCREENSHOT});
  await page.keyboard.press("Escape");
  await page.locator(".project-nav__settings .project-nav__update-indicator").waitFor();
  await page.locator(".project-nav__settings").click();
  await button("下载更新").click();
  await button("重启并更新").click();
  await button("正在保存并重启…").waitFor();
  assert.equal(updateSession.tabs.length,1);
  assert.equal(updateSession.active,updateSession.tabs[0].path);
  update={phase:"current"};
  await page.reload();
  await canvas.waitFor();
  assert.equal(await page.locator(".project-nav__update-indicator").count(),0);
  console.log("PASS update settings, badge, save and resume");
  const toolbar = page.locator(".desktop-canvas-toolbar");
  const zoom = toolbar.getByTestId("zoom-menu-trigger");
  const minimap = page.getByTestId("zoom-menu-minimap");
  await zoom.waitFor();
  for (const action of ["undo", "redo"]) {
    assert.equal(await toolbar.getByTestId("button-" + action).count(), 0);
  }
  assert.equal(await toolbar.getByTestId("button-minimap").count(), 0);
  for (const enabled of [true, false]) {
    await zoom.click();
    await minimap.waitFor();
    assert.equal(await minimap.getAttribute("aria-checked"), String(!enabled));
    await minimap.click();
    await minimap.waitFor({ state: "hidden" });
    await toolbar.locator(".toolbar-map").waitFor({ state: enabled ? "visible" : "hidden" });
  }
  await pick();
  const inside = page.frameLocator("iframe.v2-html-card__frame[title*=交互]");
  const note = inside.locator("input");
  const identity = () => note.evaluate(() => window.identity);
  const before = await identity();
  assert.equal(typeof before, "number");
  // Wait for the host's fit animation as well as the field inside the page.
  await page
    .locator("iframe.v2-html-card__frame[title*=交互]")
    .click({ trial: true });
  await note.click();
  assert.ok(await note.evaluate((el) => el === document.activeElement));
  await page.keyboard.press("Backspace");
  assert.equal(await note.inputValue(), "AB");
  const scroll = inside.locator("main");
  await scroll.hover();
  // At the top, an outward stroke belongs to the canvas. The slight
  // reversal in the same stroke must not switch back to the inner scroller.
  const htmlFrame = page.locator("iframe.v2-html-card__frame[title*=交互]");
  const startY = (await htmlFrame.boundingBox()).y;
  const expectPan = async (distance) => {
    await page.waitForFunction(({ startY, distance }) => {
      const top = document.querySelector("iframe.v2-html-card__frame").getBoundingClientRect().top;
      return Math.abs(top - startY - distance) < 1;
    }, { startY, distance }, { timeout: 1500 });
  };
  await page.mouse.wheel(0, -32);
  await page.mouse.wheel(0, 8);
  await expectPan(24);
  assert.equal(await scroll.evaluate(node => node.scrollTop), 0);
  // Return via the blank canvas and start a fresh gesture inside the page.
  const bounds = await canvas.boundingBox();
  await page.mouse.move(bounds.x + 16, bounds.y + bounds.height / 2);
  await page.mouse.wheel(0, 24);
  await expectPan(0);
  await page.waitForTimeout(240);
  await scroll.hover();
  await page.mouse.wheel(0, 170);
  await scroll.evaluate(
    (node) =>
      new Promise((resolve, reject) => {
        if (node.scrollTop > 0) return resolve();
        node.addEventListener("scroll", resolve, { once: true });
        setTimeout(reject, 1500);
      }),
  );
  await expectPan(0);
  await scroll.evaluate(node => { node.scrollTop = node.scrollHeight; });
  await page.waitForTimeout(240);
  await page.mouse.wheel(0, 32);
  await expectPan(-32);
  await page.mouse.move(bounds.x + 16, bounds.y + bounds.height / 2);
  await page.mouse.wheel(0, -32);
  await expectPan(0);
  await page.keyboard.press("Escape");
  const label = page.locator(".canvas-file-hud__name[title*=交互]").first();
  await label.click();
  // Check the persisted scene as well as the live iframe. Undoing the first
  // nudge must leave the imported HTML and its in-page edits intact.
  const remaining = () =>
    room.data.scene.elements.filter((item) => !item.isDeleted);
  const { id, x: initialX } = remaining()[0];
  const checkPosition = async (expected) => {
    for (let i = 0; i < 40 && remaining()[0]?.x !== expected; i++)
      await page.waitForTimeout(50);
    assert.equal(remaining()[0]?.id, id);
    assert.equal(remaining()[0].x, expected);
    assert.equal(await identity(), before);
    assert.equal(await note.inputValue(), "AB");
  };
  await page.keyboard.press("ArrowRight");
  await checkPosition(initialX + 1);
  await page.keyboard.press("ControlOrMeta+z");
  await checkPosition(initialX);
  await page.keyboard.press("ControlOrMeta+Shift+z");
  await checkPosition(initialX + 1);
  await page.keyboard.press("ControlOrMeta+z");
  await checkPosition(initialX);
  await label.click();
  await button("网页宽度").click();
  await button("手机 390").click();
  await page.waitForFunction(
    () =>
      document.querySelector("iframe.v2-html-card__frame")?.offsetWidth === 390,
  );
  assert.equal(await identity(), before);
  assert.equal(await note.inputValue(), "AB");
  await button("全屏预览").click();
  const fullscreen = page.locator(".v2-html-card:popover-open");
  await fullscreen.waitFor();
  await note.click();
  await page.keyboard.press("Escape");
  await fullscreen.waitFor({ state: "detached" });
  assert.equal(await identity(), before);
  await label.click();
  await page.locator(".canvas-file-hud__bar .workspace-open").click();
  await page.frameLocator("iframe.v2-split-iframe").locator("input").waitFor();
  await page
    .getByRole("button", { name: /关闭.*交互验证/ })
    .last()
    .click();
  await pick();
  await page
    .frameLocator("iframe.v2-html-card__frame[title*=布局]")
    .locator("h1")
    .waitFor();
  const htmlMarks = async (scope) => {
    const marks = page.locator(scope + " .v2-thumb--html");
    await marks.nth(1).waitFor();
    return marks.evaluateAll((nodes) => nodes.map((node) => {
      const svg = node.querySelector('svg[aria-label="HTML"]');
      return node.style.getPropertyValue("--mark-color") + svg.outerHTML;
    }).sort());
  };
  const canvasMarks = await htmlMarks(".v2-materials-browser");
  assert.equal(new Set(canvasMarks).size, 2);
  await button("全部素材").click();
  assert.deepEqual(await htmlMarks(".cs-assets"), canvasMarks);
  for (const item of [first, second]) {
    await page
      .getByLabel("比较 " + path.basename(item))
      .evaluate((el) => el.click());
  }
  await checkText(".v2-materials-selection-bar button", "12px", "400");
  await button("并排比较").click();
  await page
    .frameLocator("iframe.cs-frame[title*=交互]")
    .locator("input")
    .waitFor();
  await page
    .frameLocator("iframe.cs-frame[title*=布局]")
    .locator("h1")
    .waitFor();
  await page.keyboard.press("Escape");
  await canvas.click({ position: { x: 24, y: 36 } });
  await page.keyboard.press("ControlOrMeta+a");
  await button("并排看").click();
  await button("退出并排看").click();
  assert.equal(await identity(), before);
  // Importing the second page can leave the first one outside the viewport.
  await canvas.click({ position: { x: 32, y: 36 } });
  await page.keyboard.press("Shift+Digit1");
  await label.click();
  await page.keyboard.press("Backspace");
  await note.waitFor({ state: "detached" });
  for (let i = 0; i < 40 && remaining().length !== 1; i++)
    await page.waitForTimeout(50);
  assert.equal(remaining().length, 1);
  // A failed preview must not affect editing or saving the canvas object.
  const address = "**/presentations/**";
  const moveLabel = page.locator(".canvas-file-hud__name[title*=布局]").first();
  const x = remaining()[0].x;
  await page.route(address, (route) =>
    route.fulfill({
      status: 403,
      json: { ok: false, error: { message: "denied" } },
    }),
  );
  await moveLabel.click();
  await button("重新运行").click();
  await page.getByText("无法加载演示", { exact: true }).waitFor();
  const box = await moveLabel.boundingBox();
  assert.ok(box);
  await page.mouse.move(box.x + 12, box.y + box.height / 2);
  await page.mouse.down();
  await page.mouse.move(box.x + 100, box.y + box.height / 2 + 34, { steps: 9 });
  await page.mouse.up();
  for (let i = 0; i < 40 && remaining()[0].x < x + 80; i++)
    await page.waitForTimeout(50);
  assert.ok(remaining()[0].x >= x + 80);
  await room.flush();
  await page.keyboard.press("ControlOrMeta+z");
  for (let i = 0; i < 40 && remaining()[0].x !== x; i++)
    await page.waitForTimeout(50);
  assert.equal(remaining()[0].x, x);
  await room.flush();
  await page.unroute(address);
  await moveLabel.click();
  await button("重新运行").click();
  await page
    .frameLocator("iframe.v2-html-card__frame[title*=布局]")
    .locator("h1")
    .waitFor();
  assert.deepEqual(errors, []);
  console.log(
    "PASS canvas, nudge, undo, redo, viewport, input, scroll, preview, split, library, compare, delete, fallback, retry",
  );
} finally {
  await browser?.close();
  await server?.stop();
  await kernel?.close();
  await fs.rm(dir, { recursive: true, force: true });
}
