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

it("tracks the native cursor while the HTML guest owns focus and stops on exit", () => {
  vi.useFakeTimers();
  const window = {
    isDestroyed: () => false,
    isFullScreen: () => true,
    getBounds: () => ({ x: -1200, y: 40, width: 1200, height: 800 }),
    getContentBounds: () => ({ x: -1200, y: 40, width: 1200, height: 800 }),
    isFocused: vi.fn(() => true),
  } as unknown as BrowserWindow;
  const owner = {
    id: 1,
    isDestroyed: () => false,
    isFocused: () => false,
    getZoomFactor: () => 1,
    send: vi.fn(),
    focus: vi.fn(),
    sendInputEvent: vi.fn(),
  } as unknown as WebContents;
  const read = vi.fn(() => ({ x: -300, y: 810 }));
  try {
    setPresentationFullscreen(window, owner, true, read);
    setPresentationFullscreen(window, owner, true, read);
    vi.advanceTimersByTime(150);
    expect(owner.send).toHaveBeenCalledOnce();
    expect(owner.send).toHaveBeenLastCalledWith(
      "image-board:presentation-pointer",
      { x: 900, y: 770 },
    );
    read.mockReturnValue({ x: -300, y: 410 });
    vi.advanceTimersByTime(80);
    expect(owner.send).toHaveBeenLastCalledWith(
      "image-board:presentation-pointer",
      null,
    );
    read.mockReturnValue({ x: -300, y: 810 });
    vi.advanceTimersByTime(80);
    vi.mocked(window.isFocused).mockReturnValue(false);
    vi.advanceTimersByTime(80);
    expect(owner.send).toHaveBeenCalledTimes(4);
    expect(owner.send).toHaveBeenLastCalledWith(
      "image-board:presentation-pointer",
      null,
    );
    expect(owner.focus).not.toHaveBeenCalled();
    expect(owner.sendInputEvent).not.toHaveBeenCalled();
    setPresentationFullscreen(window, owner, false);
    read.mockClear();
    vi.advanceTimersByTime(100);
    expect(read).not.toHaveBeenCalled();
  } finally {
    vi.useRealTimers();
  }
});
