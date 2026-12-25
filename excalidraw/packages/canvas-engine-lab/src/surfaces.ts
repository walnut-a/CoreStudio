import { mount, type ViewerEvent } from "@corestudio/artifact-engine";
import { LabClient, type Page } from "../../../apps/image-board-desktop/src/html-lab/pages";
import type { Box } from "../../../apps/image-board-desktop/src/html-lab/model";

export function surfaces(
  world: HTMLElement,
  pages: Page[],
  boxes: Box[],
  port: number,
  handle: (event: ViewerEvent, index: number, frame?: HTMLIFrameElement) => void
) {
  const doc = world.ownerDocument;
  const win = doc.defaultView!;
  const client = new LabClient(pages, boxes.length, port);
  const sent = new Set<number>();
  let ready = 0;
  const cards = boxes.map((box, i) => {
    const el = doc.createElement("article");
    el.dataset.page = String(i);
    el.style.width = box.width + "px";
    el.style.height = box.height + "px";
    const label = doc.createElement("div");
    label.className = "caption";
    label.tabIndex = 0;
    label.setAttribute("role", "button");
    label.title = "拖动移动 · 双击聚焦 · Shift 多选";
    const num = doc.createElement("small");
    num.textContent = String(i + 1).padStart(2, "0");
    const id = i % pages.length;
    const title = doc.createElement("span");
    title.textContent = pages[id].name;
    label.append(num, title);
    el.append(label);
    world.append(el);
    const viewer = mount(el, {
      host: client,
      source: { id: String(id), format: "html", title: pages[id].name },
      placement: String(i),
      viewport: { mode: "auto" },
      input: "embedded",
      onEvent: (event, frame) => handle(event, i, frame),
    });
    return { el, label, viewer };
  });
  const indices = new Map(client.origins.map((origin, i) => [origin, i]));
  const message = (e: MessageEvent) => {
    if (e.data?.lab !== 1) return;
    const i = indices.get(e.origin);
    if (i === undefined) return;
    const el = cards[i].el;
    const frame = el.querySelector("iframe");
    if (!frame || !e.source || frame.contentWindow !== e.source) return;
    if (e.data.type === "shell" && !sent.has(i)) {
      sent.add(i);
      client.send(frame, i);
    } else if (e.data.type === "ready" && sent.has(i) && !el.dataset.ready) {
      el.dataset.ready = "1";
      ready++;
    }
  };
  win.addEventListener("message", message);
  return {
    cards,
    get ready() {
      return ready;
    },
    dispose() {
      win.removeEventListener("message", message);
      for (const { viewer, el } of cards) {
        viewer.dispose();
        el.remove();
      }
      client.dispose();
    },
  };
}
