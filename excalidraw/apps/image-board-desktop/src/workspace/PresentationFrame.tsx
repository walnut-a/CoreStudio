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
}

export function PresentationFrame({ client, projectId, asset, onExit, ...props }: Props) {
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
  useEffect(() => {
    const frame = ref.current;
    const view = frame?.ownerDocument.defaultView;
    if (!view || !frame || !onExit) return;
    const exit = (e: MessageEvent) => {
      if (e.source === frame.contentWindow && e.data === "corestudio:exit-presentation-fullscreen") onExit();
    };
    view.addEventListener("message", exit);
    return () => view.removeEventListener("message", exit);
  }, [onExit, url]);
  if (!url) return url === "" ? <span>无法加载演示</span> : null;
  return <iframe {...props} ref={ref} src={url} referrerPolicy="no-referrer" sandbox="allow-scripts allow-forms allow-popups" />;
}
