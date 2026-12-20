import type { BrowserWindow, WebContents } from "electron";
import { IPC_CHANNELS } from "../src/shared/desktopBridgeTypes";

// A native HTML sibling can receive macOS mouse tracking instead of the
// project view. Report positions only near the dock, without sending input
// to either view or changing the guest's keyboard focus.
function trackDockPointer(
  window: BrowserWindow,
  owner: WebContents,
  readCursor: () => Electron.Point | null,
) {
  let last: Electron.Point | null = null;
  const timer = setInterval(() => {
    if (window.isDestroyed() || owner.isDestroyed()) {
      clearInterval(timer);
      return;
    }
    const cursor = window.isFocused() ? readCursor() : null;
    let next: Electron.Point | null = null;
    if (cursor) {
      const bounds = window.getContentBounds();
      const x = cursor.x - bounds.x;
      const y = cursor.y - bounds.y;
      const zoom = owner.getZoomFactor();
      if (
        x >= 0 &&
        x < bounds.width &&
        y >= bounds.height - 100 * zoom &&
        y < bounds.height
      )
        next = { x: x / zoom, y: y / zoom };
    }
    if (next?.x === last?.x && next?.y === last?.y) return;
    last = next;
    owner.send(IPC_CHANNELS.presentationPointer, next);
  }, 32);
  return () => clearInterval(timer);
}

// hiddenInset overlays the traffic lights on the project. Reserve their row
// only while they are visible, including toggles during a running presentation.
function trackTitlebar(window: BrowserWindow, owner: WebContents) {
  if (process.platform !== "darwin") return;
  const sync = () => {
    if (!window.isDestroyed() && !owner.isDestroyed())
      owner.send(IPC_CHANNELS.presentationTitlebar, !window.isFullScreen());
  };
  sync();
  window.on("enter-full-screen", sync);
  window.on("leave-full-screen", sync);
  return () => {
    window.off("enter-full-screen", sync);
    window.off("leave-full-screen", sync);
  };
}

const owners = new WeakMap<
  BrowserWindow,
  { id: number; stopPointer?: () => void; stopTitlebar?: () => void }
>();
export const hasFullscreenPresentation = (window: BrowserWindow) =>
  owners.has(window);

// Only the project view expands. Native fullscreen and window geometry belong
// to the user, including changes made while a presentation is open.
export function setPresentationFullscreen(
  window: BrowserWindow,
  sender: WebContents,
  enabled: boolean,
  readCursor?: () => Electron.Point | null,
) {
  const current = owners.get(window);
  if (window.isDestroyed()) return;
  if (enabled) {
    if (current?.id === sender.id) return;
    if (current) throw new Error("另一个项目正在全屏演示");
    owners.set(window, {
      id: sender.id,
      stopTitlebar: trackTitlebar(window, sender),
      stopPointer: readCursor && trackDockPointer(window, sender, readCursor),
    });
  } else {
    if (current?.id !== sender.id) return;
    current.stopPointer?.();
    current.stopTitlebar?.();
    owners.delete(window);
  }
  return true;
}

export function focusPresentationWindow(
  window: BrowserWindow,
  owner: WebContents,
  exitTo?: "popout",
) {
  if (exitTo === "popout" || window.isDestroyed() || owner.isDestroyed())
    return;
  window.focus();
  owner.focus();
}
