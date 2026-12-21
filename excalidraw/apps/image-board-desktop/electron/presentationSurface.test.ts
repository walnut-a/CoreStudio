import { EventEmitter } from "node:events";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import type { WebContents, View } from "electron";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import {
  controlSurface,
  readPresentationCover,
  registerPresentationParent,
  updatePresentationAccess,
} from "./presentationSurface";
import { presentationAccess } from "./project/presentationPermissions";

const { close, load, capture } = vi.hoisted(() => ({
  close: vi.fn(),
  load: vi.fn(async () => {}),
  capture: vi.fn(),
}));
vi.mock("./htmlPresentationProtocol", () => ({
  bindPresentationDiagnostics: vi.fn(),
  isPresentationTicket: () => true,
}));
vi.mock("./desktopNavigation", () => ({ guardDesktopNavigation: vi.fn() }));
vi.mock("electron", async () => {
  const { EventEmitter } = await import("node:events");
  class Window extends EventEmitter {
    contentView = { addChildView() {} };
    getContentSize() {
      return [800, 600];
    }
    isDestroyed() {
      return false;
    }
    destroy() {
      this.emit("closed");
    }
    show() {}
    focus() {}
  }
  class View {
    children: unknown[] = [];
    addChildView(view: unknown) {
      this.children.push(view);
    }
    removeChildView() {}
    setBounds() {}
  }
  class Guest {
    webContents = Object.assign(new EventEmitter(), {
      destroyed: false,
      isDestroyed() {
        return this.destroyed;
      },
      close() {
        this.destroyed = true;
        close();
      },
      loadURL: load,
      capturePage: capture,
      isFocused: () => false,
      insertCSS: vi.fn(async () => "key"),
      removeInsertedCSS: vi.fn(async () => {}),
      executeJavaScriptInIsolatedWorld: async () => "",
      setZoomFactor() {},
      focus() {},
    });
    setBackgroundColor() {}
    setBorderRadius = vi.fn();
    setBounds = vi.fn();
    setVisible() {}
  }
  return { BaseWindow: Window, WebContentsView: Guest, View };
});

const asset = "demo-00000000-0000-0000-0000-000000000001.html";
let project: string, profile: string, owner: WebContents;
const parent = {
  children: [] as View[],
  addChildView: vi.fn((child: View, index?: number) => {
    parent.children = parent.children.filter((view) => view !== child);
    parent.children.splice(index ?? parent.children.length, 0, child);
  }),
  removeChildView: vi.fn((child: View) => {
    parent.children = parent.children.filter((view) => view !== child);
  }),
};
const open = () =>
  controlSurface(owner, project, profile, "ticket", { type: "popout", asset });
beforeEach(async () => {
  vi.clearAllMocks();
  parent.children = [];
  project = await fs.mkdtemp(path.join(os.tmpdir(), "popout-"));
  profile = path.join(project, "profile");
  await fs.mkdir(path.join(project, "assets"));
  await fs.writeFile(path.join(project, "assets", asset), "original");
  owner = Object.assign(new EventEmitter(), {
    id: 1,
    isDestroyed: () => false,
    send: vi.fn(),
    focus: vi.fn(),
  }) as unknown as WebContents;
  registerPresentationParent(owner, parent as unknown as View);
});
afterEach(async () => {
  owner.emit("destroyed");
  vi.restoreAllMocks();
  await fs.rm(project, { recursive: true, force: true });
});

it("lets the slide handle plain and modified arrows and routes Escape only to its project and URL", async () => {
  await controlSurface(owner, project, profile, "live-pane", {
    type: "start",
    asset,
  });
  const clip = parent.children[0] as unknown as {
    children: { webContents: EventEmitter }[];
  };
  const guest = clip.children[0].webContents;
  const event = { preventDefault: vi.fn() };
  guest.emit("before-input-event", event, {
    type: "keyDown",
    key: "ArrowRight",
  });
  guest.emit("before-input-event", event, {
    type: "keyDown",
    key: "ArrowLeft",
    meta: true,
  });
  guest.emit("before-input-event", event, {
    type: "keyDown",
    key: "ArrowRight",
    control: true,
  });
  expect(event.preventDefault).not.toHaveBeenCalled();
  expect(owner.focus).not.toHaveBeenCalled();
  guest.emit("before-input-event", event, { type: "keyDown", key: "Escape" });
  expect(event.preventDefault).toHaveBeenCalledOnce();
  expect(owner.focus).toHaveBeenCalledOnce();
  expect(owner.send).toHaveBeenCalledWith(expect.anything(), {
    type: "escape",
    url: "live-pane",
  });
  await controlSurface(owner, project, profile, "live-pane", { type: "stop" });
  guest.emit("before-input-event", event, { type: "keyDown", key: "Escape" });
  expect(event.preventDefault).toHaveBeenCalledOnce();
});

it("only acknowledges an HTML guest that finished loading and still belongs to this project view", async () => {
  let resolve!: () => void;
  load.mockImplementationOnce(
    () =>
      new Promise<void>((done) => {
        resolve = done;
      }),
  );
  await controlSurface(owner, project, profile, "slow", {
    type: "start",
    asset,
  });
  expect(owner.send).not.toHaveBeenCalledWith(expect.anything(), {
    type: "ready",
    url: "slow",
  });
  await controlSurface(owner, project, profile, "slow", { type: "stop" });
  resolve();
  await controlSurface(owner, project, profile, "new", {
    type: "start",
    asset,
  });
  await vi.waitFor(() =>
    expect(owner.send).toHaveBeenCalledWith(expect.anything(), {
      type: "ready",
      url: "new",
    }),
  );
  expect(owner.send).not.toHaveBeenCalledWith(expect.anything(), {
    type: "ready",
    url: "slow",
  });
});

it.each(["direct", "promoted"])(
  "retires a %s popout only on a matching permission change",
  async (mode) => {
    await presentationAccess(profile, project, asset, {
      permission: "network",
      enabled: true,
    });
    if (mode === "promoted")
      await controlSurface(owner, project, profile, "ticket", {
        type: "start",
        asset,
      });
    await open();
    await vi.waitFor(() => expect(load).toHaveBeenCalledOnce());
    await updatePresentationAccess(profile, project, asset);
    const other = "other-" + asset;
    await fs.writeFile(path.join(project, "assets", other), "other");
    await updatePresentationAccess(profile, project, other, {
      permission: "network",
      enabled: true,
    });
    expect(close).not.toHaveBeenCalled();
    await open();
    expect(load).toHaveBeenCalledOnce();
    await updatePresentationAccess(profile, project, asset, {
      permission: "network",
      enabled: false,
    });
    expect(close).toHaveBeenCalledOnce();
    expect((await presentationAccess(profile, project, asset)).network).toBe(
      false,
    );
    await open();
    await vi.waitFor(() => expect(load).toHaveBeenCalledTimes(2));
  },
);

it.each([true, false])(
  "only caches a popout frame for its loaded revision (changed=%s)",
  async (changed) => {
    let captureFrame: (() => Promise<void>) | undefined;
    const schedule = globalThis.setTimeout;
    vi.spyOn(globalThis, "setTimeout").mockImplementation(((
      fn: () => Promise<void>,
      ms: number,
      ...args: unknown[]
    ) => {
      if (ms === 450) {
        captureFrame = fn;
        return 0;
      }
      return schedule(fn, ms, ...args);
    }) as typeof setTimeout);
    const frame = {
      isEmpty: () => false,
      resize: () => frame,
      getSize: () => ({ width: 500 }),
      toBitmap: () => Buffer.from([0, 0, 0, 255, 255, 0, 0, 255]),
      toDataURL: () => "data:image/png;base64,AA==",
    };
    capture.mockImplementation(async () => {
      if (changed)
        await fs.writeFile(path.join(project, "assets", asset), "replacement");
      return frame;
    });
    await open();
    await vi.waitFor(() => expect(captureFrame).toBeDefined());
    await captureFrame!();
    expect(capture).toHaveBeenCalledOnce();
    expect(await readPresentationCover(project, asset, profile)).toBe(
      changed ? "" : frame.toDataURL(),
    );
  },
);

it("floats one project dock above a pair of native HTML panes and removes it on exit", async () => {
  const dock = { x: 230, y: 528, width: 340, height: 44 };
  const bitmap = {
    isEmpty: () => false,
    toDataURL: () => "data:image/png;base64,abc",
  };
  const relay = vi.fn();
  const readDock = vi.fn(async () => bitmap);
  Object.assign(owner, {
    capturePage: readDock,
    sendInputEvent: relay,
  });
  const layout = {
    type: "layout" as const,
    y: 0,
    width: 400,
    height: 600,
    zoom: 0.5,
    interactive: true,
  };
  for (const [url, x] of [
    ["left", 0],
    ["right", 400],
  ] as const) {
    await controlSurface(owner, project, profile, url, {
      type: "start",
      asset,
    });
    await controlSurface(owner, project, profile, url, { ...layout, x, dock });
  }
  await vi.waitFor(() => expect(readDock).toHaveBeenCalledWith(dock));
  await vi.waitFor(() => expect(parent.children).toHaveLength(3));
  const layer = parent.children.at(-1)! as Electron.WebContentsView;
  expect(layer.setBounds).toHaveBeenCalledWith(dock);
  expect(layer.setBorderRadius).toHaveBeenCalledWith(12);
  expect(layer.webContents.insertCSS).toHaveBeenCalled();
  (layer.webContents as EventEmitter).emit(
    "before-mouse-event",
    { preventDefault: vi.fn() },
    { type: "mouseDown", x: 18, y: 12, button: "left" },
  );
  expect(relay).toHaveBeenCalledWith(
    expect.objectContaining({ type: "mouseDown", x: 248, y: 540 }),
  );
  // The hint must float outside the controls without expanding mouse capture.
  const dockHint = { x: 259, y: 490, width: 112, height: 28 };
  await controlSurface(owner, project, profile, "left", {
    ...layout,
    x: 0,
    dock,
    dockHint,
  });
  await vi.waitFor(() => expect(parent.children).toHaveLength(4));
  expect(readDock).toHaveBeenCalledWith(dockHint);
  const hint = parent.children.at(-1)! as Electron.WebContentsView;
  expect(hint.setBounds).toHaveBeenCalledWith(dockHint);
  expect(hint.webContents.insertCSS).toHaveBeenCalled();
  expect(hint.setBorderRadius).toHaveBeenCalledWith(6);
  expect(layer.setBounds).toHaveBeenLastCalledWith(dock);
  await controlSurface(owner, project, profile, "left", {
    ...layout,
    x: 0,
    dock,
  });
  expect(parent.children).not.toContain(hint);
  // A native snapshot temporarily sends the pane behind the project.
  capture.mockResolvedValueOnce({
    ...bitmap,
    getSize: () => ({ width: 800, height: 1200 }),
  });
  await controlSurface(owner, project, profile, "right", { type: "capture" });
  expect(capture).toHaveBeenCalledOnce();
  expect(parent.children.at(-1)).toBe(layer);
  await controlSurface(owner, project, profile, "left", { type: "stop" });
  expect(layer.webContents.isDestroyed()).toBe(false);
  await controlSurface(owner, project, profile, "right", { ...layout, x: 400 });
  expect(parent.removeChildView).toHaveBeenCalledWith(layer);
  await controlSurface(owner, project, profile, "right", { type: "stop" });
  expect(layer.webContents.isDestroyed()).toBe(true);
  expect(hint.webContents.isDestroyed()).toBe(true);
});

it("stops mounted presentation surfaces on owner reload or crash", async () => {
  await controlSurface(owner, project, profile, "reload-pane", {
    type: "start",
    asset,
  });
  expect(parent.children).toHaveLength(1);
  owner.emit("did-navigate");
  expect(parent.children).toHaveLength(0);

  await controlSurface(owner, project, profile, "crash-pane", {
    type: "start",
    asset,
  });
  expect(parent.children).toHaveLength(1);
  owner.emit("render-process-gone");
  expect(parent.children).toHaveLength(0);
});
