import type { WebContents } from "electron";
import { PRESENTATION_SCHEME } from "../src/shared/htmlPresentation";

export const guardDesktopNavigation = (contents: WebContents) => {
  // Main-process loadURL/loadFile do not emit will-navigate. Allow a renderer
  // to reload its current document while keeping its privileged route fixed.
  contents.on("will-navigate", (event) => {
    if (event.url !== contents.getURL()) event.preventDefault();
  });
  contents.on("will-frame-navigate", (event) => {
    // Slides may change fragments in place. Cross-document requests initiated
    // by a running single-file presentation must stay inside its sandbox.
    if (event.initiator?.url.startsWith(PRESENTATION_SCHEME + ":")) {
      event.preventDefault();
    }
  });
  contents.setWindowOpenHandler(() => ({ action: "deny" }));
};
