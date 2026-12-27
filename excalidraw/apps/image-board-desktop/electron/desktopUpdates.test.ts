import { EventEmitter } from "node:events";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { expect, it, vi } from "vitest";
import manifest from "../../../../website/updates/stable.json";
import { registerDesktopUpdates } from "./desktopUpdates";

const host = vi.hoisted(() => ({
  handle: vi.fn(),
  quit: vi.fn(),
  install: vi.fn(),
  windows: vi.fn(),
  relaunch: vi.fn(),
  feed: vi.fn(),
  check: vi.fn(),
}));
vi.mock("electron", async () => {
  const { EventEmitter } = await import("node:events");
  return {
    ipcMain: { handle: host.handle },
    app: {
      getVersion: () => "1.0.0",
      quit: host.quit,
      relaunch: host.relaunch,
    },
    BrowserWindow: { getAllWindows: host.windows },
    autoUpdater: Object.assign(new EventEmitter(), {
      setFeedURL: host.feed,
      checkForUpdates: host.check,
      quitAndInstall: host.install,
    }),
    MessageChannelMain: class {
      port1 = Object.assign(new EventEmitter(), { start() {}, close() {} });
      port2 = { send: (data: unknown) => this.port1.emit("message", { data }) };
    },
  };
});
vi.mock("./macUpdate", async () => {
  const real = await vi.importActual<typeof import("./macUpdate")>(
    "./macUpdate",
  );
  return {
    ...real,
    stageMacUpdate: async (_release: unknown, dir: string) => {
      const zip = path.join(dir, "CoreStudio.zip");
      await fs.writeFile(zip, "fixture");
      return zip;
    },
  };
});

it("更新只接受主框架调用，所有窗口保存且退出清理成功后才交给原生安装器", async () => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), "cs-host-"));
  const renderer = "file:///app/index.html";
  const frame = { url: renderer };
  const event = { senderFrame: frame, sender: { mainFrame: frame } };
  const sessions = [
    { tabs: [], active: null, collapsed: false },
    { tabs: [{ path: "/canvas" }], active: "/canvas", collapsed: true },
  ];
  let veto = true;
  const windows = sessions.map((session, i) => ({
    isDestroyed: () => false,
    webContents: {
      getURL: () => renderer,
      send: vi.fn(),
      postMessage: (
        _topic: string,
        _data: unknown,
        [port]: { send: (value: unknown) => void }[],
      ) => port.send(i && veto ? null : session),
    },
  }));
  host.windows.mockReturnValue(windows);
  const old = process.getSystemVersion;
  process.getSystemVersion = () => "14.0";
  vi.useFakeTimers({
    toFake: ["setInterval", "setTimeout", "clearTimeout", "clearInterval"],
  });
  try {
    await fs.mkdir(path.join(root, "app-updates"));
    await fs.writeFile(
      path.join(root, "app-updates", "last-check"),
      JSON.stringify(manifest),
    );
    const updates = await registerDesktopUpdates(root, renderer);
    const run = host.handle.mock.calls[0][1];
    expect(() =>
      run({ ...event, senderFrame: { url: renderer } }, "install"),
    ).toThrow();
    expect((await run(event, "status")).phase).toBe("available");
    expect((await run(event, "download")).phase).toBe("ready");
    expect((await run(event, "install")).error).toBe("save");
    expect(host.quit).not.toHaveBeenCalled();
    veto = false;
    await run(event, "install");
    updates.cancel();
    expect(await updates.finish()).toBe(false);
    await run(event, "install");
    expect(host.install).not.toHaveBeenCalled();
    const { autoUpdater } = await import("electron");
    host.check.mockImplementation(() => {
      (autoUpdater as EventEmitter).emit("update-downloaded");
    });
    expect(await updates.finish()).toBe(true);
    expect(host.feed.mock.calls[0][0].url).toMatch(/^http:\/\/127\.0\.0\.1:/);
    expect(host.install).toHaveBeenCalledTimes(1);
    const next = await registerDesktopUpdates(root, renderer);
    expect(next.count).toBe(2);
    for (const [i, win] of windows.entries()) {
      next.assign(win as never);
      expect(next.session(win as never)).toEqual(sessions[i]);
    }
  } finally {
    vi.useRealTimers();
    process.getSystemVersion = old;
    await fs.rm(root, { recursive: true, force: true });
  }
});
