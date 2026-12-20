import { useEffect, useState, type RefObject } from "react";

// Scope activity to the preview that owns the toolbar. Looking at one file
// should not reveal controls in every other split.
export function usePreviewControlsIdle(
  controls: RefObject<HTMLElement | null>,
  enabled: boolean,
) {
  const [idle, setIdle] = useState(false);
  useEffect(() => {
    const surface = controls.current?.closest<HTMLElement>(
      ".image-browse-detail, dialog",
    );
    if (!enabled || !surface) return;
    const win = surface.ownerDocument.defaultView!;
    let timer: number;
    const wake = () => {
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
  }, [controls, enabled]);
  return enabled && idle;
}
