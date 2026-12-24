import { createHash } from "node:crypto";
import fs from "node:fs/promises";
import path from "node:path";
import { marked } from "marked";
import { mapHtmlResources, mapStyleUrls, MAX_DOCUMENT_REWRITE, MAX_STYLE_BYTES, MAX_FONT_BYTES, STYLE_MIME_BY_EXT } from "./documentResources";
import {
  EXT_BY_IMAGE_MIME, IMAGE_MIME_BY_EXT, MAX_IMAGE_BYTES, copyFileVerifiedNoFollow,
  openRegularFileNoFollow, readHandleBounded, resolveInsideRoot,
} from "./fsSafe";
export type DocumentResolver = (name: string) => Promise<{ fullPath: string; entry: { mimeType: string } }>;
import type { ProjectRoom } from "./roomHub";
import { kernelError } from "./types";

const digest = (bytes: Buffer) => createHash("sha256").update(bytes).digest("hex");
const MAX_BUNDLE_BYTES = 128 * 1024 * 1024;
const MAX_MANIFEST_BYTES = 2 * 1024 * 1024;

// Immutable objects shared by copied documents, not separate canvas images.
async function bundleDir(room: ProjectRoom, create: boolean) {
  if(room.library) return room.library.directory();
  const assets = resolveInsideRoot(room.projectPath, room.data.meta.assetsDir);
  const dir = path.join(assets, "document-images");
  if (await fs.realpath(assets) !== assets) throw kernelError("FORBIDDEN", "Invalid assets directory.");
  if (create) await fs.mkdir(dir, { recursive: true });
  if (await fs.realpath(dir) !== dir) throw kernelError("FORBIDDEN", "Invalid document image directory.");
  return dir;
}

async function publish(dir: string, key: string, staged: string) {
  const target = path.join(dir, key);
  const existing = await openRegularFileNoFollow(target).catch((error: NodeJS.ErrnoException) => {
    if (error.code !== "ENOENT") throw error;
    return null;
  });
  if (!existing) {
    await fs.rename(staged, target);
    return;
  }
  // Never silently replace an externally modified resource in another document.
  const hash = createHash("sha256");
  const { handle, stat } = existing;
  try {
    if (stat.size <= MAX_IMAGE_BYTES) {
      for await (const chunk of handle.createReadStream({ end: MAX_IMAGE_BYTES })) hash.update(chunk);
      if (hash.digest("hex") === key.slice(0, 64)) return;
    }
  } finally { await handle.close(); }
  throw kernelError("CONFLICT", "项目文档资源已被外部修改。");
}

export async function copyDocumentResources(
  room: ProjectRoom, resolve: DocumentResolver,
  source: string, format: "markdown" | "html",
) {
  if (format === "markdown" && !source.includes("![") && !/<img\b/i.test(source)) return;
  if (Buffer.byteLength(source) > MAX_DOCUMENT_REWRITE) {
    throw kernelError("PAYLOAD_TOO_LARGE", "带图片的文档超过 1 MiB，暂不支持复制，请在关联目录中查看。");
  }
  const html = format === "html" ? source : marked.parse(source, { async: false, gfm: true, breaks: true });
  const names = new Set<string>();
  const collect = (relative: string) => {
    names.add(relative);
    if (names.size > 256) throw kernelError("PAYLOAD_TOO_LARGE", "文档关联资源超过 256 项。");
    return "";
  };
  mapHtmlResources(html, collect, format === "html");
  if (!names.size) return;
  await room.assertWritable();
  const dir = await bundleDir(room, true);
  const staging = await fs.mkdtemp(path.join(dir, ".import-"));
  const resources: Record<string, string> = Object.create(null);
  const staged = new Map<string, string>();
  try {
    let total = 0, indexOfFile = 0;
    for (const name of names) {
      if (room.closed) throw kernelError("CONFLICT", "项目已关闭。");
      const target = await resolve(name).catch(() => {
        throw kernelError("BAD_REQUEST", `文档资源缺失或未授权：${name}。未添加文档副本。`);
      });
      const mime = target.entry.mimeType;
      const ext = EXT_BY_IMAGE_MIME[mime] ?? path.extname(name).toLowerCase();
      const max = mime === "text/css" ? MAX_STYLE_BYTES : mime.startsWith("font/") ? MAX_FONT_BYTES : MAX_IMAGE_BYTES;
      const temp = path.join(staging, String(indexOfFile++));
      const { sha256, byteLength } = await copyFileVerifiedNoFollow(target.fullPath, temp, {
        maxBytes: Math.min(max, MAX_BUNDLE_BYTES - total), label: "文档资源",
      });
      if (!byteLength && mime !== "text/css") throw kernelError("BAD_REQUEST", `文档资源为空：${name}`);
      // Discover dependencies from the exact staged bytes. The Set iteration
      // visits newly collected images and fonts without copying duplicates.
      if (mime === "text/css") {
        const css = new TextDecoder("utf-8", { fatal: true }).decode(await fs.readFile(temp));
        mapStyleUrls(css, name, collect);
      }
      total += byteLength;
      const key = sha256 + ext;
      resources[name] = key;
      if (!staged.has(key)) staged.set(key, temp);
    }
    // Check every source before publishing; never delete objects shared by other imports.
    const manifest = Buffer.from(JSON.stringify(resources));
    if (manifest.length > MAX_MANIFEST_BYTES) throw kernelError("PAYLOAD_TOO_LARGE", "文档图片索引过大。");
    const bundle = digest(manifest);
    const index = path.join(staging, "index");
    await fs.writeFile(index, manifest, { flag: "wx" });
    await room.assertWritable();
    for (const [key, temp] of staged) await publish(dir, key, temp);
    await room.assertWritable();
    await publish(dir, `${bundle}.json`, index);
    return bundle;
  } finally {
    await fs.rm(staging, { recursive: true, force: true });
  }
}

// Transfer just the immutable dependencies named by one verified manifest.
// The clipboard carries an opaque handle, never a source path or a board token.
export class BundleClipboard {
  private readonly copies = new Map<string, { dir: string; bundle: string }>();

  async copy(room: ProjectRoom, bundle: string) {
    if (!/^[a-f0-9]{64}$/.test(bundle)) throw kernelError("BAD_REQUEST", "无效的文档索引。");
    const dir = await bundleDir(room, false);
    const token = crypto.randomUUID();
    this.copies.set(token, { dir, bundle });
    if (this.copies.size > 256) this.copies.delete(this.copies.keys().next().value!);
    return token;
  }

  async paste(room: ProjectRoom, bundle: string, token: string) {
    const source = this.copies.get(token);
    if (!source || source.bundle !== bundle || await fs.realpath(source.dir).catch(() => null) !== source.dir) {
      throw kernelError("BAD_REQUEST", "文档配图已不可用，请从来源项目重新复制。");
    }
    await room.assertWritable();
    const destination = await bundleDir(room, true);
    const index = bundle + ".json";
    const { handle } = await openRegularFileNoFollow(path.join(source.dir, index));
    let bytes: Buffer;
    try { bytes = await readHandleBounded(handle, MAX_MANIFEST_BYTES); }
    finally { await handle.close(); }
    if (digest(bytes) !== bundle) throw kernelError("CONFLICT", "文档图片索引已被修改。");
    const files = new Set(Object.values<string>(JSON.parse(bytes.toString("utf8"))));
    if (files.size > 256) throw kernelError("BAD_REQUEST", "文档配图过多。");
    const staging = await fs.mkdtemp(path.join(destination, ".paste-"));
    try {
      let remaining = MAX_BUNDLE_BYTES;
      for (const key of files) {
        if (typeof key !== "string" || !/^[a-f0-9]{64}\.[a-z0-9]+$/.test(key) || !IMAGE_MIME_BY_EXT[path.extname(key)]) {
          throw kernelError("BAD_REQUEST", "无效的文档配图。");
        }
        const temp = path.join(staging, key);
        const {byteLength} = await copyFileVerifiedNoFollow(path.join(source.dir, key), temp, {
          expectedSha256: key.slice(0, 64), maxBytes: Math.min(remaining, MAX_IMAGE_BYTES),
        });
        remaining -= byteLength;
        await publish(destination, key, temp);
      }
      await room.assertWritable();
      const temp = path.join(staging, index);
      await fs.writeFile(temp, bytes, { flag: "wx" });
      await publish(destination, index, temp);
    } finally {
      await fs.rm(staging, { recursive: true, force: true });
    }
  }
}

export async function resolveBundleResource(room: ProjectRoom, bundle: string, relative: string) {
  if (!/^[a-f0-9]{64}$/.test(bundle)) throw kernelError("BAD_REQUEST", "Invalid document bundle.");
  const dir = await bundleDir(room, false);
  const { handle } = await openRegularFileNoFollow(path.join(dir, `${bundle}.json`));
  try {
    const bytes = await readHandleBounded(handle, MAX_MANIFEST_BYTES);
    if (digest(bytes) !== bundle) throw kernelError("CONFLICT", "文档图片索引已被修改。");
    const id = JSON.parse(bytes.toString("utf8"))[relative];
    if (typeof id !== "string" || !/^[a-f0-9]{64}\.[a-z0-9]+$/.test(id)) throw kernelError("NOT_FOUND", "未收录此文档图片。");
    const ext = path.extname(id);
    const mimeType = IMAGE_MIME_BY_EXT[ext] ?? STYLE_MIME_BY_EXT[ext];
    if (!mimeType) throw kernelError("NOT_FOUND", "不支持的文档资源格式。");
    return { fullPath: path.join(dir, id), entry: { mimeType } };
  } finally { await handle.close(); }
}
