import { useLayoutEffect, useRef, useState, type ReactNode } from "react";

export const presentationViewports = {
  auto: null,
  desktop: [1440, 900],
  slides: [1280, 720],
  phone: [390, 844],
} as const;
export type PresentationViewportMode = keyof typeof presentationViewports;
export function viewportMode(value: unknown): PresentationViewportMode {
  return typeof value === "string" &&
    Object.hasOwn(presentationViewports, value)
    ? (value as PresentationViewportMode)
    : "auto";
}
export function PresentationViewport({
  mode,
  children,
}: {
  mode: PresentationViewportMode;
  children: ReactNode;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const [scale, setScale] = useState(1);
  const size = presentationViewports[mode];
  useLayoutEffect(() => {
    const node = ref.current;
    if (!size || !node) return;
    const resize = () =>
      setScale(
        Math.min(node.clientWidth / size[0], node.clientHeight / size[1]),
      );
    resize();
    const observer = new ResizeObserver(resize);
    observer.observe(node);
    return () => observer.disconnect();
  }, [size]);
  return (
    <div ref={ref} className="html-presentation__viewport">
      <div
        className="html-presentation__page"
        style={
          size
            ? {
                width: size[0],
                height: size[1],
                transform: `translate(-50%, -50%) scale(${scale})`,
              }
            : undefined
        }
      >
        {children}
      </div>
    </div>
  );
}
