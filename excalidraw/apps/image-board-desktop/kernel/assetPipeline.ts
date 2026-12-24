import { createHash, randomUUID } from "node:crypto";
import fs from "node:fs/promises";
import path from "node:path";
import {
  ALLOWED_HTML_EXTS,
  EXT_BY_IMAGE_MIME,
  IMAGE_MIME_BY_EXT,
  MAX_HTML_BYTES,
  MAX_IMAGE_BYTES,
  copyFileVerifiedNoFollow,
  isSensitivePath,
  openRegularFileNoFollow,
  parseImageDimensions,
  readHandleBounded,
  resolveInsideRoot,
  writeBufferAtomic,
} from "./fsSafe";
import {pagePattern} from "./workspaceLibrary";
import type { ProjectRoom } from "./roomHub";
import {
  kernelError,
  type AssetRendition,
  type ImageRecord,
  type ImageCrop,
} from "./types";

export type RenditionGenerator = (input: {
  sourcePath: string;
  mimeType: string;
  maxDimension: number;
  crop?: ImageCrop;
}) => Promise<{ buffer: Buffer; mimeType: string; width: number; height: number } | null>;

export interface ResolvedAssetStream {
  filePath: string;
  mimeType: string;
  etag: string;
  size: number;
  actualRendition: AssetRendition;
  width: number;
  height: number;
}

const RENDITION_CAP: Record<Exclude<AssetRendition, "original">, number> = {
  thumb: 320,
  preview: 1280,
};

export class AssetPipeline {
  private readonly inflightRenditions = new Map<string, Promise<string | null>>();

  constructor(private readonly renditionGenerator?: RenditionGenerator) {}

  public async readReference(room: ProjectRoom, fileId: string, crop?: ImageCrop) {
    const record = room.data.imageRecords[fileId];
    if (!record) throw kernelError("NOT_FOUND", "参考图已丢失，请重新选择。");
    const sourcePath = resolveInsideRoot(room.projectPath, record.assetPath);
    if (crop) {
      const result = await this.renditionGenerator?.({
        sourcePath, crop, mimeType: record.mimeType, maxDimension: 2048,
      });
      if (!result?.buffer.length) throw kernelError("BAD_REQUEST", "无法读取裁剪区域，未发送原图。");
      return { mimeType: result.mimeType, dataBase64: result.buffer.toString("base64") };
    }
    const { handle } = await openRegularFileNoFollow(sourcePath);
    try {
      const bytes = await readHandleBounded(handle, MAX_IMAGE_BYTES, "参考图");
      if (!bytes.length) throw kernelError("BAD_REQUEST", "参考图为空。");
      return { mimeType: record.mimeType, dataBase64: bytes.toString("base64") };
    } finally {
      await handle.close();
    }
  }

  private sanitizeAssetName(rawName: string, fallbackExt: string): string {
    const base = path
      .basename(rawName)
      .replace(/[^a-zA-Z0-9._\-\u4e00-\u9fff]/g, "_")
      .slice(0, 80);
    return base || `asset${fallbackExt}`;
  }

  /**
   * Resolves a binary asset file path for HTTP streaming (with ETag & 3-tier cache).
   * Reuses both legacy v1 cache filenames (`<fileId>-<w>x<h>-320.png`) and v2 cache files.
   */
  public async resolveAsset(
    room: ProjectRoom,
    fileId: string,
    requested: AssetRendition,
    shared?:ImageRecord,
  ): Promise<ResolvedAssetStream> {
    const record = shared??room.data.imageRecords[fileId];
    if (!record) {
      throw kernelError("NOT_FOUND", `Image asset not found: ${fileId}`);
    }
    const originalPath = resolveInsideRoot(room.projectPath, record.assetPath);
    return this.resolveRendition(room, fileId, originalPath, record, requested);
  }

  public async resolveLinkedThumbnail(room: ProjectRoom, fullPath: string, mimeType: string) {
    const cacheId = "linked-" + createHash("sha256").update(fullPath).digest("hex").slice(0, 24);
    return this.resolveRendition(room, cacheId, fullPath, { width: 0, height: 0, mimeType }, "thumb");
  }

  private async resolveRendition(
    room: ProjectRoom,
    fileId: string,
    originalPath: string,
    record: Pick<ImageRecord, "mimeType" | "width" | "height" | "contentHash">,
    requested: AssetRendition,
  ): Promise<ResolvedAssetStream> {
    const origStat = await fs.lstat(originalPath).catch(() => null);
    if (!origStat || !origStat.isFile()) {
      throw kernelError("NOT_FOUND", `Image file missing on disk: ${fileId}`);
    }

    const revTag = record.contentHash
      ? record.contentHash.slice(0, 16)
      : `${origStat.size}-${Math.trunc(origStat.mtimeMs)}`;
    const maxEdge = Math.max(record.width || 0, record.height || 0);
    const isSvg = record.mimeType === "image/svg+xml";

    if (
      requested === "original" ||
      isSvg ||
      (maxEdge > 0 && maxEdge <= RENDITION_CAP[requested])
    ) {
      return {
        filePath: originalPath,
        mimeType: record.mimeType || "application/octet-stream",
        etag: `"${fileId}-${revTag}-original"`,
        size: origStat.size,
        actualRendition: "original",
        width: record.width,
        height: record.height,
      };
    }

    const cap = RENDITION_CAP[requested];
    const cacheSubdir = requested === "thumb" ? "thumbnails" : "previews";
    const cacheDir = path.join(room.projectPath, "cache", cacheSubdir);

    // 1) Try warm disk cache (v2 hash-tagged or legacy v1 `<fileId>-<w>x<h>-<cap>.png`)
    const cachedHit = await this.findCachedRendition(
      cacheDir,
      fileId,
      revTag,
      record.width,
      record.height,
      cap,
    );
    if (cachedHit) {
      return {
        filePath: cachedHit.filePath,
        mimeType: cachedHit.mimeType,
        etag: `"${fileId}-${revTag}-${requested}"`,
        size: cachedHit.size,
        actualRendition: requested,
        width: record.width,
        height: record.height,
      };
    }

    // 2) Generate rendition on-demand if a decoder is attached (deduped in-flight)
    if (this.renditionGenerator) {
      const genKey = `${room.projectPath}\0${fileId}\0${revTag}\0${requested}`;
      let pending = this.inflightRenditions.get(genKey);
      if (!pending) {
        pending = this.generateAndCacheRendition({
          originalPath,
          mimeType: record.mimeType,
          cacheDir,
          fileId,
          revTag,
          cap,
        }).finally(() => {
          if (this.inflightRenditions.get(genKey) === pending) {
            this.inflightRenditions.delete(genKey);
          }
        });
        this.inflightRenditions.set(genKey, pending);
      }
      const generatedPath = await pending;
      if (generatedPath) {
        const st = await fs.stat(generatedPath).catch(() => null);
        if (st && st.isFile()) {
          const ext = path.extname(generatedPath).toLowerCase();
          return {
            filePath: generatedPath,
            mimeType: IMAGE_MIME_BY_EXT[ext] ?? "image/jpeg",
            etag: `"${fileId}-${revTag}-${requested}"`,
            size: st.size,
            actualRendition: requested,
            width: record.width,
            height: record.height,
          };
        }
      }
    }

    // 3) Clean fallback to original (never returns broken/empty payload)
    return {
      filePath: originalPath,
      mimeType: record.mimeType || "application/octet-stream",
      etag: `"${fileId}-${revTag}-original"`,
      size: origStat.size,
      actualRendition: "original",
      width: record.width,
      height: record.height,
    };
  }

  private async findCachedRendition(
    cacheDir: string,
    fileId: string,
    revTag: string,
    width: number,
    height: number,
    cap: number,
  ): Promise<{ filePath: string; mimeType: string; size: number } | null> {
    const candidates = [
      `${fileId}-${revTag}-${cap}.webp`,
      `${fileId}-${revTag}-${cap}.jpg`,
      `${fileId}-${revTag}-${cap}.png`,
      // Legacy v1 cache naming (`<fileId>-<w>x<h>-320.png`)
      ...(width > 0 && height > 0
        ? [
            `${fileId}-${width}x${height}-${cap}.png`,
            `${fileId}-${width}x${height}-${cap}.jpg`,
            `${fileId}-${width}x${height}-${cap}.webp`,
          ]
        : []),
    ];
    for (const name of candidates) {
      const candidatePath = path.join(cacheDir, name);
      const st = await fs.stat(candidatePath).catch(() => null);
      if (st && st.isFile() && st.size > 0) {
        const ext = path.extname(name).toLowerCase();
        return {
          filePath: candidatePath,
          mimeType: IMAGE_MIME_BY_EXT[ext] ?? "image/png",
          size: st.size,
        };
      }
    }
    return null;
  }

  private async generateAndCacheRendition(input: {
    originalPath: string;
    mimeType: string;
    cacheDir: string;
    fileId: string;
    revTag: string;
    cap: number;
  }): Promise<string | null> {
    if (!this.renditionGenerator) return null;
    try {
      const rendered = await this.renditionGenerator({
        sourcePath: input.originalPath,
        mimeType: input.mimeType,
        maxDimension: input.cap,
      });
      if (!rendered || rendered.buffer.length === 0) return null;
      const ext = EXT_BY_IMAGE_MIME[rendered.mimeType] ?? ".jpg";
      const target = path.join(
        input.cacheDir,
        `${input.fileId}-${input.revTag}-${input.cap}${ext}`,
      );
      await writeBufferAtomic(target, rendered.buffer);
      return target;
    } catch {
      return null;
    }
  }

  /** Safely resolves a local HTML presentation file inside the project for sandboxed streaming. */
  public async openPresentationHtml(
    room: ProjectRoom,
    assetRef: string,
  ): Promise<{ handle: fs.FileHandle; size: number; filePath: string }> {
    const cleaned = assetRef.replace(/^\/+/, "");
    const ext = path.extname(cleaned).toLowerCase();
    if (!ALLOWED_HTML_EXTS.has(ext)) {
      throw kernelError("BAD_REQUEST", `Unsupported presentation extension: ${ext}`);
    }
    if (room.library) {
      const match = pagePattern.exec(assetRef);
      if (!match) throw kernelError("NOT_FOUND", "网页不存在。");
      const filePath = path.join(await room.library.directory(), match[2] + ".html");
      const { handle, stat } = await openRegularFileNoFollow(filePath);
      return { handle, size: Number(stat.size), filePath };
    }
    const candidates = cleaned.includes("/")
      ? [cleaned]
      : [
          path.join(room.data.meta.assetsDir, "presentations", cleaned),
          path.join(room.data.meta.assetsDir, cleaned),
        ];
    for (const rel of candidates) {
      const fullPath = resolveInsideRoot(room.projectPath, rel);
      try {
        const { handle, stat } = await openRegularFileNoFollow(fullPath);
        return { handle, size: Number(stat.size), filePath: fullPath };
      } catch (error) {
        if ((error as NodeJS.ErrnoException)?.code === "ENOENT") continue;
        throw error;
      }
    }
    throw kernelError("NOT_FOUND", `Presentation asset not found: ${assetRef}`);
  }

  public async ingestImageFromFile(
    room: ProjectRoom,
    sourcePath: string,
    metadata: Partial<ImageRecord> = {},
  ): Promise<ImageRecord> {
    const record = await this.prepareImageFromFile(room, sourcePath, metadata);
    await room.mergeImageRecords({ [record.fileId]: record });
    return record;
  }

  /** Copy and validate a local image. The caller publishes the record on commit. */
  public async prepareImageFromFile(
    room: ProjectRoom,
    sourcePath: string,
    metadata: Partial<ImageRecord> = {},
  ): Promise<ImageRecord> {
    if (!path.isAbsolute(sourcePath)) {
      throw kernelError("BAD_REQUEST", `Image path must be absolute: ${sourcePath}`);
    }
    const resolved = path.resolve(sourcePath);
    if (await isSensitivePath(resolved)) {
      throw kernelError("FORBIDDEN", "Cannot ingest files from sensitive system directories.");
    }
    const ext = path.extname(resolved).toLowerCase();
    const mimeType = IMAGE_MIME_BY_EXT[ext];
    if (!mimeType) {
      throw kernelError("BAD_REQUEST", `Unsupported image extension: ${ext || "(none)"}`);
    }

    // Read small header (or full SVG up to limit) to verify image dimensions before copying
    const { handle, stat } = await openRegularFileNoFollow(resolved);
    let dims: { width: number; height: number } | null = null;
    try {
      const size = Number(stat.size);
      if (size === 0) {
        throw kernelError("BAD_REQUEST", "Image file is empty.");
      }
      if (size > MAX_IMAGE_BYTES) {
        throw kernelError("PAYLOAD_TOO_LARGE", "Image exceeds 64 MiB limit.");
      }
      const headerLen = Math.min(size, mimeType === "image/svg+xml" ? 65536 : 131072);
      const headerBuf = Buffer.allocUnsafe(headerLen);
      const { bytesRead } = await handle.read(headerBuf, 0, headerLen, 0);
      dims = parseImageDimensions(headerBuf.subarray(0, bytesRead), mimeType);
      if (!dims) {
        // Fallback: read bounded full buffer for JPEGs with large EXIF headers
        const rest = await readHandleBounded(handle, MAX_IMAGE_BYTES, "Image");
        dims = parseImageDimensions(
          Buffer.concat([headerBuf.subarray(0, bytesRead), rest]),
          mimeType,
        );
      }
    } finally {
      await handle.close().catch(() => {});
    }

    const fileId = randomUUID();
    const timestamp = new Date().toISOString().replace(/[:.]/g, "-");
    const assetRelPath = path.posix.join(
      room.data.meta.assetsDir,
      `${timestamp}_${fileId}${ext}`,
    );
    await room.assertWritable();
    if(room.library) return room.library.image(resolved,{...metadata,fileId,fileName:path.basename(resolved),assetPath:"",mimeType,width:dims?.width??1024,height:dims?.height??1024,createdAt:new Date().toISOString()},MAX_IMAGE_BYTES);
    const destPath = resolveInsideRoot(room.projectPath, assetRelPath);
    const { sha256 } = await copyFileVerifiedNoFollow(resolved, destPath, {
      maxBytes: MAX_IMAGE_BYTES,
      label: "Image",
    });

    const record: ImageRecord = {
      ...metadata,
      fileId,
      fileName: path.basename(resolved),
      assetPath: assetRelPath,
      mimeType,
      width: dims?.width ?? 1024,
      height: dims?.height ?? 1024,
      contentHash: sha256,
      createdAt: new Date().toISOString(),
    };
    return record;
  }

  /** Direct binary image ingest (used by HTTP binary upload & AI Image Generation). */
  public async ingestImageFromBuffer(
    room: ProjectRoom,
    input: {
      buffer: Buffer;
      mimeType: string;
      fileName?: string;
      metadata?: Partial<ImageRecord>;
    },
  ): Promise<ImageRecord> {
    if (input.buffer.length === 0) {
      throw kernelError("BAD_REQUEST", "Image buffer is empty.");
    }
    if (input.buffer.length > MAX_IMAGE_BYTES) {
      throw kernelError("PAYLOAD_TOO_LARGE", "Image exceeds 64 MiB limit.");
    }
    const ext = EXT_BY_IMAGE_MIME[input.mimeType] ?? ".png";
    const dims = parseImageDimensions(input.buffer, input.mimeType);
    const sha256 = createHash("sha256").update(input.buffer).digest("hex");
    const fileId = randomUUID();
    const timestamp = new Date().toISOString().replace(/[:.]/g, "-");
    const assetRelPath = path.posix.join(
      room.data.meta.assetsDir,
      `${timestamp}_${fileId}${ext}`,
    );
    await room.assertWritable();
    if(room.library) {
      const record=await room.library.image(input.buffer,{...input.metadata,fileId,fileName:input.fileName||sha256+ext,assetPath:"",mimeType:input.mimeType,width:dims?.width??1024,height:dims?.height??1024,createdAt:new Date().toISOString()},MAX_IMAGE_BYTES);
      await room.mergeImageRecords({[record.fileId]:record});return record;
    }
    const destPath = resolveInsideRoot(room.projectPath, assetRelPath);
    await writeBufferAtomic(destPath, input.buffer);

    const record: ImageRecord = {
      ...(input.metadata ?? {}),
      fileId,
      fileName: input.fileName || `${fileId}${ext}`,
      assetPath: assetRelPath,
      mimeType: input.mimeType,
      width: dims?.width ?? 1024,
      height: dims?.height ?? 1024,
      contentHash: sha256,
      createdAt: new Date().toISOString(),
    };
    await room.mergeImageRecords({ [fileId]: record });
    return record;
  }

  /** Zero-copy local HTML ingest up to 128 MiB into `assets/presentations/`. */
  public async ingestHtmlFromFile(
    room: ProjectRoom,
    sourcePath: string,
    preferredName?: string,
  ): Promise<{ assetRef: string; name: string; size: number; sha256: string }> {
    if (!path.isAbsolute(sourcePath)) {
      throw kernelError("BAD_REQUEST", `HTML path must be absolute: ${sourcePath}`);
    }
    const resolved = path.resolve(sourcePath);
    if (await isSensitivePath(resolved)) {
      throw kernelError("FORBIDDEN", "Cannot ingest HTML from sensitive directories.");
    }
    const ext = path.extname(resolved).toLowerCase();
    if (!ALLOWED_HTML_EXTS.has(ext)) {
      throw kernelError("BAD_REQUEST", `HTML file must end with .html or .htm (got ${ext || "none"}).`);
    }
    const displayName = preferredName?.trim() || path.basename(resolved);
    const safeStem = this.sanitizeAssetName(displayName, ".html").replace(/\.html?$/i, "");
    const assetName = `${safeStem}-${randomUUID().slice(0, 8)}.html`;
    const relPath = path.posix.join(
      room.data.meta.assetsDir,
      "presentations",
      assetName,
    );
    await room.assertWritable();
    if(room.library)return room.library.html(resolved,displayName,MAX_HTML_BYTES);
    const destPath = resolveInsideRoot(room.projectPath, relPath);
    const { sha256, byteLength } = await copyFileVerifiedNoFollow(resolved, destPath, {
      maxBytes: MAX_HTML_BYTES,
      label: "HTML",
    });
    if (byteLength === 0) {
      await fs.unlink(destPath).catch(() => {});
      throw kernelError("BAD_REQUEST", "HTML file must not be empty.");
    }
    return { assetRef: assetName, name: displayName, size: byteLength, sha256 };
  }

  /** Writes inline HTML source up to 128 MiB into `assets/presentations/`. */
  public async ingestHtmlFromString(
    room: ProjectRoom,
    source: string,
    preferredName = "presentation.html",
    documentBundle?: string,
  ): Promise<{ assetRef: string; name: string; size: number; sha256: string }> {
    if (!source.trim()) {
      throw kernelError("BAD_REQUEST", "HTML source must not be empty.");
    }
    const buf = Buffer.from(source, "utf8");
    if (buf.length > MAX_HTML_BYTES) {
      throw kernelError("PAYLOAD_TOO_LARGE", "HTML source exceeds 128 MiB limit.");
    }
    const safeStem = this.sanitizeAssetName(preferredName, ".html").replace(/\.html?$/i, "");
    const stem = documentBundle ? `bundle-${documentBundle}` : safeStem;
    const assetName = `${stem}-${randomUUID().slice(0, 8)}.html`;
    const relPath = path.posix.join(
      room.data.meta.assetsDir,
      "presentations",
      assetName,
    );
    await room.assertWritable();
    if(room.library)return room.library.html(buf,preferredName,MAX_HTML_BYTES,documentBundle);
    const destPath = resolveInsideRoot(room.projectPath, relPath);
    await writeBufferAtomic(destPath, buf);
    const sha256 = createHash("sha256").update(buf).digest("hex");
    return { assetRef: assetName, name: preferredName, size: buf.length, sha256 };
  }
}
