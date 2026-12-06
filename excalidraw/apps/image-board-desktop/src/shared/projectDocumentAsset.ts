import { IMAGE_FILE_EXTENSIONS } from "./imageFormatProtocol";
import { isHtmlFile } from "./htmlPresentation";

export type DocumentKind = "markdown" | "attachment";
export type CanvasFilePreviewKind =
  | "markdown"
  | "video"
  | "audio"
  | "pdf"
  | "text"
  | "attachment";
export const MEDIA_FILE_SCHEME = "corestudio-file";
const linkPrefix = "https://file.corestudio.invalid/";
export const noteLink = "https://note.corestudio.invalid/markdown";
export const largeAttachmentBytes = 100 * 1024 * 1024;
export const isMarkdownName = (name: string) => /\.(md|markdown)$/i.test(name);

const VIDEO_MIMES: Record<string, string> = {
  mp4: "video/mp4",
  m4v: "video/mp4",
  webm: "video/webm",
  mov: "video/quicktime",
};
const AUDIO_MIMES: Record<string, string> = {
  mp3: "audio/mpeg",
  wav: "audio/wav",
  m4a: "audio/mp4",
  ogg: "audio/ogg",
  flac: "audio/flac",
  aac: "audio/aac",
};
const TEXT_EXTENSIONS = new Set([
  "txt",
  "json",
  "csv",
  "yml",
  "yaml",
  "xml",
  "log",
  "toml",
  "ini",
]);

export function previewKindForFile(name: string): CanvasFilePreviewKind {
  if (isMarkdownName(name)) return "markdown";
  const ext = name.split(".").pop()?.toLowerCase() ?? "";
  if (ext in VIDEO_MIMES) return "video";
  if (ext in AUDIO_MIMES) return "audio";
  if (ext === "pdf") return "pdf";
  if (TEXT_EXTENSIONS.has(ext)) return "text";
  return "attachment";
}

export function previewMimeForFile(name: string): string | null {
  const ext = name.split(".").pop()?.toLowerCase() ?? "";
  if (ext in VIDEO_MIMES) return VIDEO_MIMES[ext];
  if (ext in AUDIO_MIMES) return AUDIO_MIMES[ext];
  if (ext === "pdf") return "application/pdf";
  return null;
}

export function defaultCardSizeForAsset(asset: string, name: string) {
  if (!isDocumentAsset(asset)) return { width: 640, height: 400 };
  switch (previewKindForFile(name)) {
    case "video":
      return { width: 640, height: 380 };
    case "pdf":
      return { width: 520, height: 680 };
    case "audio":
      return { width: 380, height: 124 };
    case "text":
      return { width: 420, height: 280 };
    case "markdown":
      return { width: 360, height: 222 };
    default:
      return { width: 360, height: 112 };
  }
}

export const documentKindForDrop = (name: string): DocumentKind | null => {
  const extension = name.split(".").pop()?.toLowerCase();
  if (
    isHtmlFile(name) ||
    IMAGE_FILE_EXTENSIONS.some((ext) => ext === extension) ||
    /\.(excalidraw|excalidrawlib)$/i.test(name)
  )
    return null;
  return isMarkdownName(name) ? "markdown" : "attachment";
};
const assetPattern =
  /^files\/[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}\/([^/\\\x00-\x1f]+)$/;
export const isDocumentAsset = (asset: string) => {
  const match = assetPattern.exec(asset);
  return !!match && match[1] !== "." && match[1] !== "..";
};
export const documentLink = (asset: string) =>
  linkPrefix + encodeURIComponent(asset);
export function documentAssetFromLink(link?: string | null) {
  if (!link?.startsWith(linkPrefix)) return null;
  try {
    const asset = decodeURIComponent(link.slice(linkPrefix.length));
    return isDocumentAsset(asset) ? asset : null;
  } catch {
    return null;
  }
}
export function markdownTitle(source: string) {
  return (
    source
      .match(/\S[^\r\n]*/)?.[0]
      .trim()
      .replace(/^#{1,6}\s+/, "")
      .slice(0, 80) || "Markdown"
  );
}
