import path from "node:path";
import { parse, type DefaultTreeAdapterMap } from "parse5";
import postcss from "postcss";
import valueParser from "postcss-value-parser";

// CSS references start at the stylesheet's folder, but may never walk above
// the HTML document's directory. No scheme, absolute path or hidden component.
export function localResourcePath(source: string, stylesheet = ""): string | null {
  if (source.length > 1024) return null;
  let name: string;
  try {
    name = decodeURIComponent(source.trim().split(/[?#]/, 1)[0]);
  } catch {
    return null;
  }
  if (!name || /[:\\\x00-\x1f]/.test(name)) return null;
  const parts = stylesheet.split("/").slice(0, -1);
  for (const part of name.split("/")) {
    if (part === ".") continue;
    if (part === ".." && parts.length) {
      parts.pop();
      continue;
    }
    if (!part || part.startsWith(".")) return null;
    parts.push(part);
  }
  const result = parts.join("/");
  return result && result.length <= 1024 ? result : null;
}

type ResourceUrl = (relative: string) => string;

export function createResourceMapper(options: {
  image(extension: string): boolean;
  font(extension: string): boolean;
  maxStyleBytes: number;
  error(code: "style-size" | "invalid-style" | "style-count" | "document-count"): Error;
}) {
  // Parse declaration values, not comments, quoted examples or @import. Do not
  // attach a capability to a URL unless it is an image or an @font-face source.
  function mapStyleUrls(css: string, stylesheet: string, url: ResourceUrl) {
    if (!/url\(/i.test(css)) return css;
    if (Buffer.byteLength(css) > options.maxStyleBytes) throw options.error("style-size");
    let root;
    try {
      root = postcss.parse(css, { from: undefined });
    } catch {
      throw options.error("invalid-style");
    }
    let references = 0;
    root.walkDecls((decl) => {
      if (!/url\(/i.test(decl.value)) return;
      const font =
        decl.prop.toLowerCase() === "src" &&
        decl.parent?.type === "atrule" &&
        decl.parent.name.toLowerCase() === "font-face";
      const parsed = valueParser(decl.value);
      let changed = false;
      parsed.walk((node) => {
        if (node.type !== "function" || node.value.toLowerCase() !== "url") return;
        const ref = node.nodes[0];
        if (node.nodes.length !== 1 || (ref.type !== "string" && ref.type !== "word")) return false;
        const relative = localResourcePath(ref.value, stylesheet);
        if (!relative) return false;
        const ext = path.extname(relative).toLowerCase();
        if (font ? !options.font(ext) : !options.image(ext)) return false;
        if (++references > 256) throw options.error("style-count");
        node.nodes = [{ ...ref, type: "string", quote: '"', value: url(relative) }];
        changed = true;
        return false;
      });
      if (changed) decl.value = parsed.toString();
    });
    return root.toString();
  }

  // One traversal for import and display. Patch only selected attribute or style
  // spans, preserving scripts, whitespace, doctype and the stored original bytes.
  function mapHtmlResources(html: string, url: ResourceUrl, styles = true) {
    if (!/<img\b|<link\b|<style\b|style\s*=/i.test(html)) return html;
    const nodes: DefaultTreeAdapterMap["node"][] = [parse(html, { sourceCodeLocationInfo: true })];
    const edits: { start: number; end: number; value: string }[] = [];
    const elements: DefaultTreeAdapterMap["element"][] = [];
    while (nodes.length) {
      const node = nodes.pop()!;
      if ("childNodes" in node) for (const child of node.childNodes) nodes.push(child);
      if (!("tagName" in node)) continue;
      if (node.tagName === "base" && node.attrs.some((a) => a.name === "href")) return html;
      elements.push(node);
    }
    let count = 0;
    const resource = (relative: string) => {
      if (++count > 256) throw options.error("document-count");
      return url(relative);
    };
    for (const node of elements) {
      const loc = node.sourceCodeLocation;
      if (!loc) continue;
      const attr = (key: string) => node.attrs.find((a) => a.name === key)?.value;
      const sheet =
        styles &&
        node.tagName === "link" &&
        attr("rel")?.toLowerCase().split(/\s+/).includes("stylesheet");
      const key = sheet ? "href" : "src";
      const span = loc.attrs?.[key];
      if (span && (sheet || node.tagName === "img")) {
        const relative = localResourcePath(attr(key) ?? "");
        if (
          relative &&
          (sheet ? /\.css$/i.test(relative) : options.image(path.extname(relative).toLowerCase()))
        ) {
          edits.push({
            start: span.startOffset,
            end: span.endOffset,
            value: `${key}="${resource(relative)}"`,
          });
        }
      }
      if (!styles) continue;
      const inline = attr("style"),
        style = loc.attrs?.style;
      if (inline && style && /url\(/i.test(inline)) {
        const mapped = mapStyleUrls(inline, "", resource);
        if (mapped !== inline)
          edits.push({
            start: style.startOffset,
            end: style.endOffset,
            value: `style="${mapped
              .replaceAll("&", "&amp;")
              .replaceAll('"', "&quot;")
              .replaceAll("<", "&lt;")}"`,
          });
      }
      if (node.tagName === "style" && loc.startTag && loc.endTag) {
        const start = loc.startTag.endOffset,
          end = loc.endTag.startOffset;
        const raw = html.slice(start, end);
        const mapped = mapStyleUrls(raw, "", resource);
        if (mapped !== raw) edits.push({ start, end, value: mapped });
      }
    }
    let offset = 0;
    const result: string[] = [];
    for (const edit of edits.sort((a, b) => a.start - b.start)) {
      if (edit.start < offset) continue;
      result.push(html.slice(offset, edit.start), edit.value);
      offset = edit.end;
    }
    return result.join("") + html.slice(offset);
  }
  return { mapStyleUrls, mapHtmlResources };
}
