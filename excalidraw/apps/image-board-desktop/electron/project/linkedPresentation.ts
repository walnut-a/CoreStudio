import fs, { constants } from "node:fs/promises";
import path from "node:path";
import { sourceIdFromAsset } from "../../src/shared/linkedDirectories";
import { checkedSource } from "./linkedDirectoryScan";
import type { LinkedDirectoryStore } from "./linkedDirectories";
import {
  importHtmlPresentation,
  projectAssetsDirectory,
} from "./htmlPresentations";
import {
  externalGrant,
  resourceMime,
  presentationRevision,
} from "./presentationPermissions";

// Follow literal local references, without running third-party code or
// recursively importing a source tree. Unrelated siblings stay outside.
function dependencies(text: string, ext: string) {
  const result = new Set<string>();
  text = text.replace(/<!--[\s\S]*?-->/g, "").replace(/\/\*[\s\S]*?\*\//g, "");
  const collect = (pattern: RegExp, value = text) => {
    for (const match of value.matchAll(pattern))
      if (match[1]) result.add(match[1].trim().replaceAll("&amp;", "&"));
  };
  if (ext === ".html" || ext === ".htm" || ext === ".svg") {
    for (const [tag] of text.matchAll(
      /<(?:script|img|link|source|audio|video|image|use|track)\b[^>]*>/gi,
    )) {
      collect(/(?:\s|xlink:)(?:src|href|poster)\s*=\s*["']([^"']+)["']/gi, tag);
      collect(/(?:\s|xlink:)(?:src|href|poster)\s*=\s*([^\s"'<>]+)/gi, tag);
      for (const m of tag.matchAll(/\bsrcset\s*=\s*["']([^"']+)["']/gi)) {
        if (!m[1].startsWith("data:"))
          for (const item of m[1].split(","))
            result.add(item.trim().split(/\s+/)[0]);
      }
    }
  }
  collect(/(?:url\(\s*|@import\s+)["']([^"']+)["']/gi);
  collect(/url\(\s*([^"'()\s]+)\s*\)/gi);
  collect(
    /(?:\bfrom\s+|\bimport\s*(?:\(\s*)?|\bfetch\s*\(\s*|\bnew\s+(?:Worker|URL|Audio)\s*\(\s*|\.src\s*=\s*)["']([^"']+)["'](?!\s*\+)/g,
  );
  if (ext === ".gltf") collect(/"uri"\s*:\s*"([^"]+)"/g);
  return result;
}

export async function collectPresentation(
  store: LinkedDirectoryStore,
  asset: string,
) {
  const id = sourceIdFromAsset(asset);
  if (!id) throw new Error("请选择外部演示");
  const { file, root, dir } = store.get(id);
  if (file.kind !== "html") throw new Error("请选择 HTML 文件");
  const entry = await store.resolve(id);
  const revision = await presentationRevision(entry);
  // A folder chosen in the player defines '/' for this entry. Resolve the
  // copy against that same base even when the library root is higher up.
  const grant = await externalGrant(store.profile, store.project, asset).catch(
    () => null,
  );
  const base = grant?.folder ?? dir;
  const files = new Map<string, { source: string; revision: string }>();
  let total = 0,
    needsNetwork = false;
  const visit = async (source: string) => {
    const ext = path.extname(source).toLowerCase();
    if (
      ![".htm", ".html", ".js", ".mjs", ".css", ".svg", ".gltf"].includes(ext)
    )
      return;
    const handle = await fs.open(
      source,
      constants.O_RDONLY | constants.O_NOFOLLOW,
    );
    let text: string;
    try {
      text = await handle.readFile("utf8");
    } finally {
      await handle.close();
    }
    if (
      /https?:\/\//i.test(
        text.replace(/\bxmlns(?::\w+)?\s*=\s*["'][^"']*["']/gi, ""),
      )
    )
      needsNetwork = true;
    for (const url of dependencies(text, ext)) {
      if (!url || url.startsWith("#") || /^(?:data|blob):/i.test(url)) continue;
      if (/^(?:https?:)?\/\//i.test(url)) {
        needsNetwork = true;
        continue;
      }
      if (url.startsWith("/project-images/")) continue;
      let decoded: string;
      try {
        decoded = decodeURIComponent(url.split(/[?#]/)[0]);
      } catch {
        throw new Error("配套文件路径无效：" + url);
      }
      const candidate = decoded.startsWith("/")
        ? path.resolve(base, "." + decoded)
        : path.resolve(path.dirname(source), decoded);
      await include(candidate, url);
    }
  };
  const include = async (candidate: string, url: string) => {
    const relative = path.relative(base, candidate).split(path.sep).join("/");
    if (files.has(relative)) return;
    if (
      (root.singleFile &&
        (!grant || !Object.hasOwn(grant.manifest, relative))) ||
      !resourceMime(relative) ||
      relative.split("/").some((p) => p.startsWith(".") || p === "node_modules")
    )
      throw new Error("配套文件不在已关联目录中或格式不支持：" + url);
    const target = await checkedSource(base, relative).catch(() => {
      throw new Error("找不到配套文件或无法读取：" + relative);
    });
    total += (await fs.stat(target)).size;
    if (total > 256 * 1024 * 1024 || files.size >= 2000)
      throw new Error("配套文件超出单份演示的归档上限");
    const signature = await presentationRevision(target);
    if (root.singleFile && grant?.manifest[relative] !== signature)
      throw new Error("配套文件已变化，请重新授权");
    files.set(relative, { source: target, revision: signature });
    await visit(target);
  };
  await visit(entry);
  if (grant) {
    for (const resource of store.playedResources(id)) {
      const target = path.join(dir, resource);
      const relative = path.relative(base, target).split(path.sep).join("/");
      if (Object.hasOwn(grant.manifest, relative))
        await include(target, resource);
    }
  }
  const result = await importHtmlPresentation(
    store.project,
    entry,
    async (imported) => {
      if (files.size) {
        const bundle = path.join(
          await projectAssetsDirectory(store.project),
          "." + imported + ".files",
        );
        await fs.mkdir(bundle);
        for (const [relative, dependency] of files) {
          const target = path.join(bundle, relative);
          await fs.mkdir(path.dirname(target), { recursive: true });
          const local = await checkedSource(base, relative);
          const srcHandle = await fs.open(
            local,
            constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK,
          );
          try {
            const st = await srcHandle.stat({ bigint: true });
            if (
              !st.isFile() ||
              [st.dev, st.ino, st.size, st.ctimeNs].join("-") !==
                dependency.revision
            )
              throw new Error("配套文件已更新，请重新复制");
            const dstHandle = await fs.open(
              target,
              constants.O_WRONLY | constants.O_CREAT | constants.O_EXCL,
              0o600,
            );
            try {
              await dstHandle.writeFile(await srcHandle.readFile());
            } finally {
              await dstHandle.close();
            }
          } finally {
            await srcHandle.close();
          }
        }
        const prefix = path
          .relative(base, path.dirname(entry))
          .split(path.sep)
          .join("/");
        if (prefix)
          await fs.writeFile(path.join(bundle, ".entry-directory"), prefix);
      }
      if ((await presentationRevision(entry)) !== revision)
        throw new Error("演示已更新，请重新复制");
    },
  );
  return { kind: "html" as const, asset: result, needsNetwork };
}
