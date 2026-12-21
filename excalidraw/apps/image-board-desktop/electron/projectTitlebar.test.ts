import { EventEmitter } from "node:events";
import type { View, WebContents } from "electron";
import { expect, it, vi } from "vitest";

import { IPC_CHANNELS } from "../src/shared/desktopBridgeTypes";
import {
  projectLayerBounds,
  projectNavigationBounds,
} from "../src/shared/projectNavigationLayout";
import { trackProjectTitlebar } from "./projectTitlebar";

it("reports the actual layer offset on load, animation, settings and reload", () => {
  const expanded = projectNavigationBounds(1438, 864, false, false);
  let bounds = expanded;
  const layer = Object.assign(new EventEmitter(), { getBounds: () => bounds });
  const send = vi.fn();
  const contents = Object.assign(new EventEmitter(), { send });
  trackProjectTitlebar(
    layer as unknown as View,
    contents as unknown as WebContents,
  );
  const move = (next: typeof bounds) => {
    bounds = next;
    layer.emit("bounds-changed");
  };

  move(expanded);
  contents.emit("dom-ready");
  move({ ...expanded, height: 900 });
  move(projectLayerBounds(expanded, true));
  contents.emit("did-navigate");
  move(expanded);
  move(projectNavigationBounds(1438, 864, false, true));
  contents.emit("dom-ready");
  move(expanded);
  move({ ...expanded, x: 40, width: 1398 });
  move(projectNavigationBounds(1438, 864, true, false));
  contents.emit("render-process-gone");
  move(expanded);
  contents.emit("destroyed");
  expect(layer.listenerCount("bounds-changed")).toBe(0);
  expect(send.mock.calls).toEqual(
    [216, 0, 0, 216, 40, 0].map((x) => [IPC_CHANNELS.projectViewLeft, x]),
  );
});

it("does not send titlebar offsets after the webContents is destroyed", () => {
  const expanded = projectNavigationBounds(1438, 864, false, false);
  const layer = Object.assign(new EventEmitter(), { getBounds: () => expanded });
  const send = vi.fn();
  let destroyed = false;
  const contents = Object.assign(new EventEmitter(), {
    send,
    isDestroyed: () => destroyed,
  });
  trackProjectTitlebar(
    layer as unknown as View,
    contents as unknown as WebContents,
  );
  destroyed = true;
  contents.emit("dom-ready");
  layer.emit("bounds-changed");
  expect(send).not.toHaveBeenCalled();
});
