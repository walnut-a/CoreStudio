import React from "react";
import { createRoot } from "react-dom/client";
import { App } from "./shell/App";
import { setActiveDesktopLocale } from "./ui/copy";

try {
  const savedLocale = window.localStorage.getItem("corestudio:locale");
  if (savedLocale === "zh-CN" || savedLocale === "en") {
    setActiveDesktopLocale(savedLocale);
  }
} catch {
  // ignore storage errors
}

const rootEl = document.getElementById("root");
if (rootEl) {
  const host = rootEl.ownerDocument.defaultView?.corestudioHost;
  host?.onRender?.(async (request) => {
    const { renderForAgent } = await import("./canvas/agentRender");
    return renderForAgent(request, host);
  });
  createRoot(rootEl).render(
    <React.StrictMode>
      <App />
    </React.StrictMode>,
  );
}
