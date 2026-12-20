import { EventEmitter } from "node:events";
import type { BrowserWindow, WebContents } from "electron";
import { expect, it, vi } from "vitest";
import {
  focusPresentationWindow,
  hasFullscreenPresentation,
  setPresentationFullscreen,
} from "./htmlPresentationWindow";

it.each([false, true])(
  "fills the app without changing the user's window (system fullscreen initially %s)",
  (initialFullscreen) => {
    let fullscreen = initialFullscreen;
    const native = new EventEmitter();
    const window = Object.assign(native, {
      isDestroyed: () => false,
      isFullScreen: () => fullscreen,
      isSimpleFullScreen: () => false,
      getBounds: () => ({ x: 50, y: 90, width: 1250, height: 790 }),
      setSimpleFullScreen: vi.fn(),
      setFullScreen: vi.fn(),
      setBounds: vi.fn(),
    }) as unknown as BrowserWindow;
    const send = vi.fn();
    const owner = {
      id: 1,
      send,
      isDestroyed: () => false,
    } as unknown as WebContents;
    const other = { id: 2 } as WebContents;
    expect(setPresentationFullscreen(window, owner, true)).toBe(true);
    setPresentationFullscreen(window, owner, true);
    expect(() => setPresentationFullscreen(window, other, true)).toThrow(
      "另一个项目正在全屏演示",
    );
    setPresentationFullscreen(window, other, false);
    expect(hasFullscreenPresentation(window)).toBe(true);
    if (process.platform === "darwin") {
      expect(send).toHaveBeenCalledExactlyOnceWith(
        "image-board:presentation-titlebar",
        !initialFullscreen,
      );
    }
    // The green window button remains independent while the deck is open.
    fullscreen = !initialFullscreen;
    native.emit(fullscreen ? "enter-full-screen" : "leave-full-screen");
    if (process.platform === "darwin") {
      expect(send).toHaveBeenLastCalledWith(
        "image-board:presentation-titlebar",
        !fullscreen,
      );
    }
    expect(setPresentationFullscreen(window, owner, false)).toBe(true);
    expect(hasFullscreenPresentation(window)).toBe(false);
    expect(native.listenerCount("enter-full-screen")).toBe(0);
    expect(native.listenerCount("leave-full-screen")).toBe(0);
    expect(window.setSimpleFullScreen).not.toHaveBeenCalled();
    expect(window.setFullScreen).not.toHaveBeenCalled();
    expect(window.setBounds).not.toHaveBeenCalled();
  },
);

it("returns focus once without stealing focus from a popout or another window", () => {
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
    vi.advanceTimersByTime(100);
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
  const window = Object.assign(new EventEmitter(), {
    isDestroyed: () => false,
    isFullScreen: () => true,
    getBounds: () => ({ x: -1200, y: 40, width: 1200, height: 800 }),
    getContentBounds: () => ({ x: -1200, y: 40, width: 1200, height: 800 }),
    isFocused: vi.fn(() => true),
  }) as unknown as BrowserWindow;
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
    vi.mocked(owner.send).mockClear();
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
