import { fileURLToPath } from "node:url";
import { createHash, randomUUID } from "node:crypto";
import { constants as fsConstants } from "node:fs";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { kernelError } from "./types";

export const MAX_IMAGE_BYTES = 64 * 1024 * 1024;
export const MAX_HTML_BYTES = 128 * 1024 * 1024;
export const MAX_MARKDOWN_BYTES = 16 * 1024 * 1024;

export const IMAGE_MIME_BY_EXT: Record<string, string> = {
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".jfif": "image/jpeg",
  ".webp": "image/webp",
  ".gif": "image/gif",
  ".bmp": "image/bmp",
  ".svg": "image/svg+xml",
  ".avif": "image/avif",
  ".ico": "image/x-icon",
};

export const EXT_BY_IMAGE_MIME: Record<string, string> = {
  "image/png": ".png",
  "image/jpeg": ".jpg",
  "image/webp": ".webp",
  "image/gif": ".gif",
  "image/bmp": ".bmp",
  "image/svg+xml": ".svg",
  "image/avif": ".avif",
  "image/x-icon": ".ico",
};

export const ALLOWED_HTML_EXTS = new Set([".html", ".htm"]);
export const ALLOWED_MARKDOWN_EXTS = new Set([".md", ".markdown", ".txt"]);

export async function resolveDirectoryPath(rawDirPath: string, home = os.homedir()) {
  if (/^file:\/\//i.test(rawDirPath)) {
    try {
      const url = new URL(rawDirPath);
      if (url.hostname || url.search || url.hash) throw new Error();
      rawDirPath = fileURLToPath(url);
    } catch {
      throw kernelError("BAD_REQUEST", "请输入本地文件夹的完整路径。");
    }
  }
  if (rawDirPath.startsWith("~/")) rawDirPath = path.join(home, rawDirPath.slice(2));
  if (!path.isAbsolute(rawDirPath)) {
    throw kernelError("BAD_REQUEST", "请输入文件夹的绝对路径。");
  }
  return fs.realpath(rawDirPath).catch(() => path.resolve(rawDirPath));
}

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

const matchesAnyRoot = (target: string, roots: string[]): boolean => {
  const normalized = path.resolve(target);
  return roots.some(
    (root) => normalized === root || normalized.startsWith(root + path.sep),
  );
};

/** Checks both the lexical path and the realpath-resolved parent directory against sensitive OS/credential locations. */
export async function isSensitivePath(targetPath: string): Promise<boolean> {
  const rawHome = os.homedir();
  const realHome = await fs.realpath(rawHome).catch(() => rawHome);
  const roots = buildSensitiveRoots(
    rawHome === realHome ? [rawHome] : [rawHome, realHome],
  );
  if (matchesAnyRoot(targetPath, roots)) {
    return true;
  }
  const realParent = await fs
    .realpath(path.dirname(targetPath))
    .catch(() => null);
  if (realParent) {
    if (matchesAnyRoot(path.join(realParent, path.basename(targetPath)), roots)) {
      return true;
    }
  }
  return false;
}

/** Ensures a relative path stays strictly inside `rootDir` (no traversal, no absolute escape). */
export function resolveInsideRoot(rootDir: string, relativePath: string): string {
  const cleaned = relativePath.replace(/\\/g, "/");
  if (!cleaned || path.isAbsolute(cleaned)) {
    throw kernelError("BAD_REQUEST", `Invalid relative path: ${relativePath}`);
  }
  const resolvedRoot = path.resolve(rootDir);
  const resolved = path.resolve(resolvedRoot, cleaned);
  if (resolved !== resolvedRoot && !resolved.startsWith(resolvedRoot + path.sep)) {
    throw kernelError("FORBIDDEN", `Path escapes project root: ${relativePath}`);
  }
  return resolved;
}

/** Opens a regular file without following a final-component symlink and without blocking on FIFOs. */
export async function openRegularFileNoFollow(filePath: string) {
  const flags =
    fsConstants.O_RDONLY |
    (fsConstants.O_NOFOLLOW ?? 0) |
    (fsConstants.O_NONBLOCK ?? 0);
  const handle = await fs.open(filePath, flags);
  try {
    const stat = await handle.stat({ bigint: true });
    if (!stat.isFile()) {
      await handle.close().catch(() => {});
      throw kernelError("BAD_REQUEST", "Target path is not a regular file.");
    }
    return { handle, stat };
  } catch (error) {
    await handle.close().catch(() => {});
    throw error;
  }
}

/** Reads an already-opened FileHandle with a strict byte cap (immune to TOCTOU growth). */
export async function readHandleBounded(
  handle: fs.FileHandle,
  maxBytes: number,
  label = "File",
): Promise<Buffer> {
  const chunks: Buffer[] = [];
  let total = 0;
  const chunkSize = Math.min(256 * 1024, maxBytes + 1);
  const scratch = Buffer.allocUnsafe(chunkSize);
  while (true) {
    const { bytesRead } = await handle.read(scratch, 0, chunkSize, null);
    if (bytesRead === 0) break;
    total += bytesRead;
    if (total > maxBytes) {
      throw kernelError(
        "PAYLOAD_TOO_LARGE",
        `${label} exceeds maximum allowed size (${maxBytes} bytes).`,
      );
    }
    chunks.push(Buffer.from(scratch.subarray(0, bytesRead)));
  }
  return chunks.length === 1 ? chunks[0] : Buffer.concat(chunks, total);
}

/** Atomically writes bytes to `targetPath` via a sibling temp file + rename. */
export async function writeBufferAtomic(
  targetPath: string,
  data: Buffer | string,
  beforeReplace?: () => Promise<void>,
): Promise<void> {
  const dir = path.dirname(targetPath);
  if (!beforeReplace) await fs.mkdir(dir, { recursive: true });
  const tempPath = path.join(dir, `.${path.basename(targetPath)}.${randomUUID()}.tmp`);
  try {
    await fs.writeFile(tempPath, data);
    await beforeReplace?.();
    await fs.rename(tempPath, targetPath);
  } catch (error) {
    await fs.unlink(tempPath).catch(() => {});
    throw error;
  }
}

export async function writeJsonAtomic(
  targetPath: string,
  value: unknown,
): Promise<void> {
  await writeBufferAtomic(targetPath, JSON.stringify(value, null, 2));
}

/**
 * Copies a local regular file atomically to `destPath` without following symlinks,
 * verifying `maxBytes` and optional `expectedSha256` on the exact copied bytes.
 * Uses APFS/CoW clonefile when no hash verification is needed and file is untouched,
 * or streams directly from an O_NOFOLLOW handle into an atomic temp file.
 */
export async function copyFileVerifiedNoFollow(
  sourcePath: string,
  destPath: string,
  options: { maxBytes: number; expectedSha256?: string; label?: string },
): Promise<{ sha256: string; byteLength: number }> {
  if (await isSensitivePath(sourcePath)) {
    throw kernelError("FORBIDDEN", "Cannot read from sensitive system or credential directory.");
  }
  const destDir = path.dirname(destPath);
  await fs.mkdir(destDir, { recursive: true });
  const tempPath = path.join(destDir, `.${path.basename(destPath)}.${randomUUID()}.tmp`);
  const { handle, stat } = await openRegularFileNoFollow(sourcePath);
  try {
    if (Number(stat.size) > options.maxBytes) {
      throw kernelError(
        "PAYLOAD_TOO_LARGE",
        `${options.label ?? "File"} exceeds limit (${options.maxBytes} bytes).`,
      );
    }
    const out = await fs.open(tempPath, "wx", 0o644);
    const hash = createHash("sha256");
    let total = 0;
    const buf = Buffer.allocUnsafe(256 * 1024);
    try {
      while (true) {
        const { bytesRead } = await handle.read(buf, 0, buf.length, null);
        if (bytesRead === 0) break;
        total += bytesRead;
        if (total > options.maxBytes) {
          throw kernelError(
            "PAYLOAD_TOO_LARGE",
            `${options.label ?? "File"} grew beyond limit during copy.`,
          );
        }
        const slice = buf.subarray(0, bytesRead);
        hash.update(slice);
        await out.write(slice, 0, bytesRead, null);
      }
    } finally {
      await out.close().catch(() => {});
    }
    const sha256 = hash.digest("hex");
    if (options.expectedSha256 && sha256 !== options.expectedSha256) {
      throw kernelError("CONFLICT", "Source file changed while copying (hash mismatch).");
    }
    await fs.rename(tempPath, destPath);
    return { sha256, byteLength: total };
  } catch (error) {
    await fs.unlink(tempPath).catch(() => {});
    throw error;
  } finally {
    await handle.close().catch(() => {});
  }
}

export function isTempSystemDirectory(dirPath: string): boolean {
  const normalized = path.resolve(dirPath);
  const tmpRoots = [
    path.resolve(os.tmpdir()),
    "/tmp",
    "/private/tmp",
    "/var/folders",
    "/private/var/folders",
  ];
  return tmpRoots.some(
    (root) => normalized === root || normalized.startsWith(root + path.sep),
  );
}

/** Fast, zero-dependency binary header parser for PNG, JPEG, WebP, GIF, BMP, and SVG. */
export function parseImageDimensions(
  buffer: Buffer,
  mimeType: string,
  allowSvgFallback = true,
): { width: number; height: number } | null {
  if (buffer.length < 12) return null;

  // PNG
  if (
    buffer.length >= 24 &&
    buffer[0] === 0x89 &&
    buffer[1] === 0x50 &&
    buffer[2] === 0x4e &&
    buffer[3] === 0x47
  ) {
    const width = buffer.readUInt32BE(16);
    const height = buffer.readUInt32BE(20);
    return width > 0 && height > 0 ? { width, height } : null;
  }

  // GIF
  if (
    buffer.length >= 10 &&
    buffer[0] === 0x47 &&
    buffer[1] === 0x49 &&
    buffer[2] === 0x46
  ) {
    const width = buffer.readUInt16LE(6);
    const height = buffer.readUInt16LE(8);
    return width > 0 && height > 0 ? { width, height } : null;
  }

  // BMP
  if (buffer.length >= 26 && buffer[0] === 0x42 && buffer[1] === 0x4d) {
    const width = Math.abs(buffer.readInt32LE(18));
    const height = Math.abs(buffer.readInt32LE(22));
    return width > 0 && height > 0 ? { width, height } : null;
  }

  // WebP
  if (
    buffer.length >= 30 &&
    buffer.toString("ascii", 0, 4) === "RIFF" &&
    buffer.toString("ascii", 8, 12) === "WEBP"
  ) {
    const chunk = buffer.toString("ascii", 12, 16);
    if (chunk === "VP8X" && buffer.length >= 30) {
      const width = 1 + buffer.readUIntLE(24, 3);
      const height = 1 + buffer.readUIntLE(27, 3);
      return width > 0 && height > 0 ? { width, height } : null;
    }
    if (chunk === "VP8 " && buffer.length >= 30) {
      const width = buffer.readUInt16LE(26) & 0x3fff;
      const height = buffer.readUInt16LE(28) & 0x3fff;
      return width > 0 && height > 0 ? { width, height } : null;
    }
    if (chunk === "VP8L" && buffer.length >= 25) {
      const bits = buffer.readUInt32LE(21);
      const width = (bits & 0x3fff) + 1;
      const height = ((bits >> 14) & 0x3fff) + 1;
      return width > 0 && height > 0 ? { width, height } : null;
    }
  }

  // JPEG
  if (buffer[0] === 0xff && buffer[1] === 0xd8) {
    let offset = 2;
    while (offset + 4 < buffer.length) {
      if (buffer[offset] !== 0xff) break;
      const marker = buffer[offset + 1];
      offset += 2;
      if (marker === 0xd8 || marker === 0xd9 || marker === 0x01) continue;
      if (marker >= 0xd0 && marker <= 0xd7) continue;
      if (offset + 2 > buffer.length) break;
      const segmentLength = buffer.readUInt16BE(offset);
      if (segmentLength < 2 || offset + segmentLength > buffer.length) break;
      const isSof =
        (marker >= 0xc0 && marker <= 0xc3) ||
        (marker >= 0xc5 && marker <= 0xc7) ||
        (marker >= 0xc9 && marker <= 0xcb) ||
        (marker >= 0xcd && marker <= 0xcf);
      if (isSof && offset + 7 <= buffer.length) {
        const height = buffer.readUInt16BE(offset + 3);
        const width = buffer.readUInt16BE(offset + 5);
        return width > 0 && height > 0 ? { width, height } : null;
      }
      offset += segmentLength;
    }
  }

  // SVG
  if (mimeType === "image/svg+xml") {
    const head = buffer.subarray(0, Math.min(buffer.length, 4096)).toString("utf8");
    const svgMatch = head.match(/<svg\b[^>]*>/i);
    if (svgMatch) {
      const tag = svgMatch[0];
      const wMatch = tag.match(/\bwidth\s*=\s*["']\s*([0-9.]+)(?:px)?\s*["']/i);
      const hMatch = tag.match(/\bheight\s*=\s*["']\s*([0-9.]+)(?:px)?\s*["']/i);
      if (wMatch && hMatch) {
        const w = Math.round(Number(wMatch[1]));
        const h = Math.round(Number(hMatch[1]));
        if (w > 0 && h > 0) return { width: w, height: h };
      }
      const vbMatch = tag.match(
        /\bviewBox\s*=\s*["']\s*[-0-9.]+\s+[-0-9.]+\s+([0-9.]+)\s+([0-9.]+)\s*["']/i,
      );
      if (vbMatch) {
        const w = Math.round(Number(vbMatch[1]));
        const h = Math.round(Number(vbMatch[2]));
        if (w > 0 && h > 0) return { width: w, height: h };
      }
    }
    return allowSvgFallback ? { width: 800, height: 600 } : null;
  }

  return null;
}
