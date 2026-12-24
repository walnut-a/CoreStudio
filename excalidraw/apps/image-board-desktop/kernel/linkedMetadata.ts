import { marked } from "marked";
import { parse, parseFragment, type DefaultTreeAdapterMap } from "parse5";
import { openRegularFileNoFollow, parseImageDimensions } from "./fsSafe";
import type { LinkedFileEntry, LinkedMetadata } from "./types";

function plainText(node: DefaultTreeAdapterMap["node"]): string {
  if ("value" in node) return node.value;
  if (!("childNodes" in node) || ["script", "style"].includes(node.nodeName)) return "";
  return node.childNodes.map(plainText).join("");
}

function documentTitle(source: string, kind: LinkedFileEntry["kind"]) {
  let text = "";
  if (kind === "html") {
    // Parse inert HTML, never a browser document. Ignore comments, scripts and SVG titles.
    const html = parse(source).childNodes.find(node => node.nodeName === "html");
    const head = html && "childNodes" in html && html.childNodes.find(node => node.nodeName === "head");
    const title = head && "childNodes" in head && head.childNodes.find(node => node.nodeName === "title");
    if (title) text = plainText(title);
  } else {
    const body = source.replace(/^---[ \t]*\r?\n[\s\S]*?\n---[ \t]*(?:\r?\n|$)/, "");
    const heading = marked.lexer(body).find(token => token.type === "heading");
    if (heading?.type === "heading" && heading.tokens) {
      text = plainText(parseFragment(marked.Parser.parseInline(heading.tokens)));
    }
  }
  const title = text.replace(/\s+/g, " ").trim();
  if (!title || title.length > 240 || /\uFFFD|^(?:untitled(?: document)?|document|index(?:\.html?)?|无标题(?:文档)?|未命名)$/i.test(title)) return;
  return title;
}

// Only called for visible list rows after resolving the file against the current grant.
export async function readLinkedMetadata(entry: LinkedFileEntry, fullPath: string): Promise<LinkedMetadata | undefined> {
  const { handle, stat } = await openRegularFileNoFollow(fullPath);
  try {
    if (entry.revision !== `${stat.size}:${stat.mtimeMs}`) return;
    const info = { id: entry.id, revision: entry.revision };
    const image = entry.kind === "image";
    const buffer = Buffer.alloc(Math.min(Number(stat.size), image ? 65536 : 16384));
    const { bytesRead } = await handle.read(buffer, 0, buffer.length, 0);
    const prefix = buffer.subarray(0, bytesRead);
    if (image) return { ...info, ...parseImageDimensions(prefix, entry.mimeType, false) };
    if (entry.kind !== "html" && entry.kind !== "markdown") return info;
    const source = new TextDecoder().decode(prefix);
    return { ...info, title: documentTitle(source, entry.kind) };
  } finally {
    await handle.close();
  }
}
