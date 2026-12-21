import { randomUUID } from "node:crypto";
import {
  webContents,
  webFrameMain,
  type WebContents,
  type Session,
} from "electron";
import {
  PRESENTATION_EXIT_MESSAGE,
  PRESENTATION_SCHEME,
} from "../src/shared/htmlPresentation";
import {
  resolvePlaybackEntry,
  presentationEntryPrefix,
  serveHtmlPresentation,
  presentationPolicy,
} from "./project/htmlPresentations";

import {
  linkedEntryPrefix,
  presentationAccess,
  presentationKey,
  readPresentationResource,
} from "./project/presentationPermissions";
import { sourceIdFromAsset } from "../src/shared/linkedDirectories";
import { IPC_CHANNELS } from "../src/shared/desktopBridgeTypes";
import type {
  PresentationAccess,
  PresentationEvent,
} from "../src/shared/htmlPresentation";

type Source = {
  projectPath: string;
  asset: string;
  profile: string;
  contentsId: number;
  access?: PresentationAccess;
};
type Playback = { tickets: Set<string>; sources: Map<string, Source> };
const sessions = new WeakMap<Session, Playback>();

function playbackFor(session: Session) {
  const existing = sessions.get(session);
  if (existing) return existing;
  const playback: Playback = { tickets: new Set(), sources: new Map() };
  session.protocol.handle(PRESENTATION_SCHEME, async (request) => {
    const url = new URL(request.url);
    const source = playback.sources.get(url.host);
    if (!source || request.method !== "GET")
      return new Response(null, { status: 404 });
    try {
      const entry = playback.tickets.delete(request.url);
      const { profile, projectPath, asset } = source;
      const access = await presentationAccess(
        profile,
        projectPath,
        asset,
        undefined,
        undefined,
        entry
          ? undefined
          : url.pathname.startsWith("/project-images/")
          ? null
          : url.pathname,
      );
      if (entry) {
        source.access = access;
        return await serveHtmlPresentation(projectPath, asset, access);
      }
      if (url.pathname.startsWith("/project-images/")) {
        const fileId = decodeURIComponent(
          url.pathname.slice("/project-images/".length),
        );
        if (!access.imageIds?.includes(fileId)) throw new Error("图片未授权");
        const { readProjectImageRecords } = await import("./projectFs");
        const records = await readProjectImageRecords(projectPath);
        if (!Object.hasOwn(records, fileId)) throw new Error("图片已移除");
        const record = records[fileId];
        const mime = record.mimeType;
        if (
          ![
            "image/png",
            "image/jpeg",
            "image/webp",
            "image/gif",
            "image/avif",
            "image/svg+xml",
          ].includes(mime)
        )
          throw new Error("未知图片类型");
        const { readRegisteredProjectAsset } = await import(
          "./project/projectAssetAccess"
        );
        const bytes = await readRegisteredProjectAsset(projectPath, record);
        return new Response(new Uint8Array(bytes), {
          headers: {
            "Content-Type": mime,
            "Cache-Control": "no-store",
            "X-Content-Type-Options": "nosniff",
            "Cross-Origin-Resource-Policy": "same-origin",
            "Content-Security-Policy": "sandbox; default-src 'none'",
          },
        });
      }
      if (!access.local) return new Response(null, { status: 404 });
      const response = await readPresentationResource(
        projectPath,
        asset,
        url.pathname,
        profile,
      ).catch((error) => {
        const owner = webContents.fromId(source.contentsId);
        if (owner && !owner.isDestroyed()) {
          const issue: PresentationEvent = {
            type: "resource",
            url: `${url.protocol}//${url.host}`,
            reason: "missing",
            resource: displayPath(url),
          };
          owner.send(IPC_CHANNELS.htmlPresentationEvent, issue);
        }
        throw error;
      });
      response.headers.set(
        "Content-Security-Policy",
        presentationPolicy(access),
      );
      response.headers.set("Cross-Origin-Resource-Policy", "same-origin");
      return response;
    } catch {
      if (url.pathname.startsWith("/project-images/")) {
        const owner = webContents.fromId(source.contentsId);
        if (owner && !owner.isDestroyed()) {
          const event: PresentationEvent = {
            type: "resource",
            url: url.protocol + "//" + url.host,
            reason: "image",
            resource: displayPath(url),
          };
          owner.send(IPC_CHANNELS.htmlPresentationEvent, event);
        }
      }
      return new Response(null, { status: 404 });
    }
  });
  sessions.set(session, playback);
  return playback;
}

export const openHtmlPresentation = async (
  session: Session,
  projectPath: string,
  asset: string,
  profile: string,
  contentsId: number,
) => {
  const file = await resolvePlaybackEntry(projectPath, asset);
  const prefix = sourceIdFromAsset(asset)
    ? await linkedEntryPrefix(profile, projectPath, asset)
    : await presentationEntryPrefix(file, asset);
  const { tickets, sources } = playbackFor(session);
  const host = "asset-" + presentationKey(projectPath, asset);
  sources.set(host, { projectPath, asset, profile, contentsId });
  const url = `${PRESENTATION_SCHEME}://${host}/${prefix}${randomUUID()}`;
  tickets.add(url);
  setTimeout(() => tickets.delete(url), 60000).unref();
  return url;
};

function displayPath(url: URL) {
  try {
    return decodeURIComponent(url.pathname).slice(0, 240);
  } catch {
    return url.pathname.slice(0, 240);
  }
}

export function presentationDiagnostic(
  url: string,
  message: string,
  sourceId: string,
  access?: PresentationAccess,
): PresentationEvent | undefined {
  if (/Mixed Content/i.test(message)) {
    const insecure = message.match(/http:\/\/[^'"\s]+/i);
    const target = URL.parse(insecure?.[0] ?? "");
    if (target)
      return {
        type: "resource",
        url,
        reason: "policy",
        resource: target.origin,
      };
  }
  const csp = /Content Security Policy/i.test(message);
  const failed = /Failed to load resource/i.test(message);
  if (!csp && !failed) {
    if (
      !/Uncaught|SyntaxError|TypeError|ReferenceError|RangeError/i.test(message)
    )
      return;
    return {
      type: "resource",
      url,
      reason: "script",
      resource: message
        .replaceAll(/corestudio-demo:\/\/[^\s)'"]+/g, "[HTML]")
        .replaceAll(
          /https?:\/\/[^\s)'"]+/g,
          (address) => URL.parse(address)?.origin ?? "[URL]",
        )
        .slice(0, 500),
    };
  }
  if (csp && /compiling or instantiating WebAssembly|wasm code generation disallowed/i.test(message)) {
    return { type: "resource", url, reason: access?.wasm ? "policy" : "wasm", resource: "WebAssembly" };
  }
  const quoted = message.match(
    /['"]((?:corestudio-demo|https?):\/\/[^'"]+)['"]/i,
  );
  const plain = message.match(/(?:corestudio-demo|https?):\/\/[^'"\s]+/i);
  const target = URL.parse(
    quoted?.[1] ?? plain?.[0].replace(/\.$/, "") ?? (failed ? sourceId : ""),
  );
  let reason: Extract<PresentationEvent, { type: "resource" }>["reason"] =
    "policy";
  let resource = /wasm|WebAssembly/i.test(message)
    ? "WebAssembly"
    : message.match(
        /(?:script|connect|style|img|font|media|worker)-src(?:-elem)?/,
      )?.[0] ?? "CSP";
  if (target?.protocol === PRESENTATION_SCHEME + ":") {
    if (!csp) return; // The protocol handler reports the actual missing path.
    if (target.host === new URL(url).host) {
      if (target.pathname.startsWith("/project-images/")) reason = "image";
      else if (!access?.local) reason = "local";
    }
    resource = displayPath(target);
  } else if (target && ["https:", "http:"].includes(target.protocol)) {
    if (!csp) reason = "load";
    else if (target.protocol === "https:" && !access?.network)
      reason = "network";
    resource = target.origin;
  }
  return { type: "resource", url, reason, resource };
}

export function isPresentationTicket(
  owner: WebContents,
  project: string,
  asset: string,
  url: string,
) {
  const playback = sessions.get(owner.session);
  if (!playback?.tickets.has(url)) return false;
  const source = playback.sources.get(new URL(url).host);
  return (
    source?.projectPath === project &&
    source.asset === asset &&
    source.contentsId === owner.id
  );
}

export function bindPresentationDiagnostics(
  contents: WebContents,
  owner: WebContents = contents,
) {
  const session = contents.session;
  const id = owner.id;
  if (contents === owner)
    contents.once("destroyed", () => {
      const sources = sessions.get(session)?.sources;
      sources?.forEach((source, host) => {
        if (source.contentsId === id) sources.delete(host);
      });
    });
  contents.on("console-message", (event) => {
    const url =
      event.frame?.url ?? (contents !== owner ? contents.getURL() : undefined);
    if (!url?.startsWith(PRESENTATION_SCHEME + ":") || event.level !== "error")
      return;
    const source = sessions.get(session)?.sources.get(new URL(url).host);
    if (source?.contentsId !== id) return;
    const issue = presentationDiagnostic(
      url,
      event.message,
      event.sourceId,
      source.access,
    );
    if (issue && !owner.isDestroyed())
      owner.send(IPC_CHANNELS.htmlPresentationEvent, issue);
  });
}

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
