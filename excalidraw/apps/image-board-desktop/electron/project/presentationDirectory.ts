import fs from "node:fs/promises";
import path from "node:path";
import { isHtmlFile } from "../../src/shared/htmlPresentation";
import { resourceMime } from "./presentationPermissions";

export const PRESENTATION_IMPORT_MAX_DEPTH = 16;
export const PRESENTATION_IMPORT_MAX_FILES = 2000;
export const PRESENTATION_IMPORT_MAX_BYTES = 256 * 1024 * 1024;
export const PRESENTATION_IMPORT_SKIP_DIRS = new Set([
  "node_modules",
  "__MACOSX",
]);

export async function inspectPresentationDirectory(directory: string) {
  if (!(await fs.lstat(directory)).isDirectory())
    throw new Error("请选择演示文件夹");
  const root = await fs.realpath(directory);
  const entries: string[] = [];
  let bytes = 0;
  let files = 0;
  async function visit(dir: string, depth: number) {
    if (depth > PRESENTATION_IMPORT_MAX_DEPTH)
      throw new Error("文件夹层级过深，请选择更具体的演示目录");
    for (const item of await fs.readdir(dir, { withFileTypes: true })) {
      if (item.name.startsWith(".")) continue;
      if (item.isDirectory() && PRESENTATION_IMPORT_SKIP_DIRS.has(item.name))
        continue;
      const file = path.join(dir, item.name);
      if (item.isDirectory()) await visit(file, depth + 1);
      else if (item.isFile()) {
        const html = isHtmlFile(item.name);
        if (html) entries.push(file);
        if (html || resourceMime(item.name)) {
          files++;
          if (files > PRESENTATION_IMPORT_MAX_FILES)
            throw new Error("文件夹内资源文件过多，请选择更具体的演示目录");
          bytes += (await fs.stat(file)).size;
          if (bytes > PRESENTATION_IMPORT_MAX_BYTES)
            throw new Error("文件夹内资源总大小超过 256 MB 限制");
        }
      }
    }
  }
  await visit(root, 0);
  entries.sort();
  const preferred = entries.find(
    (entry) =>
      path.dirname(entry) === root &&
      /^index\.html?$/i.test(path.basename(entry)),
  );
  if (!entries.length) throw new Error("文件夹中没有 HTML 入口");
  return {
    root,
    entries,
    preferred: preferred ?? (entries.length === 1 ? entries[0] : undefined),
    bytes,
  };
}
