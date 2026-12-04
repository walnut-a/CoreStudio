import { randomUUID } from "node:crypto";
import { webFrameMain, type WebContents, type Session } from "electron";
import {
  PRESENTATION_EXIT_MESSAGE,
  PRESENTATION_SCHEME,
} from "../src/shared/htmlPresentation";
import {
  resolvePresentationAsset,
  serveHtmlPresentation,
} from "./project/htmlPresentations";

type Ticket = { projectPath: string; asset: string };
const sessions = new WeakMap<Session, Map<string, Ticket>>();

// A persisted scene never contains a usable playback URL. Issue a single-use
// ticket only after the project renderer asks to run a card.
export const openHtmlPresentation = async (
  session: Session,
  projectPath: string,
  asset: string,
) => {
  await resolvePresentationAsset(projectPath, asset);
  let tickets = sessions.get(session);
  if (!tickets) {
    const pending = new Map<string, Ticket>();
    session.protocol.handle(PRESENTATION_SCHEME, async (request) => {
      const ticket = pending.get(request.url);
      if (!ticket || request.method !== "GET")
        return new Response(null, { status: 404 });
      pending.delete(request.url);
      try {
        return await serveHtmlPresentation(ticket.projectPath, ticket.asset);
      } catch {
        return new Response("HTML 文件无法读取", {
          status: 404,
          headers: { "Content-Type": "text/plain; charset=utf-8" },
        });
      }
    });
    sessions.set(session, pending);
    tickets = pending;
  }
  const url = PRESENTATION_SCHEME + "://presentation/" + randomUUID();
  tickets.set(url, { projectPath, asset });
  setTimeout(() => tickets.delete(url), 60000).unref();
  return url;
};

// Keyboard events in a sandboxed child never bubble into the card. Forward
// only the exit gesture; the parent verifies the source and fullscreen owner.
export function bindPresentationKeyboard(contents: WebContents) {
  contents.on(
    "did-frame-finish-load",
    (_event, isMainFrame, processId, routingId) => {
      if (isMainFrame) return;
      const frame = webFrameMain.fromId(processId, routingId);
      if (!frame || !frame.url.startsWith(PRESENTATION_SCHEME + ":")) return;
      void frame
        .executeJavaScript(
          `window.addEventListener("keydown", event => {
      if (event.isTrusted && event.key === "Escape") {
        window.parent.postMessage(${JSON.stringify(
          PRESENTATION_EXIT_MESSAGE,
        )}, "*");
      }
    }, true);`,
        )
        .catch(() => {
          // The card may have been stopped before its load notification arrived.
        });
    },
  );
}
