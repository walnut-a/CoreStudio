import type { View, WebContents } from "electron";
import { IPC_CHANNELS } from "../src/shared/desktopBridgeTypes";

// The project view itself is always at x=0 inside its layer. Only the layer
// knows how much space the shell currently leaves for the window buttons.
export function trackProjectTitlebar(layer: View, contents: WebContents) {
  let lastLeft: number | undefined;
  const sync = () => {
    if (lastLeft === undefined) return;
    const { x } = layer.getBounds();
    if (x === lastLeft) return;
    lastLeft = x;
    contents.send(IPC_CHANNELS.projectViewLeft, x);
  };
  contents.on("dom-ready", () => {
    lastLeft = layer.getBounds().x;
    contents.send(IPC_CHANNELS.projectViewLeft, lastLeft);
  });
  const reset = () => {
    lastLeft = undefined;
  };
  contents.on("did-navigate", reset);
  contents.on("render-process-gone", reset);
  layer.on("bounds-changed", sync);
  contents.once("destroyed", () => layer.off("bounds-changed", sync));
}
