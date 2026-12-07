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
    addChildView() {}
    removeChildView() {}
    setBounds() {}
  }
  class Guest {
    webContents = {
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
      on() {},
      executeJavaScriptInIsolatedWorld: async () => "",
      setZoomFactor() {},
      focus() {},
    };
    setBackgroundColor() {}
    setBounds() {}
    setVisible() {}
  }
  return { BaseWindow: Window, WebContentsView: Guest, View };
});

const asset = "demo-00000000-0000-0000-0000-000000000001.html";
let project: string, profile: string, owner: WebContents;
const open = () =>
  controlSurface(owner, project, profile, "ticket", { type: "popout", asset });
beforeEach(async () => {
  vi.clearAllMocks();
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
  registerPresentationParent(owner, {
    addChildView() {},
    removeChildView() {},
  } as unknown as View);
});
afterEach(async () => {
  owner.emit("destroyed");
  vi.restoreAllMocks();
  await fs.rm(project, { recursive: true, force: true });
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
