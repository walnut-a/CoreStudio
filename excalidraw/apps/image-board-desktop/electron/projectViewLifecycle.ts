import type { WebContents } from "electron";

// Fires whenever the current document in a project WebContents is replaced,
// crashes, or (optionally) when the WebContents itself is destroyed.
export function onDocumentReset(
  contents: WebContents,
  handler: () => void,
  options?: { includeDestroy?: boolean },
) {
  const includeDestroy = options?.includeDestroy ?? true;
  const onDestroy = () => {
    contents.off("did-navigate", handler);
    contents.off("render-process-gone", handler);
    if (includeDestroy) handler();
  };
  contents.on("did-navigate", handler);
  contents.on("render-process-gone", handler);
  contents.once("destroyed", onDestroy);
  return () => {
    contents.off("did-navigate", handler);
    contents.off("render-process-gone", handler);
    contents.off("destroyed", onDestroy);
  };
}

export function onViewDestroyed(contents: WebContents, handler: () => void) {
  if (contents.isDestroyed?.()) {
    handler();
    return () => {};
  }
  contents.once("destroyed", handler);
  return () => {
    contents.off("destroyed", handler);
  };
}
