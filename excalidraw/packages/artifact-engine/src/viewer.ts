import { connect } from "./bridge";
import { applyViewport } from "./viewport";
import type { Options, Preview, Viewer } from "./contracts";
export type * from "./contracts";

function validate(preview: Preview, owner: Window) {
  let url: URL;
  try {
    url = new URL(preview.url);
  } catch {
    return false;
  }
  if (url.username || url.password) return false;
  const web = url.protocol === "http:" || url.protocol === "https:";
  if (preview.isolation.kind === "opaque") return web || url.protocol === "blob:";
  return (
    web &&
    url.origin === preview.isolation.origin &&
    url.origin !== owner.origin &&
    url.origin !== owner.location.origin
  );
}

// Only the trusted host can grant a dedicated origin. Never reuse a browsing
// context across opens, even when navigating back to the exact same URL.
export function mount(target: HTMLElement, options: Options): Viewer {
  let { viewport, input } = options;
  let title = options.source.title;
  let disposed = false;
  let controller: AbortController | undefined;
  let current:
    | {
        preview: Preview;
        frame: HTMLIFrameElement;
        bridge: ReturnType<typeof connect>;
        stopResize?: () => void;
      }
    | undefined;
  const box = target.style.display === "contents" ? target.parentElement! : target;
  function close() {
    controller?.abort();
    if (!current) return;
    const { frame, bridge, preview, stopResize } = current;
    current = undefined;
    bridge.disconnect();
    stopResize?.();
    frame.remove();
    preview.release();
  }

  async function open() {
    if (disposed) return;
    close();
    controller = new AbortController();
    const { signal } = controller;
    let preview: Preview;
    try {
      preview = await options.host.open(options.source, options.placement, signal);
    } catch (error) {
      const status = (error as { status?: number } | null)?.status;
      if (!signal.aborted)
        options.onEvent({
          kind: "error",
          code: status === 404 ? "missing" : status === 403 ? "forbidden" : "open-failed",
        });
      return;
    }
    if (signal.aborted) return preview.release();
    const doc = target.ownerDocument;
    if (!doc.defaultView || !validate(preview, doc.defaultView)) {
      preview.release();
      options.onEvent({ kind: "error", code: "invalid-preview" });
      return;
    }

    const frame = doc.createElement("iframe");
    frame.title = title;
    frame.className = options.className ?? "";
    frame.referrerPolicy = "no-referrer";
    const dedicated = preview.isolation.kind === "dedicated";
    frame.setAttribute(
      "sandbox",
      dedicated ? "allow-scripts allow-same-origin" : "allow-scripts allow-forms allow-popups",
    );
    if (dedicated) frame.setAttribute("credentialless", "");
    const origin = preview.isolation.kind === "dedicated" ? preview.isolation.origin : "null";
    frame.src = preview.url;
    target.append(frame);
    const bridge = connect(frame, origin, input, (event) => {
      if (!signal.aborted) options.onEvent(event, frame);
    });
    current = { frame, bridge, preview, stopResize: applyViewport(frame, box, viewport) };
  }
  void open();
  return {
    setTitle(next) {
      title = next;
      if (current) current.frame.title = next;
    },
    setViewport(next) {
      viewport = next;
      if (!current) return;
      current.stopResize?.();
      current.stopResize = applyViewport(current.frame, box, viewport);
    },
    setInputMode(next) {
      input = next;
      current?.bridge.setInputMode(next);
    },
    reload() {
      void open();
    },
    dispose() {
      if (disposed) return;
      disposed = true;
      close();
    },
  };
}
