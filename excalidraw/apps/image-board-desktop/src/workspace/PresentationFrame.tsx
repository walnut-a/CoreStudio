import React, { useEffect, useRef, useState } from "react";
import type { KernelHttpClient } from "../client/kernelClient";

interface Props {
  client: KernelHttpClient;
  projectId: string;
  asset: string;
  placement?: string;
  title: string;
  className: string;
  style?: React.CSSProperties;
  onExit?: () => void;
  canvas?: { compare: boolean; onHand: () => void };
}

// Legacy kernels and the Lab can still return loopback or blob URLs. Never
// give those frames the same origin as the application.
function isolatedOrigin(src: string | undefined, base: string) {
  if (!src || !base) return null;
  try {
    const url = new URL(src);
    const kernel = new URL(base);
    return url.protocol === "http:" && url.port && url.port === kernel.port &&
      !url.username && !url.password && url.origin !== kernel.origin &&
      /^cs-[0-9a-f]{32}\.localhost$/.test(url.hostname) ? url.origin : null;
  } catch {
    return null;
  }
}

export function PresentationFrame({ client, projectId, asset, placement, onExit, canvas, ...props }: Props) {
  const viewId = React.useId();
  const instance = placement ? "canvas:" + placement : "preview:" + viewId;
  const ref = useRef<HTMLIFrameElement>(null);
  const [url, setUrl] = useState<string>();
  useEffect(() => {
    let active = true;
    void client.presentationUrl(projectId, asset, instance).then(
      (src) => { if (active) setUrl(src); },
      () => { if (active) setUrl(""); },
    );
    return () => { active = false; };
  }, [client, projectId, asset, instance]);
  const origin = isolatedOrigin(url, client.baseUrl);
  const compare = canvas?.compare;
  const onHand = canvas?.onHand;
  const mode = React.useCallback(() => {
    if (compare !== undefined) ref.current?.contentWindow?.postMessage({
      channel: "corestudio:compare", enabled: compare,
    }, origin ?? "*");
  }, [compare, origin]);
  useEffect(mode, [mode, url]);
  useEffect(() => {
    const frame = ref.current;
    const view = frame?.ownerDocument.defaultView;
    if (!view || !frame || (!onHand && !onExit)) return;
    const receive = (e: MessageEvent) => {
      if (!frame.contentWindow || e.source !== frame.contentWindow || e.origin !== (origin ?? "null")) return;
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
  }, [onExit, compare, onHand, url, origin]);
  if (!url) return url === "" ? <span>无法加载演示</span> : null;
  return (
    <iframe
      {...props}
      key={url}
      ref={ref}
      onLoad={canvas ? mode : undefined}
      referrerPolicy="no-referrer"
      sandbox={origin ? "allow-scripts allow-same-origin" : "allow-scripts allow-forms allow-popups"}
      {...(origin ? { credentialless: "" } : {})}
      src={canvas ? url + "&canvas=1" : url}
    />
  );
}
