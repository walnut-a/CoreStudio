import React, { useMemo, useState } from "react";
import { ArtifactViewer } from "@corestudio/artifact-engine/react";
import type { ArtifactHost, ViewerEvent, Viewport } from "@corestudio/artifact-engine";
import { copy } from "../ui/copy";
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
  onSettled?: () => void;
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
  const [issue, setIssue] = useState<{ host: ArtifactHost; asset: string; instance: string; message: string }>();
  return <>
    <ArtifactViewer
      host={host}
      source={{ id: asset, format: "html", title }}
      placement={instance}
      viewport={viewport ?? { mode: "auto" }}
      input={canvas && !canvas.compare ? "embedded" : "direct"}
      className={className}
      onEvent={(event, frame) => {
        if (event.kind === "loaded" || (event.kind === "warning" && event.resolved)) {
          setIssue(undefined);
        } else if (event.kind === "warning" || event.kind === "error") {
          const message = event.code === "external-script"
            ? copy.assetLibrary.externalScripts
            : event.code === "missing" ? copy.assetLibrary.missingHtml : copy.assetLibrary.failedHtml;
          setIssue({ host, asset, instance, message });
        } else if (frame) handleInput(props, event, frame);
        if (event.kind === "loaded" || event.kind === "error") props.onSettled?.();
      }}
    />
    {issue?.host === host && issue.asset === asset && issue.instance === instance &&
      <span className="cs-preview-message" role="status">{issue.message}</span>}
  </>;
}
