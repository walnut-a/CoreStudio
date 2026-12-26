import { useEffect, useState, type RefObject } from "react";

// Scope activity to the preview that owns the toolbar. Looking at one file
// should not reveal controls in every other split.
export function usePreviewControlsIdle(
  controls: RefObject<HTMLElement | null>,
  enabled: boolean,
  identity?: string,
) {
  const [idle, setIdle] = useState(false);
  useEffect(() => {
    const surface = controls.current?.closest<HTMLElement>(
      ".image-browse-detail, dialog, [role=dialog], .v2-split-pane",
    );
    if (!enabled || !surface) return;
    const win = surface.ownerDocument.defaultView!;
    let timer: number;
    let lastX = -100, lastY = -100;
    const wake = (event?: Event) => {
      if (event?.type === "pointermove") {
        const { clientX: x, clientY: y } = event as PointerEvent;
        if (Math.hypot(x - lastX, y - lastY) < 6) return;
        lastX = x; lastY = y;
        const box = surface.getBoundingClientRect();
        if (Math.min(x - box.left, box.right - x, y - box.top, box.bottom - y) > 90) return;
      }
      setIdle(false);
      win.clearTimeout(timer);
      timer = win.setTimeout(() => setIdle(true), 2000);
    };
    const events = ["pointermove", "pointerdown", "focusin", "keydown"];
    wake();
    for (const event of events) surface.addEventListener(event, wake, true);
    return () => {
      win.clearTimeout(timer);
      for (const event of events)
        surface.removeEventListener(event, wake, true);
    };
  }, [controls, enabled, identity]);
  return enabled && idle;
}
