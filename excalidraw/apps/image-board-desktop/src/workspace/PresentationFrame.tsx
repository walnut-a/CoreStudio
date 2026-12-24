import React, { useEffect, useRef, useState } from "react";
import type { KernelHttpClient } from "../client/kernelClient";

interface Props {
  client: KernelHttpClient;
  projectId: string;
  asset: string;
  title: string;
  className: string;
  style?: React.CSSProperties;
  onExit?: () => void;
  canvas?: { compare: boolean; onHand: () => void };
}

export function PresentationFrame({ client, projectId, asset, onExit, canvas, ...props }: Props) {
  const ref = useRef<HTMLIFrameElement>(null);
  const [url, setUrl] = useState<string>();
  useEffect(() => {
    let active = true;
    void client.presentationUrl(projectId, asset).then(
      (src) => { if (active) setUrl(src); },
      () => { if (active) setUrl(""); },
    );
    return () => { active = false; };
  }, [client, projectId, asset]);
  const compare = canvas?.compare;
  const onHand = canvas?.onHand;
  const mode = React.useCallback(() => {
    if (compare !== undefined) ref.current?.contentWindow?.postMessage({
      channel: "corestudio:compare", enabled: compare,
    }, "*");
  }, [compare]);
  useEffect(mode, [mode, url]);
  useEffect(() => {
    const frame = ref.current;
    const view = frame?.ownerDocument.defaultView;
    if (!view || !frame || (!onHand && !onExit)) return;
    const receive = (e: MessageEvent) => {
      if (!frame.contentWindow || e.source !== frame.contentWindow) return;
      const data = e.data;
      if (!onHand) {
        if (data === "corestudio:exit-presentation-fullscreen") onExit?.();
        return;
      }
      if (data?.channel !== "corestudio:canvas") return;
      if (data.kind === "escape" || data.kind === "hand") {
        if (frame.ownerDocument.activeElement !== frame) return;
        frame.closest<HTMLElement>(".excalidraw")?.focus({ preventScroll: true });
        if (data.kind === "escape") onExit?.();
        else if (!compare) onHand();
        return;
      }
      if (compare || data.kind !== "wheel" ||
          ![data.x, data.y, data.dx, data.dy].every(Number.isFinite) ||
          data.x < 0 || data.x > 1 || data.y < 0 || data.y > 1 ||
          Math.abs(data.dx) > 10000 || Math.abs(data.dy) > 10000) return;
      const rect = frame.getBoundingClientRect();
      const clientX = rect.left + rect.width * data.x, clientY = rect.top + rect.height * data.y;
      if (frame.ownerDocument.elementFromPoint(clientX, clientY) !== frame) return;
      frame.dispatchEvent(new view.WheelEvent("wheel", {
        bubbles: true, cancelable: true, ctrlKey: data.zoom === true, shiftKey: data.shift === true,
        clientX, clientY,
        deltaX: data.dx, deltaY: data.dy,
      }));
    };
    view.addEventListener("message", receive);
    return () => view.removeEventListener("message", receive);
  }, [onExit, compare, onHand, url]);
  if (!url) return url === "" ? <span>无法加载演示</span> : null;
  return <iframe {...props} ref={ref} onLoad={canvas ? mode : undefined} src={canvas ? url + "&canvas=1" : url} referrerPolicy="no-referrer" sandbox="allow-scripts allow-forms allow-popups" />;
}
