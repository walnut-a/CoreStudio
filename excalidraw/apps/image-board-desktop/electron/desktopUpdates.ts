import {
  app,
  autoUpdater,
  BrowserWindow,
  ipcMain,
  MessageChannelMain,
} from "electron";
import fs from "node:fs/promises";
import path from "node:path";
import { AppUpdates, fetchRelease, parseRelease } from "./appUpdate";
import { stageMacUpdate, withLocalFeed } from "./macUpdate";
import type { UpdateSession } from "../src/shared/appUpdate";

function prepareWindow(win: BrowserWindow): Promise<UpdateSession | null> {
  const { port1, port2 } = new MessageChannelMain();
  return new Promise((resolve) => {
    function finish(session: UpdateSession | null) {
      clearTimeout(timeout);
      port1.close();
      resolve(session);
    }
    const timeout = setTimeout(() => finish(null), 30000);
    port1.once("message", ({ data }) => finish(data));
    port1.start();
    win.webContents.postMessage("corestudio:update-prepare", null, [port2]);
  });
}

function handoff(url: string) {
  return new Promise<void>((resolve, reject) => {
    const timeout = setTimeout(() => fail(new Error("Update timeout")), 120000);
    function clear() {
      clearTimeout(timeout);
      autoUpdater.off("error", fail);
      autoUpdater.off("update-not-available", missing);
      autoUpdater.off("update-downloaded", ready);
    }
    function fail(err: Error) {
      clear();
      reject(err);
    }
    function missing() {
      fail(new Error("Release unavailable"));
    }
    function ready() {
      clear();
      resolve();
    }
    autoUpdater.once("error", fail);
    autoUpdater.once("update-not-available", missing);
    autoUpdater.once("update-downloaded", ready);
    try {
      autoUpdater.setFeedURL({ url });
      autoUpdater.checkForUpdates();
    } catch (err) {
      fail(err as Error);
    }
  });
}

export async function registerDesktopUpdates(
  settingsDir: string,
  renderer: string,
) {
  const dir = path.join(settingsDir, "app-updates");
  await fs.mkdir(dir, { recursive: true, mode: 0o700 });
  // Only unlink our own staging files. Never recursively remove a mounted image.
  async function clean(staging: string) {
    for (const file of ["download.part", "CoreStudio.dmg", "CoreStudio.zip"])
      await fs.unlink(path.join(staging, file)).catch(() => {});
    await fs.rmdir(path.join(staging, "volume")).catch(() => {});
    await fs.rmdir(staging).catch(() => {});
  }
  for (const entry of await fs.readdir(dir, { withFileTypes: true })) {
    if (entry.isDirectory() && /^stage-[a-zA-Z0-9]{6}$/.test(entry.name))
      await clean(path.join(dir, entry.name));
  }
  const resume = path.join(dir, "resume.json");
  const last = path.join(dir, "last-check");
  const windows = () =>
    BrowserWindow.getAllWindows().filter(
      (w) => w.webContents.getURL() === renderer,
    );
  const saved = new WeakMap<BrowserWindow, UpdateSession>();
  let recovery: UpdateSession[] = [];
  let failed = false;
  try {
    const data = JSON.parse(await fs.readFile(resume, "utf8"));
    if (
      Array.isArray(data.windows) &&
      data.windows.every(
        (w: UpdateSession) =>
          Array.isArray(w?.tabs) &&
          w.tabs.every(
            (t) => typeof t?.path === "string" && path.isAbsolute(t.path),
          ),
      )
    ) {
      recovery = data.windows;
      failed = data.version !== app.getVersion();
    }
    await fs.unlink(resume);
  } catch {
    /* Normal launch has no update session. */
  }

  let zip: string | undefined;
  let pending: string | undefined;
  const service = new AppUpdates(app.getVersion(), process.getSystemVersion(), {
    async load() {
      const release = await fetchRelease();
      await fs
        .writeFile(
          last,
          JSON.stringify({ schemaVersion: 1, channel: "stable", ...release }),
          { mode: 0o600 },
        )
        .catch(() => {});
      return release;
    },
    notify(state) {
      for (const win of windows())
        win.webContents.send("corestudio:update-state", state);
    },
    async prepare(release, progress) {
      const staging = await fs.mkdtemp(path.join(dir, "stage-"));
      try {
        zip = await stageMacUpdate(release, staging, progress);
      } catch (error) {
        await clean(staging);
        console.warn("[update:prepare]", error);
        throw error;
      }
    },
    async restart(version) {
      if (
        !zip ||
        process.execPath.includes("/AppTranslocation/") ||
        process.execPath.startsWith("/Volumes/")
      )
        throw new Error("Move CoreStudio to Applications");
      const all = windows();
      if (!all.length || all.length !== BrowserWindow.getAllWindows().length)
        return false;
      const sessions = await Promise.all(all.map(prepareWindow));
      if (
        sessions.includes(null) ||
        all.some((w) => w.isDestroyed()) ||
        all.length !== BrowserWindow.getAllWindows().length
      )
        return false;
      const tmp = resume + ".tmp";
      await fs.writeFile(tmp, JSON.stringify({ version, windows: sessions }), {
        mode: 0o600,
      });
      await fs.rename(tmp, resume);
      pending = version;
      app.quit();
      return true;
    },
  });

  ipcMain.handle("corestudio:update", (event, action) => {
    if (
      !event.senderFrame ||
      event.senderFrame !== event.sender.mainFrame ||
      event.senderFrame.url !== renderer
    )
      throw new Error("Invalid update request");
    return service.run(action);
  });

  if (failed) service.state = { phase: "idle", error: "install" };
  const interval = 6 * 60 * 60 * 1000;
  const check = () => void service.run("check", true);
  if (!failed) {
    try {
      const age = Date.now() - (await fs.stat(last)).mtimeMs;
      if (age < 0 || age >= interval) throw new Error("Expired");
      service.accept(parseRelease(JSON.parse(await fs.readFile(last, "utf8"))));
    } catch {
      setTimeout(check, 5000).unref();
    }
  }
  setInterval(check, interval).unref();
  return {
    count: recovery.length,
    assign(win: BrowserWindow) {
      const session = recovery.shift();
      if (session) saved.set(win, session);
    },
    session(win: BrowserWindow) {
      return saved.get(win);
    },
    cancel() {
      if (!pending) return;
      pending = undefined;
      void fs.unlink(resume).catch(() => {});
      service.cancelRestart();
    },
    async finish() {
      if (!pending || !zip) return false;
      function fallback(error: Error) {
        console.error("[update:install]", error);
        app.relaunch();
        app.quit();
      }
      try {
        await withLocalFeed(zip, pending, handoff);
        autoUpdater.once("error", fallback);
        autoUpdater.quitAndInstall();
      } catch (error) {
        fallback(error as Error);
      }
      return true;
    },
  };
}
