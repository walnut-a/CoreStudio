import { IMAGE_FILE_EXTENSIONS } from "./imageFormatProtocol";
import { isHtmlFile } from "./htmlPresentation";

export type DocumentKind = "markdown" | "attachment";
const linkPrefix = "https://file.corestudio.invalid/";
export const noteLink = "https://note.corestudio.invalid/markdown";
export const largeAttachmentBytes = 100 * 1024 * 1024;
export const isMarkdownName = (name: string) => /\.(md|markdown)$/i.test(name);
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
