import { createHash, randomUUID } from "node:crypto";
import { isUtf8 } from "node:buffer";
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

const localArtifactCache = new Map<string, LocalArtifactCacheEntry>();

const cacheGet = (key: string) => {
  const value = localArtifactCache.get(key);
  if (value) {
    localArtifactCache.delete(key);
    localArtifactCache.set(key, value);
  }
  return value;
};

const cacheSet = (key: string, value: LocalArtifactCacheEntry) => {
  localArtifactCache.delete(key);
  localArtifactCache.set(key, value);
  while (localArtifactCache.size > LOCAL_ARTIFACT_CACHE_LIMIT) {
    const oldest = localArtifactCache.keys().next().value;
    if (!oldest) break;
    localArtifactCache.delete(oldest);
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
  body: Record<string, unknown>,
): Promise<Record<string, unknown>> {
  const sourcePath = body.sourcePath;
  if (typeof sourcePath !== "string" || !sourcePath.trim()) {
    return body;
  }
  if (!path.isAbsolute(sourcePath)) {
    throw badRequest("投递的本地文件路径必须为绝对路径。");
  }
  const format = body.format;

  if (format === "html") {
    if (typeof body.text === "string") return body;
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
        const bytes = await handle.readFile();
        if (bytes.length > MAX_HTML_ARTIFACT_BYTES) {
          throw badRequest("HTML 文件超过 128 MiB 上限。");
        }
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
        const bytes = await handle.readFile();
        if (bytes.length > MAX_MARKDOWN_ARTIFACT_BYTES) {
          throw badRequest("Markdown 文件超过 16 MiB 上限。");
        }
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
        const buffer = await handle.readFile();
        if (buffer.length > MAX_IMAGE_ARTIFACT_BYTES) {
          throw badRequest("待投递图片文件超过 64 MiB 上限。");
        }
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
      return {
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
        ...body,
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
  body: Record<string, unknown>,
): Promise<Record<string, unknown>> {
  if (typeof body.sourcePath === "string" && body.sourcePath.trim()) {
    const hydrated = await hydrateLocalArtifactBody({
      ...body,
      format: "image",
    });
    const { format: _fmt, ...rest } = hydrated;
    return rest;
  }
  if (Array.isArray(body.files) && body.files.length > 0) {
    let changed = false;
    const nextFiles = await Promise.all(
      body.files.map(async (item) => {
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
          return rest;
        }
        return item;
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
