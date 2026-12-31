import { expect, it, vi } from "vitest";
import { animateGalleryPage, bindGallerySwipe } from "./galleryPageMotion";

it.each([1, -1])("slides decoded images in direction %i and cancels both layers together", (direction) => {
  const stage = document.createElement("div");
  const incoming = document.createElement("div");
  incoming.className = "image-browse-detail__image";
  incoming.innerHTML = '<div class="image-browse-original__frame"><img /></div>';
  stage.append(incoming);
  Object.defineProperty(stage, "clientWidth", { value: 800 });
  const old = document.createElement("img");
  const cancel = vi.fn();
  const animate = vi.fn(() => ({ cancel }));
  const proto = HTMLElement.prototype;
  const descriptor = Object.getOwnPropertyDescriptor(proto, "animate");
  Object.defineProperty(proto, "animate", { configurable: true, value: animate });
  const media = vi.spyOn(window, "matchMedia");
  try {
    media.mockReturnValue({ matches: true } as MediaQueryList);
    expect(animateGalleryPage(stage, old, direction)).toBeUndefined();
    expect(animate).not.toHaveBeenCalled();
    media.mockReturnValue({ matches: false } as MediaQueryList);
    const stop = animateGalleryPage(stage, old, direction, -direction * 120);
    expect(stage.querySelector(".cs-gallery-outgoing img")).toBe(old);
    expect(animate).toHaveBeenNthCalledWith(
      1,
      [{ translate: direction * 680 + "px" }, { translate: "0px" }],
      expect.anything(),
    );
    expect(animate).toHaveBeenNthCalledWith(
      2,
      [{ translate: -direction * 120 + "px" }, { translate: -direction * 800 + "px" }],
      expect.anything(),
    );
    stop?.();
    expect(cancel).toHaveBeenCalledTimes(2);
    expect(animateGalleryPage(stage, old, 0)).toBeUndefined();
    expect(animate).toHaveBeenCalledTimes(2);
    expect(stage.children).toHaveLength(1);
    expect(stage.firstChild).toBe(incoming);
  } finally {
    media.mockRestore();
    if (descriptor) Object.defineProperty(proto, "animate", descriptor);
    else Reflect.deleteProperty(proto, "animate");
  }
});

it("accepts successive swipes without waiting for a page change or moving the stage", () => {
  vi.useFakeTimers();
  const detail = document.createElement("div");
  detail.innerHTML =
    '<div class="image-browse-detail__image"></div><div class="cs-gallery-strip"><button></button><button aria-current="true"></button><button></button></div>';
  const image = detail.querySelector<HTMLElement>(".image-browse-detail__image")!;
  const advance = vi.fn();
  const dispose = bindGallerySwipe(detail, advance);
  const wheel = (deltaX: number, deltaY = 0, ctrlKey = false) => {
    const result = image.dispatchEvent(
      new WheelEvent("wheel", { deltaX, deltaY, ctrlKey, bubbles: true, cancelable: true }),
    );
    vi.advanceTimersByTime(16);
    return result;
  };
  try {
    expect(wheel(2, 60)).toBe(true);
    expect(wheel(150, 0, true)).toBe(true);
    image.dataset.zoomed = "true";
    wheel(200);
    image.dataset.zoomed = "false";
    wheel(20);
    vi.advanceTimersByTime(130);
    expect(advance).not.toHaveBeenCalled();
    expect(image.style.translate).toBe("");
    for (const dx of [22, 45, 95, 86, 60, 30, 14, 6, 2]) wheel(dx);
    expect(advance.mock.calls).toEqual([[1]]);
    for (const dx of [3, 5, 8, 12, 17, 24, 38, 49, 35, 20, 9, 2]) wheel(dx);
    expect(advance.mock.calls).toEqual([[1], [1]]);
    wheel(-120);
    vi.advanceTimersByTime(150);
    wheel(-120);
    expect(advance.mock.calls).toEqual([[1], [1], [-1], [-1]]);
    expect(image.style.translate).toBe("");
  } finally {
    dispose();
    vi.useRealTimers();
  }
});
