import type { InputMode, ViewerEvent } from "./contracts";

// Keep the v1 wire format compatible with pages served by earlier hosts.
export const gestures = "corestudio:canvas";
export const directMode = "corestudio:compare";
export const exit = "corestudio:exit-presentation-fullscreen";

type Receive = (message: MessageEvent) => void;
function createRouter(view: Window) {
  const routes = new Map<MessageEventSource, Receive>();
  const dispatch = (event: MessageEvent) => {
    if (event.source) routes.get(event.source)?.(event);
  };
  view.addEventListener("message", dispatch);
  return { routes, dispatch };
}

// A message from one page should not wake every viewer on the board.
const routers = new WeakMap<Window, ReturnType<typeof createRouter>>();

function subscribe(view: Window, source: Window, receive: Receive) {
  const router = routers.get(view) ?? createRouter(view);
  routers.set(view, router);
  router.routes.set(source, receive);
  return () => {
    router.routes.delete(source);
    if (router.routes.size) return;
    view.removeEventListener("message", router.dispatch);
    routers.delete(view);
  };
}

export function connect(
  frame: HTMLIFrameElement,
  origin: string,
  input: InputMode,
  emit: (event: ViewerEvent) => void,
) {
  const view = frame.ownerDocument.defaultView!;
  const sync = () =>
    frame.contentWindow?.postMessage(
      { channel: directMode, enabled: input === "direct" },
      origin === "null" ? "*" : origin,
    );
  const loaded = () => {
    sync();
    emit({ kind: "loaded" });
  };
  const receive = (event: MessageEvent) => {
    if (event.origin !== origin || !event.source || event.source !== frame.contentWindow) return;
    const data = event.data;
    if (data === exit && input === "direct") return emit({ kind: "escape" });
    if (data?.channel !== gestures) return;
    if (data.kind === "blank-script" && origin !== "null") {
      return emit({ kind: "warning", code: "external-script", resolved: data.resolved === true });
    }
    if (data.kind === "escape") return emit({ kind: "escape" });
    if (input === "direct") return;
    if (data.kind === "hand") return emit({ kind: "panStart" });
    if (data.kind !== "wheel") return;
    const { x, y, dx, dy } = data;
    if (
      ![x, y, dx, dy].every(Number.isFinite) ||
      x < 0 ||
      x > 1 ||
      y < 0 ||
      y > 1 ||
      Math.abs(dx) > 10000 ||
      Math.abs(dy) > 10000
    )
      return;
    emit({ kind: "wheel", x, y, dx, dy, zoom: data.zoom === true, shift: data.shift === true });
  };
  frame.addEventListener("load", loaded);
  const unsubscribe = subscribe(view, frame.contentWindow!, receive);
  return {
    setInputMode(mode: InputMode) {
      input = mode;
      sync();
    },
    disconnect() {
      frame.removeEventListener("load", loaded);
      unsubscribe();
    },
  };
}
