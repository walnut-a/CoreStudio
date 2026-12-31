const easing = "cubic-bezier(.22,.68,.24,1)";

function layer(stage: HTMLElement, image: HTMLImageElement) {
  const slide = stage.ownerDocument.createElement("div");
  slide.className = "cs-gallery-outgoing";
  slide.ariaHidden = "true";
  const frame = stage.ownerDocument.createElement("div");
  frame.className = "cs-gallery-old-frame";
  if (image.naturalHeight)
    frame.style.setProperty("--old-aspect", String(image.naturalWidth / image.naturalHeight));
  frame.append(image);
  slide.append(frame);
  stage.prepend(slide);
  return slide;
}

// Run before the new tint is painted. Keep the photograph itself fully opaque.
function fadeTint(detail: HTMLElement) {
  const tint = detail.querySelector<HTMLCanvasElement>(".cs-gallery-backdrop canvas");
  if (!tint) return;
  const sample = tint.ownerDocument.createElement("canvas");
  sample.width = tint.width;
  sample.height = tint.height;
  sample.getContext("2d")?.drawImage(tint, 0, 0);
  tint.after(sample);
  const fade = sample.animate([{ opacity: 1 }, { opacity: 0 }], {
    duration: 320,
    easing: "ease-out",
    fill: "forwards",
  });
  fade.onfinish = () => sample.remove();
  return () => sample.remove();
}

export function pageOffset(detail: HTMLElement) {
  const image = detail.querySelector<HTMLElement>(".image-browse-detail__image");
  return image ? parseFloat(image.ownerDocument.defaultView!.getComputedStyle(image).translate) || 0 : 0;
}

export function animateGalleryPage(
  detail: HTMLElement,
  previous: HTMLImageElement,
  direction: number,
  offset = 0,
) {
  const incoming = detail.querySelector<HTMLElement>(".image-browse-detail__image");
  const stage = incoming?.parentElement;
  const win = detail.ownerDocument.defaultView;
  if (!incoming?.animate || !stage || !win || win.matchMedia("(prefers-reduced-motion: reduce)").matches)
    return;
  const clearTint = fadeTint(detail);
  if (!direction) return clearTint;

  // Reuse the decoded node: its object URL may already have been revoked.
  const outgoing = layer(stage, previous);
  const viewport = incoming.querySelector<HTMLElement>(".image-browse-original__viewport");
  if (viewport)
    (outgoing.firstElementChild as HTMLElement).style.transform = win.getComputedStyle(viewport).transform;
  const distance = detail.clientWidth * direction;
  const start = distance + offset;
  const duration = Math.max(110, Math.min(225, 225 * Math.abs(start / distance)));
  const timing = { id: "gallery-page", duration, easing };
  const enter = incoming.animate([{ translate: start + "px" }, { translate: "0px" }], timing);
  const leave = outgoing.animate([{ translate: offset + "px" }, { translate: -distance + "px" }], {
    ...timing,
    fill: "forwards",
  });
  leave.onfinish = () => outgoing.remove();
  return () => {
    enter.cancel();
    leave.cancel();
    outgoing.remove();
    clearTint?.();
  };
}

// One listener per open viewer. A new flick can start before the previous
// momentum stream has gone quiet. It never owns or moves a photo layer.
export function bindGallerySwipe(detail: HTMLElement, advance: (delta: number) => void) {
  const win = detail.ownerDocument.defaultView!;
  let distance = 0;
  let last = 0;
  let lastTime = -Infinity;
  let fired = false;
  let lowestSpeed = Infinity;
  function wheel(event: WheelEvent) {
    if (
      event.ctrlKey ||
      event.metaKey ||
      Math.abs(event.deltaX) <= Math.abs(event.deltaY) * 1.5 ||
      (event.target as Element).closest(".viewer-image-info, [role=toolbar]")
    )
      return;
    event.stopPropagation();
    event.preventDefault();
    if (detail.querySelector('.image-browse-detail__image[data-zoomed="true"]')) return;

    const now = win.performance.now();
    const dx = event.deltaX * (event.deltaMode === 1 ? 16 : 1);
    // Compare against the trough, since a second gesture may accelerate gradually.
    const newFlick = fired && lowestSpeed <= 12 && Math.abs(dx) >= Math.max(16, lowestSpeed * 2);
    if (now - lastTime >= 95 || dx * last < 0 || newFlick) {
      distance = 0;
      fired = false;
      lowestSpeed = Infinity;
    }
    lastTime = now;
    last = dx;
    if (fired) {
      lowestSpeed = Math.min(lowestSpeed, Math.abs(dx));
      return;
    }
    distance += dx;
    if (Math.abs(distance) >= 64) {
      fired = true;
      advance(Math.sign(distance));
    }
  }
  detail.addEventListener("wheel", wheel, { capture: true, passive: false });
  return () => detail.removeEventListener("wheel", wheel, true);
}
