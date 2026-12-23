import type { ImageRecord, SceneElement } from "./types";

export const PRESENTATION_LINK_PREFIX = "corestudio-presentation://";
export const NOTE_LINK = "corestudio-note://markdown";
const html = "https://html.corestudio.invalid/";
const doc = "https://file.corestudio.invalid/";
const source = "https://source.corestudio.invalid/";

export function textFileKind(name: string) {
  return /\.txt$/i.test(name) ? "text" as const : "markdown" as const;
}

export function cardOf(element: Pick<SceneElement, "link" | "customData">) {
  const { customData: data, link } = element;
  if (!link || typeof link !== "string") return null;
  if (link === NOTE_LINK || link === "https://note.corestudio.invalid/markdown") {
    const markdown = typeof data?.markdown === "string" ? data.markdown : "";
    const title = typeof data?.title === "string" && data.title
      ? data.title : markdown.slice(0, 128).match(/\S[^\r\n]*/)?.[0].replace(/^#+\s*/, "") || "Markdown 笔记";
    const kind = data?.textFormat === "text" ? "text" as const : "markdown" as const;
    const documentBundle = typeof data?.documentBundle === "string" && /^[a-f0-9]{64}$/.test(data.documentBundle)
      ? data.documentBundle : undefined;
    return { kind, title: title.slice(0, 48), markdown, documentBundle };
  }
  const prefix = [PRESENTATION_LINK_PREFIX, html, doc, source].find(p => link.startsWith(p));
  if (!prefix) return null;
  let asset: string;
  try { asset = decodeURIComponent(link.slice(prefix.length)); } catch { return null; }
  const title = typeof data?.presentationName === "string" && data.presentationName
    ? data.presentationName : asset.split("/").pop() || asset;
  if (prefix === doc) {
    if (!/^files\/[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}\/[^/\\\x00-\x1f]+$/i.test(asset)) return null;
    return /\.(md|markdown|txt)$/i.test(asset)
      ? { kind: textFileKind(asset), title, assetRef: asset }
      : { kind: "markdown" as const, title, markdown: "项目附件 · " + title, attachment: true };
  }
  if (prefix === source) {
    if (!/^[a-f0-9-]{36}$/i.test(asset)) return null;
    const assetRef = "linked_" + asset;
    return /\.(md|markdown|txt)$/i.test(title)
      ? { kind: textFileKind(title), title, assetRef }
      : { kind: "html" as const, title, assetRef };
  }
  if (!/^[^/\\\x00-\x1f]+\.html?$/i.test(asset)) return null;
  return { kind: "html" as const, title, assetRef: asset };
}

export function baseElement(
  type: string,
  x: number,
  y: number,
  width: number,
  height: number,
  extra: Record<string, unknown> = {},
): SceneElement {
  return {
    id: crypto.randomUUID(),
    type,
    x: Math.round(x),
    y: Math.round(y),
    width: Math.round(width),
    height: Math.round(height),
    angle: 0,
    strokeColor: "#1e1e1e",
    backgroundColor: "transparent",
    fillStyle: "solid",
    strokeWidth: 1,
    strokeStyle: "solid",
    roughness: 0,
    opacity: 100,
    groupIds: [],
    frameId: null,
    roundness: null,
    seed: Math.floor(Math.random() * 2_000_000_000),
    version: 1,
    versionNonce: Math.floor(Math.random() * 2_000_000_000),
    isDeleted: false,
    boundElements: null,
    updated: Date.now(),
    link: null,
    locked: false,
    ...extra,
  };
}

function fitCardSize(rawW: number, rawH: number, maxEdge = 560) {
  const w = Math.max(1, rawW || 400);
  const h = Math.max(1, rawH || 300);
  const scale = Math.min(1, maxEdge / Math.max(w, h));
  return {
    width: Math.max(1, Math.round(w * scale)),
    height: Math.max(1, Math.round(h * scale)),
  };
}


export function imageCard(record: ImageRecord, maxEdge = 560) {
  const { width, height } = fitCardSize(record.width, record.height, maxEdge);
  return baseElement("image", 0, 0, width, height, {
    fileId: record.fileId, scale: [1, 1], crop: null, status: "saved",
  });
}

export function htmlCard(html: { name: string; assetRef: string; size: number; sha256: string }) {
  return baseElement("embeddable", 0, 0, 720, 480, {
    strokeColor: "transparent",
    link: PRESENTATION_LINK_PREFIX + encodeURIComponent(html.assetRef),
    customData: { presentationName: html.name, size: html.size, version: html.sha256.slice(0, 12) },
  });
}

export function noteCard(markdown: string, title?: string, format: "markdown" | "text" = "markdown") {
  return baseElement("embeddable", 0, 0, 440, 340, {
    strokeColor: "transparent",
    link: NOTE_LINK,
    customData: { markdown, title, ...(format === "text" ? { textFormat: format } : {}) },
  });
}
