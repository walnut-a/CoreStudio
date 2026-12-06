import { watch } from "node:fs";
import path from "node:path";
import type { WebContents } from "electron";
import { isPresentationAsset } from "../../src/shared/htmlPresentation";
import { IPC_CHANNELS } from "../../src/shared/desktopBridgeTypes";
import { projectAssetsDirectory } from "./htmlPresentations";

import { presentationContentSignature } from "./presentationPermissions";

const observed = new WeakMap<WebContents, Map<string, string>>();
export async function markPresentationRefresh(
  contents: WebContents,
  project: string,
  asset: string,
) {
  const known = observed.get(contents);
  if (known)
    known.set(asset, await presentationContentSignature(project, asset));
}
export async function watchPresentationFiles(
  contents: WebContents,
  project: string,
) {
  const directory = await projectAssetsDirectory(project);
  if (contents.isDestroyed()) return;
  const known = new Map<string, string>();
  observed.set(contents, known);
  const timers = new Map<string, ReturnType<typeof setTimeout>>();
  const watcher = watch(directory, { recursive: true }, (_event, filename) => {
    if (!filename) return;
    const first = filename.split(path.sep)[0];
    const asset =
      first.startsWith(".") && first.endsWith(".files")
        ? first.slice(1, -6)
        : first;
    if (!isPresentationAsset(asset)) return;
    clearTimeout(timers.get(asset));
    timers.set(
      asset,
      setTimeout(async () => {
        timers.delete(asset);
        const signature = await presentationContentSignature(
          project,
          asset,
        ).catch(() => "missing");
        if (signature === known.get(asset)) return;
        known.set(asset, signature);
        if (!contents.isDestroyed())
          contents.send(IPC_CHANNELS.htmlPresentationEvent, {
            type: "changed",
            asset,
          });
      }, 220),
    );
  });
  const close = () => {
    watcher.close();
    timers.forEach(clearTimeout);
    timers.clear();
  };
  watcher.on("error", close);
  contents.once("destroyed", close);
}
