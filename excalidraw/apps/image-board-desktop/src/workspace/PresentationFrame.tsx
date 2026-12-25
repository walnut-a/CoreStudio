import React, { useMemo, useState } from "react";
import { ArtifactViewer } from "@corestudio/artifact-engine/react";
import type { ArtifactHost, ViewerEvent, Viewport } from "@corestudio/artifact-engine";
import type { KernelHttpClient } from "../client/kernelClient";

interface Props {
  client: KernelHttpClient;
  projectId: string;
  asset: string;
  placement?: string;
  title: string;
  className: string;
  viewport?: Viewport;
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

function previewHost(client: KernelHttpClient, projectId: string, embedded: boolean): ArtifactHost {
  return {
    async open({ id }, placement, signal) {
      const url = await client.presentationUrl(projectId, id, placement, signal);
      const origin = isolatedOrigin(url, client.baseUrl);
      return {
        url: embedded ? url + "&canvas=1" : url,
        isolation: origin ? { kind: "dedicated", origin } : { kind: "opaque" },
        // Signed URLs live only for this room. The kernel revokes them on close.
        release() {},
      };
    },
  };
}

function handleInput({ canvas, onExit }: Props, event: ViewerEvent, frame: HTMLIFrameElement) {
  if (!canvas) {
    if (event.kind === "escape") onExit?.();
    return;
  }
  const doc = frame.ownerDocument;
  if (event.kind === "escape" || event.kind === "panStart") {
    if (doc.activeElement !== frame) return;
    frame.closest<HTMLElement>(".excalidraw")?.focus({ preventScroll: true });
    if (event.kind === "escape") onExit?.();
    else if (!canvas.compare) canvas.onHand();
    return;
  }
  if (event.kind !== "wheel" || canvas.compare || !doc.defaultView) return;
  const rect = frame.getBoundingClientRect();
  const clientX = rect.left + rect.width * event.x, clientY = rect.top + rect.height * event.y;
  if (doc.elementFromPoint(clientX, clientY) !== frame) return;
  frame.dispatchEvent(new doc.defaultView.WheelEvent("wheel", {
    bubbles: true, cancelable: true, ctrlKey: event.zoom, shiftKey: event.shift,
    clientX, clientY, deltaX: event.dx, deltaY: event.dy,
  }));
}

export function PresentationFrame(props: Props) {
  const { client, projectId, asset, placement, canvas, title, className, viewport } = props;
  const viewId = React.useId();
  const instance = placement ? "canvas:" + placement : "preview:" + viewId;
  const embedded = !!canvas;
  const host = useMemo(() => previewHost(client, projectId, embedded), [client, projectId, embedded]);
  const [failed, setFailed] = useState<{ host: ArtifactHost; asset: string; instance: string }>();
  return <>
    <ArtifactViewer
      host={host}
      source={{ id: asset, format: "html", title }}
      placement={instance}
      viewport={viewport ?? { mode: "auto" }}
      input={canvas && !canvas.compare ? "embedded" : "direct"}
      className={className}
      onEvent={(event, frame) => {
        if (event.kind === "error") setFailed({ host, asset, instance });
        else if (event.kind === "loaded") setFailed(undefined);
        else if (frame) handleInput(props, event, frame);
      }}
    />
    {failed?.host === host && failed.asset === asset && failed.instance === instance && <span>无法加载演示</span>}
  </>;
}
