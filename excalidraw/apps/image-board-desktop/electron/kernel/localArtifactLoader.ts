import { createHash, randomUUID } from "node:crypto";
import { isUtf8 } from "node:buffer";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { safeOpenRegularFile } from "../project/safeFileAccess";
import { inspectImageDimensions } from "../agent/localImagePayload";
import { IMAGE_MIME_TYPE_BY_EXTENSION } from "../../src/shared/imageFormatProtocol";
import {
  MAX_HTML_ARTIFACT_BYTES,
  MAX_MARKDOWN_ARTIFACT_BYTES,
} from "../agent/agentWriteRequest";

const MAX_IMAGE_ARTIFACT_BYTES = 64 * 1024 * 1024;
const MAX_CACHED_MARKDOWN_TEXT_BYTES = 1024 * 1024;
const LOCAL_ARTIFACT_CACHE_LIMIT = 512;
const LOCAL_ARTIFACT_CACHE_MAX_BYTES = 16 * 1024 * 1024;
const MAX_LOCAL_IMAGE_BATCH_FILES = 32;
const LOCAL_IMAGE_BATCH_CONCURRENCY = 4;

const ALLOWED_HTML_EXTENSIONS = new Set([".html", ".htm"]);
const ALLOWED_MARKDOWN_EXTENSIONS = new Set([".md", ".markdown", ".txt"]);

const buildSensitiveRoots = (homes: string[]): string[] => {
  const roots = new Set<string>([
    "/etc",
    "/private/etc",
    "/var/db",
    "/private/var/db",
  ]);
  for (const home of homes) {
    if (!home) continue;
    roots.add(path.join(home, ".ssh"));
    roots.add(path.join(home, ".aws"));
    roots.add(path.join(home, ".gnupg"));
    roots.add(path.join(home, ".kube"));
    roots.add(path.join(home, "Library", "Keychains"));
  }
  return [...roots];
};

const matchesSensitiveRoots = (targetPath: string, roots: string[]): boolean => {
  const normalized = path.resolve(targetPath);
  return roots.some(
    (root) => normalized === root || normalized.startsWith(root + path.sep),
  );
};

const isSensitiveSourcePath = async (targetPath: string): Promise<boolean> => {
  const rawHome = os.homedir();
  const realHome = await fs.realpath(rawHome).catch(() => rawHome);
  const sensitiveRoots = buildSensitiveRoots(
    rawHome === realHome ? [rawHome] : [rawHome, realHome],
  );
  if (matchesSensitiveRoots(targetPath, sensitiveRoots)) {
    return true;
  }
  const resolvedParent = await fs
    .realpath(path.dirname(targetPath))
    .catch(() => null);
  if (resolvedParent) {
    const resolvedTarget = path.join(resolvedParent, path.basename(targetPath));
    if (matchesSensitiveRoots(resolvedTarget, sensitiveRoots)) {
      return true;
    }
  }
  return false;
};

const readHandleBounded = async (
  handle: fs.FileHandle,
  maxBytes: number,
  tooLargeMessage: string,
): Promise<Buffer> => {
  const chunks: Buffer[] = [];
  let total = 0;
  const chunkSize = Math.min(256 * 1024, maxBytes + 1);
  const scratch = Buffer.allocUnsafe(chunkSize);
  while (true) {
    const { bytesRead } = await handle.read(scratch, 0, chunkSize, null);
    if (bytesRead === 0) break;
    total += bytesRead;
    if (total > maxBytes) {
      throw badRequest(tooLargeMessage);
    }
    chunks.push(Buffer.from(scratch.subarray(0, bytesRead)));
  }
  return chunks.length === 1 ? chunks[0] : Buffer.concat(chunks, total);
};

export interface LocalArtifactMetadata {
  format: "html" | "markdown" | "image";
  sourcePath: string;
  sha256: string;
  byteLength: number;
}

interface CachedHtmlEntry {
  format: "html";
  sha256: string;
  byteLength: number;
}

interface CachedMarkdownEntry {
  format: "markdown";
  sha256: string;
  byteLength: number;
  text?: string;
}

interface CachedImageEntry {
  format: "image";
  sha256: string;
  byteLength: number;
  mimeType: string;
  width: number;
  height: number;
}

type LocalArtifactCacheEntry =
  | CachedHtmlEntry
  | CachedMarkdownEntry
  | CachedImageEntry;

const localArtifactCache = new Map<
  string,
  { entry: LocalArtifactCacheEntry; retainedBytes: number }
>();
let retainedCacheBytes = 0;

const estimateRetainedBytes = (entry: LocalArtifactCacheEntry) =>
  entry.format === "markdown" && entry.text
    ? Buffer.byteLength(entry.text, "utf8") * 2
    : 256;

const cacheGet = (key: string) => {
  const value = localArtifactCache.get(key);
  if (value) {
    localArtifactCache.delete(key);
    localArtifactCache.set(key, value);
  }
  return value?.entry;
};

const cacheSet = (key: string, entry: LocalArtifactCacheEntry) => {
  const existing = localArtifactCache.get(key);
  if (existing) {
    retainedCacheBytes -= existing.retainedBytes;
    localArtifactCache.delete(key);
  }
  const retainedBytes = estimateRetainedBytes(entry);
  localArtifactCache.set(key, { entry, retainedBytes });
  retainedCacheBytes += retainedBytes;
  while (
    localArtifactCache.size > LOCAL_ARTIFACT_CACHE_LIMIT ||
    retainedCacheBytes > LOCAL_ARTIFACT_CACHE_MAX_BYTES
  ) {
    const oldestKey = localArtifactCache.keys().next().value;
    if (!oldestKey) break;
    const oldest = localArtifactCache.get(oldestKey);
    localArtifactCache.delete(oldestKey);
    if (oldest) {
      retainedCacheBytes -= oldest.retainedBytes;
    }
  }
};

const hasNonWhitespaceByte = (bytes: Buffer) => {
  for (let i = 0; i < bytes.length; i += 1) {
    const b = bytes[i];
    if (b !== 0x20 && b !== 0x09 && b !== 0x0a && b !== 0x0d) {
      return true;
    }
  }
  return false;
};

const badRequest = (message: string) =>
  Object.assign(new Error(message), { code: "BAD_REQUEST" });

const stripUntrustedArtifactFields = (body: Record<string, unknown>) => {
  const {
    localArtifact: _localArtifact,
    localSourcePath: _localSourcePath,
    localContentHash: _localContentHash,
    contentHash: _contentHash,
    ...rest
  } = body;
  return rest;
};

const inferImageMimeType = (filePath: string) => {
  const ext = path.extname(filePath).toLowerCase().slice(1);
  const mime =
    IMAGE_MIME_TYPE_BY_EXTENSION[
      ext as keyof typeof IMAGE_MIME_TYPE_BY_EXTENSION
    ];
  if (!mime) {
    throw badRequest(`不支持的图片文件类型: .${ext}`);
  }
  return mime;
};

// When CLI/MCP runs on the same host as SyncKernel, deliver-artifact passes
// only a local absolute sourcePath instead of serializing multi-megabyte
// payloads through HTTP JSON / Base64.
// For HTML and Images, the kernel avoids decoding multi-MB UTF-16/Base64 strings
// completely: it validates & hashes raw buffers once (stat-cached) and copies
// straight to project assets via APFS/CoW clonefile.
export async function hydrateLocalArtifactBody(
  rawBody: Record<string, unknown>,
): Promise<Record<string, unknown>> {
  const body = stripUntrustedArtifactFields(rawBody);
  const sourcePath = body.sourcePath;
  if (typeof sourcePath !== "string" || !sourcePath.trim()) {
    return body;
  }
  if (!path.isAbsolute(sourcePath)) {
    throw badRequest("投递的本地文件路径必须为绝对路径。");
  }
  if (await isSensitiveSourcePath(sourcePath)) {
    throw badRequest("不允许从敏感系统或凭据目录直接投递本地文件。");
  }
  const format = body.format;

  if (format === "html") {
    if (typeof body.text === "string") return body;
    const ext = path.extname(sourcePath).toLowerCase();
    if (!ALLOWED_HTML_EXTENSIONS.has(ext)) {
      throw badRequest(`HTML 投递文件必须为 .html 或 .htm 后缀（当前: ${ext || "无后缀"}）。`);
    }
    const { handle, stat } = await safeOpenRegularFile(sourcePath).catch(() => {
      throw badRequest("无法读取待投递的本地文件。");
    });
    try {
      const size = Number(stat.size);
      if (size > MAX_HTML_ARTIFACT_BYTES) {
        throw badRequest("HTML 文件超过 128 MiB 上限。");
      }
      const sig = `html:${stat.dev}:${stat.ino}:${stat.size}:${stat.mtimeNs}:${stat.ctimeNs}`;
      const cached = cacheGet(sig);
      let sha256: string;
      let byteLength: number;
      if (cached && cached.format === "html") {
        sha256 = cached.sha256;
        byteLength = cached.byteLength;
      } else {
        const bytes = await readHandleBounded(
          handle,
          MAX_HTML_ARTIFACT_BYTES,
          "HTML 文件超过 128 MiB 上限。",
        );
        if (!isUtf8(bytes)) {
          throw badRequest("待投递文本文件必须为有效的 UTF-8 编码。");
        }
        if (!hasNonWhitespaceByte(bytes)) {
          throw badRequest("待投递文件内容不能为空。");
        }
        sha256 = createHash("sha256").update(bytes).digest("hex");
        byteLength = bytes.length;
        cacheSet(sig, { format: "html", sha256, byteLength });
      }
      const localArtifact: LocalArtifactMetadata = {
        format: "html",
        sourcePath,
        sha256,
        byteLength,
      };
      return {
        ...body,
        localArtifact,
        ...(!body.name ? { name: path.basename(sourcePath) } : {}),
      };
    } finally {
      await handle.close().catch(() => {});
    }
  }

  if (format === "markdown") {
    if (typeof body.text === "string") return body;
    const ext = path.extname(sourcePath).toLowerCase();
    if (!ALLOWED_MARKDOWN_EXTENSIONS.has(ext)) {
      throw badRequest(`Markdown 投递文件必须为 .md、.markdown 或 .txt 后缀（当前: ${ext || "无后缀"}）。`);
    }
    const { handle, stat } = await safeOpenRegularFile(sourcePath).catch(() => {
      throw badRequest("无法读取待投递的本地文件。");
    });
    try {
      const size = Number(stat.size);
      if (size > MAX_MARKDOWN_ARTIFACT_BYTES) {
        throw badRequest("Markdown 文件超过 16 MiB 上限。");
      }
      const sig = `md:${stat.dev}:${stat.ino}:${stat.size}:${stat.mtimeNs}:${stat.ctimeNs}`;
      const cached = cacheGet(sig);
      let text: string;
      let sha256: string;
      let byteLength: number;
      if (cached && cached.format === "markdown" && cached.text !== undefined) {
        text = cached.text;
        sha256 = cached.sha256;
        byteLength = cached.byteLength;
      } else {
        const bytes = await readHandleBounded(
          handle,
          MAX_MARKDOWN_ARTIFACT_BYTES,
          "Markdown 文件超过 16 MiB 上限。",
        );
        if (!isUtf8(bytes)) {
          throw badRequest("待投递文本文件必须为有效的 UTF-8 编码。");
        }
        text = bytes.toString("utf8");
        if (!text.trim()) {
          throw badRequest("待投递文件内容不能为空。");
        }
        sha256 = createHash("sha256").update(bytes).digest("hex");
        byteLength = bytes.length;
        cacheSet(sig, {
          format: "markdown",
          sha256,
          byteLength,
          ...(byteLength <= MAX_CACHED_MARKDOWN_TEXT_BYTES ? { text } : {}),
        });
      }
      const localArtifact: LocalArtifactMetadata = {
        format: "markdown",
        sourcePath,
        sha256,
        byteLength,
      };
      return {
        ...body,
        text,
        localArtifact,
      };
    } finally {
      await handle.close().catch(() => {});
    }
  }

  if (format === "image") {
    if (typeof body.dataBase64 === "string" && body.dataBase64.length > 0) {
      return body;
    }
    const inferredMimeType = inferImageMimeType(sourcePath);
    const { handle, stat } = await safeOpenRegularFile(sourcePath).catch(() => {
      throw badRequest("无法读取待投递的本地图片文件。");
    });
    try {
      const size = Number(stat.size);
      if (size > MAX_IMAGE_ARTIFACT_BYTES) {
        throw badRequest("待投递图片文件超过 64 MiB 上限。");
      }
      const sig = `img:${stat.dev}:${stat.ino}:${stat.size}:${stat.mtimeNs}:${stat.ctimeNs}:${inferredMimeType}`;
      const cached = cacheGet(sig);
      let sha256: string;
      let byteLength: number;
      let mimeType: string;
      let width: number;
      let height: number;
      if (cached && cached.format === "image") {
        sha256 = cached.sha256;
        byteLength = cached.byteLength;
        mimeType = cached.mimeType;
        width = cached.width;
        height = cached.height;
      } else {
        const buffer = await readHandleBounded(
          handle,
          MAX_IMAGE_ARTIFACT_BYTES,
          "待投递图片文件超过 64 MiB 上限。",
        );
        let inspection: { width: number; height: number; mimeType?: string };
        try {
          inspection = inspectImageDimensions({
            filePath: sourcePath,
            buffer,
            mimeType: inferredMimeType,
          });
        } catch (error) {
          throw badRequest(
            error instanceof Error ? error.message : "待投递图片格式无效。",
          );
        }
        sha256 = createHash("sha256").update(buffer).digest("hex");
        byteLength = buffer.length;
        mimeType = inspection.mimeType ?? inferredMimeType;
        width = inspection.width;
        height = inspection.height;
        cacheSet(sig, {
          format: "image",
          sha256,
          byteLength,
          mimeType,
          width,
          height,
        });
      }
      const localArtifact: LocalArtifactMetadata = {
        format: "image",
        sourcePath,
        sha256,
        byteLength,
      };
      // Spread caller metadata BEFORE kernel-verified fields so callers can
      // never overwrite localSourcePath, localContentHash, mimeType, or dimensions.
      return {
        ...body,
        fileId: randomUUID(),
        fileName: path.basename(sourcePath),
        mimeType,
        dataBase64: "",
        width,
        height,
        createdAt: new Date().toISOString(),
        localSourcePath: sourcePath,
        localContentHash: sha256,
        localArtifact,
      };
    } finally {
      await handle.close().catch(() => {});
    }
  }

  return body;
}

// Hydrate single or batched `/v1/scene/add-image` requests that pass local
// `sourcePath` references instead of Base64 payloads (zero-copy fast path).
export async function hydrateLocalImageBatchBody(
  rawBody: Record<string, unknown>,
): Promise<Record<string, unknown>> {
  const body = stripUntrustedArtifactFields(rawBody);
  if (typeof body.sourcePath === "string" && body.sourcePath.trim()) {
    const hydrated = await hydrateLocalArtifactBody({
      ...body,
      format: "image",
    });
    const { format: _fmt, ...rest } = hydrated;
    return rest;
  }
  if (Array.isArray(body.files) && body.files.length > 0) {
    const sourceFiles = body.files as unknown[];
    if (sourceFiles.length > MAX_LOCAL_IMAGE_BATCH_FILES) {
      throw badRequest(
        `单次批量写入图片不能超过 ${MAX_LOCAL_IMAGE_BATCH_FILES} 张。`,
      );
    }
    let changed = false;
    const nextFiles = new Array<unknown>(sourceFiles.length);
    let cursor = 0;
    const workers = Math.min(LOCAL_IMAGE_BATCH_CONCURRENCY, sourceFiles.length);
    await Promise.all(
      Array.from({ length: workers }, async () => {
        while (cursor < sourceFiles.length) {
          const index = cursor++;
          const item = sourceFiles[index];
          if (
            item &&
            typeof item === "object" &&
            !Array.isArray(item) &&
            typeof (item as Record<string, unknown>).sourcePath === "string" &&
            ((item as Record<string, unknown>).sourcePath as string).trim()
          ) {
            changed = true;
            const hydrated = await hydrateLocalArtifactBody({
              ...(item as Record<string, unknown>),
              format: "image",
            });
            const { format: _fmt, localArtifact: _la, ...rest } = hydrated;
            nextFiles[index] = rest;
          } else if (item && typeof item === "object" && !Array.isArray(item)) {
            nextFiles[index] = stripUntrustedArtifactFields(
              item as Record<string, unknown>,
            );
          } else {
            nextFiles[index] = item;
          }
        }
      }),
    );
    if (changed) {
      return {
        ...body,
        files: nextFiles,
      };
    }
  }
  return body;
}
