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
  shell,
  type MenuItemConstructorOptions,
} from "electron";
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
import { createElectronRenditionGenerator } from "./intakeDecoder";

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
  ipcMain.handle("corestudio:get-bootstrap", () => {
    if (!kernelServer) {
      throw new Error("CoreStudio Kernel is not running.");
    }
    return {
      kernelBaseUrl: kernelServer.baseUrl,
      kernelToken: kernelServer.kernelToken,
      runtimeMode: runtimeConfig.mode,
      runtimeLabel,
      buildId,
      appVersion: app.getVersion(),
      platform: process.platform,
    };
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

async function boot() {
  kernel = new CoreStudioKernel({
    settingsDir: runtimeConfig.settingsDirectory,
    renditionGenerator: createElectronRenditionGenerator(),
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
  registerNativeIpc();
  const win = await createMainWindow();
  if (isSmokeTest) {
    // Verify renderer loaded and local Kernel responded cleanly before signaling smoke-ready
    await win.webContents.executeJavaScript("document.readyState");
    const healthRes = await fetch(`${kernelServer.baseUrl}/api/health`);
    if (!healthRes.ok) {
      throw new Error(`Smoke test health check failed: HTTP ${healthRes.status}`);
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
    await kernelServer?.stop().catch((err) => console.error("[kernel:stop-failed]", err));
    await kernel?.close("app-closed").catch((err) => console.error("[kernel:close-failed]", err));
    await removeDesktopStartupIdentity(identityPath, process.pid).catch(() => {});
  })().finally(() => {
    cleanupFinished = true;
    app.quit();
  });
});

app.on("window-all-closed", () => {
  if (process.platform !== "darwin") {
    app.quit();
  }
});
