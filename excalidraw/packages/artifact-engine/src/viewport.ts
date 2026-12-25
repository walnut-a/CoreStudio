import type { Viewport } from "./contracts";

// Observe layout size only. A transformed ancestor (e.g. camera zoom) does
// not change contentRect or the document's CSS viewport.
export function applyViewport(frame: HTMLIFrameElement, box: HTMLElement, viewport: Viewport) {
  const style = frame.style;
  style.width =
    style.height =
    style.transform =
    style.transformOrigin =
    style.aspectRatio =
    style.maxHeight =
      "";
  if (viewport.mode === "slides") {
    style.aspectRatio = "16 / 9";
    style.maxHeight = "100%";
    style.height = "auto";
  }
  if (viewport.mode !== "fixed") return;
  const width = viewport.width;
  style.width = width + "px";
  style.transformOrigin = "top center";
  const resize = (available: number) => {
    if (available <= 0) return;
    const scale = Math.min(1, available / width);
    style.transform = "scale(" + scale + ")";
    style.height = 100 / scale + "%";
  };
  const observer = new frame.ownerDocument.defaultView!.ResizeObserver(([entry]) =>
    resize(entry.contentRect.width),
  );
  observer.observe(box);
  return () => observer.disconnect();
}
