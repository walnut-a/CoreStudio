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

const owners = new WeakMap<
  BrowserWindow,
  {
    id: number;
    restore: boolean;
    bounds: Electron.Rectangle;
    stopPointer?: () => void;
  }
>();
export const hasFullscreenPresentation = (window: BrowserWindow) =>
  owners.has(window);

// The project is a WebContentsView inside the shell. The shell owns the native
// window geometry, while the renderer promotes the existing card to its top layer.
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
    const restore =
      !window.isFullScreen() &&
      !(process.platform === "darwin" && window.isSimpleFullScreen());
    owners.set(window, {
      id: sender.id,
      restore,
      bounds: window.getBounds(),
      stopPointer: readCursor && trackDockPointer(window, sender, readCursor),
    });
    if (!restore) return;
  } else {
    if (current?.id !== sender.id) return;
    current.stopPointer?.();
    owners.delete(window);
    if (!current.restore) return true;
  }
  if (process.platform === "darwin") {
    window.setSimpleFullScreen(enabled);
    // Simple fullscreen can restore the initial requested window size even
    // when macOS had already constrained it to a smaller display.
    if (!enabled && current) window.setBounds(current.bounds);
  } else window.setFullScreen(enabled);
  return true;
}

const focusRetries = new WeakMap<
  BrowserWindow,
  ReturnType<typeof setTimeout>
>();

export function focusPresentationWindow(
  window: BrowserWindow,
  owner: WebContents,
  exitTo?: "popout",
) {
  clearTimeout(focusRetries.get(window));
  focusRetries.delete(window);
  if (exitTo === "popout" || window.isDestroyed() || owner.isDestroyed())
    return;
  window.focus();
  owner.focus();
  // Simple fullscreen on macOS sometimes moves focus back to the shell.
  focusRetries.set(
    window,
    setTimeout(() => {
      focusRetries.delete(window);
      if (window.isDestroyed() || owner.isDestroyed()) return;
      if (
        !owner.isFocused() &&
        (!window.isFocused() || window.webContents.isFocused())
      ) {
        window.focus();
        owner.focus();
      }
    }, 60),
  );
}
