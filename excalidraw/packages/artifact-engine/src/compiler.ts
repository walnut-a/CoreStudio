// Node-only, opt-in. No filesystem resolver: all names refer to a host-provided
// virtual document rooted at the entry's directory. Nothing here runs the code.
import { parse } from "parse5";
import type { DefaultTreeAdapterMap } from "parse5";
import { linkModules } from "./modules";
import { localResourcePath } from "./resources";

export interface ArtifactInput {
  entry: string;
  files: ReadonlyMap<string, string>;
  // Static content served separately, under the same isolated origin.
  assets?: ReadonlySet<string>;
}

export interface CompilerOptions {
  // Trusted host code only. It provides React, JSX and createRoot to the frame.
  reactRuntime?: string;
  transform?: (name: string, source: string) => string;
}

export interface Diagnostic {
  code:
    | "denied"
    | "missing"
    | "package"
    | "unsupported"
    | "limit"
    | "syntax"
    | "invalid-json"
    | "runtime"
    | "compiler"
    | "missing-default";
  name?: string;
}
export interface ArtifactResult {
  html?: string;
  diagnostics: Diagnostic[];
  dependencies: string[];
}

const maxBytes = 1024 * 1024;

type Slot = { start: number; end: number; entry: string; source?: string };

function safeName(path: string) {
  const leaf = path.split("/").pop();
  return leaf && /^[\p{L}\p{N}_.@ -]{1,80}$/u.test(leaf) ? leaf : undefined;
}

export async function prepareArtifact(
  input: ArtifactInput,
  options: CompilerOptions = {}
): Promise<ArtifactResult> {
  const { entry, assets } = input;
  const issues = new Map<string, Diagnostic>();
  const dependencies = new Set<string>();
  function report(code: Diagnostic["code"], path?: string) {
    const name = path && safeName(path);
    if (issues.size < 16) issues.set(code + "/" + name, name ? { code, name } : { code });
  }
  function result(html?: string): ArtifactResult {
    return {
      ...(issues.size ? {} : { html }),
      diagnostics: [...issues.values()],
      dependencies: [...dependencies].sort(),
    };
  }
  if (input.files.size > 64 || (assets?.size ?? 0) > 256) {
    report("limit");
    return result();
  }
  // Keep a fixed allowlist and immutable string references across async transforms.
  const files = new Map(input.files);
  let size = 0;
  for (const [name, source] of files) {
    if (issues.size) break;
    if (localResourcePath(name) !== name) report("denied");
    const bytes = Buffer.byteLength(source);
    size += bytes;
    if (bytes > maxBytes || size > 4 * maxBytes) report("limit");
  }
  if (issues.size) return result();
  if (!entry || entry.includes("/") || localResourcePath(entry) !== entry) report("denied");
  else if (!files.has(entry)) report("missing", entry);
  if (issues.size) return result();
  const component = /\.[jt]sx$/.test(entry);
  let html = files.get(entry)!;
  let slot: Slot | undefined;

  if (component) {
    if (!options.reactRuntime) report("runtime");
    html = '<!doctype html><meta charset="utf-8"><div id="root"></div>';
    slot = { entry: "#mount", start: html.length, end: html.length };
  } else if (/\.html?$/i.test(entry)) {
    if (!/<(?:script|img|link|base)\b/i.test(html)) return result(html);
    const stack: DefaultTreeAdapterMap["node"][] = [parse(html, { sourceCodeLocationInfo: true })];
    while (stack.length && issues.size < 16) {
      const node = stack.pop()!;
      if ("childNodes" in node) for (const child of node.childNodes) stack.push(child);
      if (!("tagName" in node)) continue;
      const attr = (name: string) => node.attrs.find((a) => a.name === name)?.value;
      if (node.tagName === "base" && attr("href") !== undefined) report("unsupported");
      const src = attr("src");
      if (
        node.tagName === "img" ||
        (node.tagName === "link" && attr("rel")?.toLowerCase().split(/\s+/).includes("stylesheet"))
      ) {
        const url = node.tagName === "img" ? src : attr("href");
        if (!url || /^data:/i.test(url)) continue;
        const path = localResourcePath(url);
        if (!path) report("denied");
        else if (!assets?.has(path)) report("missing", path);
        else dependencies.add(path);
      }
      if (node.tagName !== "script") continue;
      const type = attr("type")?.trim().toLowerCase();
      if (type !== "module") {
        if (src !== undefined || type === "importmap") report("unsupported");
        continue;
      }
      const loc = node.sourceCodeLocation;
      if (
        slot ||
        !loc?.startTag ||
        !loc.endTag ||
        ["async", "integrity", "nonce", "crossorigin"].some((a) => attr(a) !== undefined)
      ) {
        report("unsupported");
        continue;
      }
      const path = src === undefined ? "#inline" : localResourcePath(src);
      if (!path) {
        report("denied");
        continue;
      }
      slot = {
        start: loc.startOffset,
        end: loc.endOffset,
        entry: path,
        source:
          src === undefined
            ? html.slice(loc.startTag.endOffset, loc.endTag.startOffset)
            : undefined,
      };
    }
  } else report("unsupported");
  if (issues.size || !slot) return result(html);
  const script = await linkModules(
    { entry, files, component, rootPath: slot.entry, inlineSource: slot.source },
    options,
    dependencies,
    report
  );
  if (!script || issues.size) return result();
  return result(html.slice(0, slot.start) + script + html.slice(slot.end));
}
