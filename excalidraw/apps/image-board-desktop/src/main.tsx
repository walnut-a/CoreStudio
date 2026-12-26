import React from "react";
import { createRoot } from "react-dom/client";
import { App } from "./shell/App";
import { setActiveDesktopLocale } from "./ui/copy";

const rootEl = document.getElementById("root");
async function mount(rootEl: HTMLElement) {
  try {
    const locale = rootEl.ownerDocument.defaultView?.localStorage.getItem("corestudio:locale");
    if (locale === "en") await setActiveDesktopLocale(locale);
  } catch {
    // Use the bundled default if preferences or the optional language are unavailable.
  }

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

if (rootEl) void mount(rootEl);
