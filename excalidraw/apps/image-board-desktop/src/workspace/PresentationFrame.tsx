import React, { useMemo, useState } from "react";
import { ArtifactViewer } from "@corestudio/artifact-engine/react";
import type { ArtifactHost, ViewerEvent, Viewport } from "@corestudio/artifact-engine";
import { previewHost } from "../client/artifactHost";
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
  canvas?: { compare: boolean; focus: () => void; onHand: () => void };
}

function handleInput({ canvas, onExit }: Props, event: ViewerEvent, frame: HTMLIFrameElement) {
  if (!canvas) {
    if (event.kind === "escape") onExit?.();
    return;
  }
  const doc = frame.ownerDocument;
  if (event.kind === "escape" || event.kind === "panStart") {
    if (doc.activeElement !== frame) return;
    canvas.focus();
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
