import fs from "node:fs/promises";
import path from "node:path";
import { pathToFileURL } from "node:url";
import {
  app,
  BrowserWindow,
  clipboard,
  dialog,
  ipcMain,
  Menu,
  MessageChannelMain,
  shell,
  type MenuItemConstructorOptions,
} from "electron";
import type { RenderRequest, RenderResult } from "./preload";
import { CoreStudioKernel } from "../kernel/kernel";
import { startKernelServer, type RunningKernelServer } from "../kernel/server";
import { resolveDesktopRuntimeConfig } from "./desktopRuntimeConfig";
import {
  removeDesktopStartupIdentity,
  resolveDesktopInstanceKind,
  resolveMainProcessGroupId,
  writeDesktopStartupIdentity,
  type DesktopStartupIdentity,
} from "./desktopStartupIdentity";
import { pathsFromText } from "./canvasTransfer";
import { ALLOWED_HTML_EXTS, ALLOWED_MARKDOWN_EXTS, IMAGE_MIME_BY_EXT } from "../kernel/fsSafe";
import { prepareCanvasFiles } from "./prepareCanvasFiles";
import { decodeExternalImage } from "./externalImageDecoder";
import { createElectronRenditionGenerator } from "./intakeDecoder";

import { registerDesktopUpdates } from "./desktopUpdates";

let updates: Awaited<ReturnType<typeof registerDesktopUpdates>> | undefined;
const bundledAppName = app.getName();
const runtimeConfig = resolveDesktopRuntimeConfig({
  bundledAppName,
  isPackaged: app.isPackaged,
  userDataPath: app.getPath("userData"),
  env: process.env,
});

if (app.getName() !== runtimeConfig.appName) {
  app.setName(runtimeConfig.appName);
}

const instanceKind = resolveDesktopInstanceKind({
  runtimeMode: runtimeConfig.mode,
  isPackaged: app.isPackaged,
});
const runtimeLabel =
  instanceKind === "source-dev"
    ? "SOURCE DEV"
    : instanceKind === "packaged-preview"
    ? "PACKAGED PREVIEW"
    : instanceKind === "qa"
    ? "QA"
    : "";
const buildId = process.env.CORESTUDIO_BUILD_ID?.trim() || app.getVersion();
const gitCommit = process.env.CORESTUDIO_GIT_COMMIT?.trim() || "unknown";
const gitDirty = process.env.CORESTUDIO_GIT_DIRTY === "1";
const windowTitle =
  process.env.CORESTUDIO_WINDOW_TITLE?.trim() || runtimeConfig.appName;
const identityPath =
  process.env.CORESTUDIO_RUNTIME_IDENTITY_FILE?.trim() ||
  path.join(runtimeConfig.settingsDirectory, "runtime-identity.json");
const debugPort = process.env.CORESTUDIO_DEBUG_PORT
  ? Number(process.env.CORESTUDIO_DEBUG_PORT)
  : null;

const appRoot = app.getAppPath();
const rendererDevUrl = process.env.ELECTRON_RENDERER_URL?.trim() || null;
const webDistDir = path.join(appRoot, "dist");
const packagedIndexPath = path.join(webDistDir, "index.html");
const preloadPath = path.join(__dirname, "preload.js");

let kernel: CoreStudioKernel | null = null;
let kernelServer: RunningKernelServer | null = null;
let cleanupStarted = false;
let cleanupFinished = false;

function broadcastMenuAction(action: string) {
  const target = BrowserWindow.getFocusedWindow() ?? BrowserWindow.getAllWindows()[0];
  target?.webContents.send("corestudio:menu-action", action);
}

function installApplicationMenu() {
  const isMac = process.platform === "darwin";
  const template: MenuItemConstructorOptions[] = [
    ...(isMac
      ? [
          {
            label: app.name,
            submenu: [
              { role: "about" as const },
              { type: "separator" as const },
              { role: "hide" as const },
              { role: "hideOthers" as const },
              { role: "unhide" as const },
              { type: "separator" as const },
              { role: "quit" as const },
            ],
          },
        ]
      : []),
    {
      label: "File",
      submenu: [
        {
          label: "Open Project Folder…",
          accelerator: "CmdOrCtrl+O",
          click: () => broadcastMenuAction("open-project"),
        },
        {
          label: "New Project…",
          accelerator: "CmdOrCtrl+Shift+N",
          click: () => broadcastMenuAction("new-project"),
        },
        {
          label: "New Window",
          accelerator: "CmdOrCtrl+N",
          click: () => {
            void createMainWindow();
          },
        },
        { type: "separator" },
        isMac ? { role: "close" } : { role: "quit" },
      ],
    },
    {
      label: "Edit",
      submenu: [
        { role: "undo" },
        { role: "redo" },
        { type: "separator" },
        { role: "cut" },
        { role: "copy" },
        { role: "paste" },
        { role: "selectAll" },
      ],
    },
    {
      label: "View",
      submenu: [
        { role: "reload" },
        { role: "forceReload" },
        { role: "toggleDevTools" },
        { type: "separator" },
        { role: "togglefullscreen" },
      ],
    },
    {
      label: "Window",
      submenu: [{ role: "minimize" }, { role: "zoom" }],
    },
  ];
  Menu.setApplicationMenu(Menu.buildFromTemplate(template));
}

const isSmokeTest = process.env.CORESTUDIO_SMOKE_TEST === "1";

// A dirty renderer vetoes beforeunload until its last scene patch is durable.
const closing = new WeakSet<BrowserWindow>();
let quitting = false;
app.on("before-quit", () => { quitting = true; });

async function createMainWindow(): Promise<BrowserWindow> {
  const win = new BrowserWindow({
    width: 1440,
    height: 920,
    minWidth: 880,
    minHeight: 600,
    show: !isSmokeTest,
    title: windowTitle,
    backgroundColor: "#f7f8fa",
    ...(process.platform === "darwin"
      ? { titleBarStyle: "hiddenInset" as const, trafficLightPosition: { x: 14, y: 14 } }
      : {}),
    webPreferences: {
      preload: preloadPath,
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  });

  updates?.assign(win);
  win.on("close", () => { closing.add(win); });
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (url.startsWith("https://") || url.startsWith("http://127.0.0.1:")) {
      void shell.openExternal(url);
    }
    return { action: "deny" };
  });

  if (rendererDevUrl) {
    await win.loadURL(rendererDevUrl);
  } else {
    await win.loadFile(packagedIndexPath);
  }
  return win;
}

function registerNativeIpc() {
  ipcMain.on("corestudio:finish-close", (event, saved: boolean) => {
    const win = BrowserWindow.fromWebContents(event.sender);
    if (!win || !closing.delete(win)) return;
    if (!saved) { quitting = false; updates?.cancel(); }
    else if (quitting) app.quit();
    else win.close();
  });
  ipcMain.handle("corestudio:get-bootstrap", (event) => {
    const win = BrowserWindow.fromWebContents(event.sender);
    if (!kernelServer) {
      throw new Error("CoreStudio Kernel is not running.");
    }
    return {
      updatesEnabled: !!updates,
      updateSession: win && updates && event.senderFrame === event.sender.mainFrame &&
        event.senderFrame.url === pathToFileURL(packagedIndexPath).href ? updates.session(win) : undefined,
      kernelBaseUrl: kernelServer.baseUrl,
      kernelToken: kernelServer.kernelToken,
      runtimeMode: runtimeConfig.mode,
      runtimeLabel,
      buildId,
      appVersion: app.getVersion(),
      platform: process.platform,
    };
  });

  ipcMain.handle("corestudio:save-recovery", async (event, id: string, roomId: string, scene) => {
    const win = BrowserWindow.fromWebContents(event.sender);
    if (!win || !kernel) throw new Error("项目窗口已关闭。");
    const result = await dialog.showOpenDialog(win, {
      title: "选择恢复副本的存放位置", properties: ["openDirectory", "createDirectory"],
    });
    if (result.canceled || !result.filePaths[0]) return null;
    return kernel.saveRecoveryCopy(id, roomId, scene, result.filePaths[0]);
  });

  ipcMain.handle("corestudio:prepare-canvas-files", async (event, projectId: string, roomId: string, files: string[] | "pick" | "paste") => {
    const frame = event.senderFrame;
    const renderer = new URL(rendererDevUrl || pathToFileURL(packagedIndexPath).href);
    if (!kernel || !frame || frame !== event.sender.mainFrame || frame.url !== renderer.href) {
      throw new Error("请在桌面端画布中添加文件。");
    }
    if (files === "pick" || files === "paste") {
      const win = BrowserWindow.fromWebContents(event.sender);
      if (!win?.isFocused()) return { items: [] };
      if (files === "pick") {
        const extensions = [...ALLOWED_HTML_EXTS, ...ALLOWED_MARKDOWN_EXTS, ...Object.keys(IMAGE_MIME_BY_EXT)];
        const result = await dialog.showOpenDialog(win, {
          properties: ["openFile", "multiSelections"],
          filters: [{ name: "CoreStudio", extensions: extensions.map(ext => ext.slice(1)) }],
        });
        if (result.canceled || !result.filePaths.length) return { items: [] };
        files = result.filePaths;
      } else {
        const paths = pathsFromText(await clipboard.readText());
        if (!paths) return { items: [], error: "请先复制本地文件地址或完整路径。" };
        files = paths;
      }
    }
    return prepareCanvasFiles(kernel, projectId, roomId, files);
  });

  ipcMain.handle("corestudio:pick-directory", async (event, title?: string) => {
    const win = BrowserWindow.fromWebContents(event.sender);
    const opts = {
      title: title || "选择文件夹",
      properties: ["openDirectory" as const, "createDirectory" as const],
    };
    const res = win
      ? await dialog.showOpenDialog(win, opts)
      : await dialog.showOpenDialog(opts);
    return res.canceled ? null : res.filePaths[0] ?? null;
  });

  ipcMain.handle(
    "corestudio:pick-files",
    async (
      event,
      options?: {
        title?: string;
        filters?: Array<{ name: string; extensions: string[] }>;
        multi?: boolean;
      },
    ) => {
      const win = BrowserWindow.fromWebContents(event.sender);
      const opts = {
        title: options?.title || "选择文件",
        filters: options?.filters,
        properties: options?.multi
          ? (["openFile", "multiSelections"] as ("openFile" | "multiSelections")[])
          : (["openFile"] as "openFile"[]),
      };
      const res = win
        ? await dialog.showOpenDialog(win, opts)
        : await dialog.showOpenDialog(opts);
      return res.canceled ? [] : res.filePaths;
    },
  );

  ipcMain.handle(
    "corestudio:save-file",
    async (
      event,
      options: {
        defaultName: string;
        data: Uint8Array;
        filters?: Array<{ name: string; extensions: string[] }>;
      },
    ) => {
      const win = BrowserWindow.fromWebContents(event.sender);
      const opts = {
        defaultPath: options.defaultName,
        filters: options.filters,
      };
      const res = win
        ? await dialog.showSaveDialog(win, opts)
        : await dialog.showSaveDialog(opts);
      if (res.canceled || !res.filePath) return null;
      await fs.writeFile(res.filePath, Buffer.from(options.data));
      return res.filePath;
    },
  );

  ipcMain.handle("corestudio:reveal-in-finder", async (_event, targetPath: string) => {
    if (typeof targetPath === "string" && path.isAbsolute(targetPath)) {
      shell.showItemInFolder(targetPath);
    }
  });

  ipcMain.handle("corestudio:open-external", async (_event, url: string) => {
    if (
      typeof url === "string" &&
      (url.startsWith("https://") || url.startsWith("http://127.0.0.1:"))
    ) {
      await shell.openExternal(url);
    }
  });

  ipcMain.handle("corestudio:copy-text", async (_event, text: string) => {
    if (typeof text === "string") clipboard.writeText(text);
  });

  ipcMain.handle("corestudio:new-window", async () => {
    await createMainWindow();
  });
}

// Borrow the existing renderer for font measurement and canvas export only.
async function requestRender(request: RenderRequest): Promise<RenderResult> {
  const win = BrowserWindow.getAllWindows().find((w) =>
    !closing.has(w) && !w.webContents.isLoadingMainFrame() && !w.webContents.isCrashed(),
  );
  if (!win) throw new Error("请先打开 CoreStudio 窗口。");
  const { port1, port2 } = new MessageChannelMain();
  return new Promise<RenderResult>((resolve, reject) => {
    const timer = setTimeout(() => {
      port1.close();
      reject(new Error("画布渲染超时。"));
    }, 20000);
    port1.once("message", ({ data }) => {
      if (data.error) reject(new Error(data.error));
      else resolve(data.result);
      port1.close();
    });
    port1.on("close", () => {
      clearTimeout(timer);
      reject(new Error("渲染窗口已关闭。"));
    });
    port1.start();
    win.webContents.postMessage("corestudio:render", request, [port2]);
  });
}

async function boot() {
  kernel = new CoreStudioKernel({
    settingsDir: runtimeConfig.settingsDirectory,
    renditionGenerator: createElectronRenditionGenerator(),
    decodeExternalImage,
    convertDiagram: async (source) => {
      const result = await requestRender({ type: "diagram", source });
      if (!Array.isArray(result)) throw new Error("图形转换失败。");
      return result;
    },
    renderPreviewPng: async (source) => {
      const result = await requestRender({ type: "preview", source });
      if (Array.isArray(result)) throw new Error("预览失败。");
      const png = Buffer.from(result);
      return { png, width: png.readUInt32BE(16), height: png.readUInt32BE(20) };
    },
  });
  kernelServer = await startKernelServer({
    kernel,
    port: runtimeConfig.bridgePort,
    sessionFilePath: runtimeConfig.sessionPath,
    webDistDir,
  });
  console.log(`[agent:bridge-started] ${kernelServer.baseUrl}`);

  const identity: DesktopStartupIdentity = {
    schemaVersion: 1,
    instanceKind,
    runtimeLabel,
    runtimeMode: runtimeConfig.mode,
    appName: runtimeConfig.appName,
    appPath: appRoot,
    executable: process.execPath,
    userData: app.getPath("userData"),
    windowTitle,
    bridgePort: kernelServer.port,
    sessionPath: runtimeConfig.sessionPath,
    settingsDirectory: runtimeConfig.settingsDirectory,
    rendererUrl: rendererDevUrl || pathToFileURL(packagedIndexPath).toString(),
    debugPort,
    identityPath,
    mainPid: process.pid,
    mainPgid: resolveMainProcessGroupId(process.pid),
    gitCommit,
    gitDirty,
    appVersion: app.getVersion(),
    buildId,
  };
  await writeDesktopStartupIdentity(identity);
  console.log(`[corestudio:runtime-identity] ${JSON.stringify(identity)}`);

  installApplicationMenu();
  if (runtimeConfig.mode === "production" && app.isPackaged && !isSmokeTest &&
      process.platform === "darwin" && process.arch === "arm64" && !rendererDevUrl) {
    updates = await registerDesktopUpdates(runtimeConfig.settingsDirectory, pathToFileURL(packagedIndexPath).href)
      .catch(error => { console.error("[update:init]", error); return undefined; });
  }
  registerNativeIpc();
  const win = await createMainWindow();
  for (let i = 1; i < (updates?.count ?? 0); i++) await createMainWindow();
  if (isSmokeTest) {
    const waitForView = (target: BrowserWindow, selector: string) =>
      target.webContents.executeJavaScript(`new Promise((resolve, reject) => {
        const deadline = performance.now() + 8000;
        function check() {
          const view = document.querySelector(${JSON.stringify(selector)});
          if (view?.clientWidth && view.clientHeight > innerHeight / 2) resolve(true);
          else if (performance.now() >= deadline) reject(new Error("View did not render"));
          else setTimeout(check, 50);
        }
        check();
      })`);
    await waitForView(win, ".image-board-app--home");
    const healthRes = await fetch(`${kernelServer.baseUrl}/api/health`);
    if (!healthRes.ok) {
      throw new Error(`Smoke test health check failed: HTTP ${healthRes.status}`);
    }
    if (runtimeConfig.mode === "qa") {
      // Use the isolated packaged smoke directory and the same IPC as MCP.
      const room = await kernel.rooms.createAndOpen(path.join(kernel.settingsDir, "board-smoke"));
      await kernel.delivery.writeDiagram(room, {
        elements: [{ type: "rectangle", x: 0, y: 0, width: 160, height: 80, label: { text: "OK" } }],
      });
      const { elements } = room.data.scene;
      const preview = await kernel.renderPreviewPng?.({ projectId: room.projectId, elements, maxDimension: 320 });
      if (!elements.some(el => el.type === "text") || !preview?.width || !preview.height) {
        throw new Error("Packaged diagram or PNG renderer failed");
      }
      // No desktop preload. The embedded board must load its JS, CSS and room over HTTP.
      const board = new BrowserWindow({ show: false, webPreferences: { sandbox: true } });
      try {
        await board.loadURL(kernelServer.getBoardUrl(room.projectId));
        await waitForView(board, "canvas.interactive");
      } finally {
        board.destroy();
      }
    }
    console.log("[corestudio:smoke-ready]");
    app.quit();
  }
}

const singleLock = app.requestSingleInstanceLock();
if (!singleLock) {
  app.quit();
} else {
  app.on("second-instance", () => {
    if (cleanupStarted || quitting) return;
    const win = BrowserWindow.getAllWindows()[0];
    if (win) {
      if (win.isMinimized()) win.restore();
      win.focus();
    } else {
      void createMainWindow();
    }
  });

  void app.whenReady().then(() => {
    void boot().catch((error) => {
      console.error("[desktop:boot-failed]", error);
      app.exit(1);
    });

    app.on("activate", () => {
      if (cleanupStarted || quitting) return;
      if (BrowserWindow.getAllWindows().length === 0) {
        void createMainWindow();
      }
    });
  });
}

app.on("will-quit", (event) => {
  if (cleanupFinished) return;
  event.preventDefault();
  if (cleanupStarted) return;
  cleanupStarted = true;

  void (async () => {
    try {
      await kernel?.close("app-closed");
    } catch (err) {
      updates?.cancel();
      cleanupStarted = false;
      quitting = false;
      dialog.showErrorBox("项目未保存，已暂停退出", err instanceof Error ? err.message : String(err));
      if (!BrowserWindow.getAllWindows().length) await createMainWindow();
      return;
    }
    await kernelServer?.stop().catch((err) => console.error("[kernel:stop-failed]", err));
    await removeDesktopStartupIdentity(identityPath, process.pid).catch(() => {});
    cleanupFinished = true;
    if (!(await updates?.finish())) app.quit();
  })().catch(err => console.error("[kernel:quit-failed]", err));
});

app.on("window-all-closed", () => {
  if (process.platform !== "darwin") {
    app.quit();
  }
});
