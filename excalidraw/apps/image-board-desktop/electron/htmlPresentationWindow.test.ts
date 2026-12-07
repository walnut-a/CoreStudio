import type { BrowserWindow, WebContents } from "electron";
import { expect, it, vi } from "vitest";
import {
  focusPresentationWindow,
  hasFullscreenPresentation,
  setPresentationFullscreen,
} from "./htmlPresentationWindow";

it.runIf(process.platform === "darwin")(
  "returns a presentation to the actual pre-fullscreen Mac window bounds",
  () => {
    const original = { x: 0, y: 33, width: 1470, height: 923 };
    let bounds = original;
    const window = {
      isDestroyed: () => false,
      isFullScreen: () => false,
      isSimpleFullScreen: () => false,
      getBounds: () => bounds,
      setSimpleFullScreen: vi.fn((enabled: boolean) => {
        bounds = enabled
          ? { ...original, y: 0, height: 956 }
          : { ...original, width: 1600 };
      }),
      setBounds: (next: Electron.Rectangle) => {
        bounds = next;
      },
    } as unknown as BrowserWindow;
    const owner = { id: 1 } as WebContents;
    setPresentationFullscreen(window, owner, true);
    setPresentationFullscreen(window, owner, true);
    setPresentationFullscreen(window, { id: 2 } as WebContents, false);
    expect(hasFullscreenPresentation(window)).toBe(true);
    setPresentationFullscreen(window, owner, false);
    expect(bounds).toEqual(original);
    expect(hasFullscreenPresentation(window)).toBe(false);
    expect(window.setSimpleFullScreen).toHaveBeenCalledTimes(2);
  },
);

it("cancels the delayed canvas focus retry on popout and preserves ordinary exits", () => {
  const window = {
    focus: vi.fn(),
    isDestroyed: () => false,
    isFocused: () => false,
  } as unknown as BrowserWindow;
  const owner = {
    focus: vi.fn(),
    isDestroyed: () => false,
    isFocused: () => false,
  } as unknown as WebContents;
  vi.useFakeTimers();
  try {
    focusPresentationWindow(window, owner);
    focusPresentationWindow(window, owner, "popout");
    vi.advanceTimersByTime(100);
    expect(window.focus).toHaveBeenCalledOnce();
    expect(owner.focus).toHaveBeenCalledOnce();
    focusPresentationWindow(window, owner);
    expect(owner.focus).toHaveBeenCalledTimes(2);
  } finally {
    vi.useRealTimers();
  }
});
