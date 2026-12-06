import type { BrowserWindow, WebContents } from "electron";

const owners = new WeakMap<
  BrowserWindow,
  { id: number; restore: boolean; bounds: Electron.Rectangle }
>();
export const hasFullscreenPresentation = (window: BrowserWindow) =>
  owners.has(window);

// The project is a WebContentsView inside the shell. The shell owns the native
// window geometry, while the renderer promotes the existing card to its top layer.
export function setPresentationFullscreen(
  window: BrowserWindow,
  sender: WebContents,
  enabled: boolean,
) {
  const current = owners.get(window);
  if (window.isDestroyed()) return;
  if (enabled) {
    if (current?.id === sender.id) return;
    if (current) throw new Error("另一个项目正在全屏演示");
    const restore =
      !window.isFullScreen() &&
      !(process.platform === "darwin" && window.isSimpleFullScreen());
    owners.set(window, { id: sender.id, restore, bounds: window.getBounds() });
    if (!restore) return;
  } else {
    if (current?.id !== sender.id) return;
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
