import fs from "fs/promises";
import { constants as fsConstants } from "node:fs";
import { createHash, randomUUID } from "node:crypto";
import path from "path";

export interface VerifiedCopyOptions {
  expectedSha256?: string;
  maxBytes?: number;
}

const isCloneUnsupported = (error: unknown) => {
  const code = (error as NodeJS.ErrnoException | undefined)?.code;
  return (
    code === "ENOTSUP" ||
    code === "EXDEV" ||
    code === "EINVAL" ||
    code === "ENOSYS" ||
    code === "EOPNOTSUPP" ||
    code === "EPERM"
  );
};

// Safely copy a local source file opened via O_NOFOLLOW into `destPath` while
// enforcing a hard byte cap and verifying SHA-256 against the pre-validated hash.
// Eliminates symlink / content-swap TOCTOU between validation and copy.
const streamVerifiedNoFollowToTemp = async (
  sourcePath: string,
  tempPath: string,
  options: VerifiedCopyOptions,
) => {
  const srcHandle = await fs.open(
    sourcePath,
    fsConstants.O_RDONLY | fsConstants.O_NOFOLLOW | fsConstants.O_NONBLOCK,
  );
  let dstHandle: fs.FileHandle | null = null;
  try {
    const stat = await srcHandle.stat();
    if (!stat.isFile()) {
      throw Object.assign(new Error("待复制的本地源路径不是普通文件。"), {
        code: "BAD_REQUEST",
      });
    }
    if (options.maxBytes !== undefined && stat.size > options.maxBytes) {
      throw Object.assign(new Error("待复制的本地源文件超出大小上限。"), {
        code: "BAD_REQUEST",
      });
    }
    dstHandle = await fs.open(tempPath, "wx");
    const hash = options.expectedSha256 ? createHash("sha256") : null;
    const scratch = Buffer.allocUnsafe(256 * 1024);
    let total = 0;
    while (true) {
      const { bytesRead } = await srcHandle.read(
        scratch,
        0,
        scratch.length,
        null,
      );
      if (bytesRead === 0) break;
      total += bytesRead;
      if (options.maxBytes !== undefined && total > options.maxBytes) {
        throw Object.assign(new Error("待复制的本地源文件超出大小上限。"), {
          code: "BAD_REQUEST",
        });
      }
      const slice = scratch.subarray(0, bytesRead);
      hash?.update(slice);
      let written = 0;
      while (written < slice.length) {
        const res = await dstHandle.write(
          slice,
          written,
          slice.length - written,
        );
        written += res.bytesWritten;
      }
    }
    if (hash && options.expectedSha256) {
      const actual = hash.digest("hex");
      if (actual !== options.expectedSha256) {
        throw Object.assign(
          new Error("待投递的本地文件在复制期间发生变化，已中止写入。"),
          { code: "BAD_REQUEST" },
        );
      }
    }
  } finally {
    await dstHandle?.close().catch(() => undefined);
    await srcHandle.close().catch(() => undefined);
  }
};

// Copy-on-Write clone (APFS/Btrfs/XFS) with automatic fallback to standard copy,
// or O_NOFOLLOW + SHA-256 verified streaming copy when integrity options are given.
export const copyFileExclusive = async (
  sourcePath: string,
  targetPath: string,
  options?: VerifiedCopyOptions,
) => {
  await fs.mkdir(path.dirname(targetPath), { recursive: true });
  if (options?.expectedSha256 || options?.maxBytes !== undefined) {
    const tempPath = path.join(
      path.dirname(targetPath),
      `${path.basename(targetPath)}.${randomUUID()}.tmp`,
    );
    try {
      await streamVerifiedNoFollowToTemp(sourcePath, tempPath, options);
      // Hard-link fails with EEXIST if targetPath already exists (exclusive semantics).
      await fs.link(tempPath, targetPath);
    } finally {
      await fs.unlink(tempPath).catch(() => undefined);
    }
    return;
  }
  try {
    await fs.copyFile(
      sourcePath,
      targetPath,
      fsConstants.COPYFILE_EXCL | fsConstants.COPYFILE_FICLONE,
    );
  } catch (error) {
    if (!isCloneUnsupported(error)) throw error;
    await fs.copyFile(sourcePath, targetPath, fsConstants.COPYFILE_EXCL);
  }
};

export const copyFileAtomic = async (
  sourcePath: string,
  targetPath: string,
  options?: VerifiedCopyOptions,
) => {
  await fs.mkdir(path.dirname(targetPath), { recursive: true });
  const tempPath = path.join(
    path.dirname(targetPath),
    `${path.basename(targetPath)}.${randomUUID()}.tmp`,
  );
  try {
    if (options?.expectedSha256 || options?.maxBytes !== undefined) {
      await streamVerifiedNoFollowToTemp(sourcePath, tempPath, options);
    } else {
      try {
        await fs.copyFile(
          sourcePath,
          tempPath,
          fsConstants.COPYFILE_EXCL | fsConstants.COPYFILE_FICLONE,
        );
      } catch (error) {
        if (!isCloneUnsupported(error)) throw error;
        await fs.copyFile(sourcePath, tempPath, fsConstants.COPYFILE_EXCL);
      }
    }
    await fs.rename(tempPath, targetPath);
  } catch (error) {
    await fs.unlink(tempPath).catch(() => undefined);
    throw error;
  }
};

const writeAtomic = async (
  filePath: string,
  value: string | Buffer,
  mode?: number,
) => {
  await fs.mkdir(path.dirname(filePath), { recursive: true });
  const tempPath = path.join(
    path.dirname(filePath),
    `${path.basename(filePath)}.${randomUUID()}.tmp`,
  );

  try {
    await fs.writeFile(tempPath, value, { mode, flag: "wx" });
    await fs.rename(tempPath, filePath);
  } catch (error) {
    await fs.unlink(tempPath).catch(() => undefined);
    throw error;
  }
};

export const writeTextAtomic = (
  filePath: string,
  value: string,
  mode?: number,
) => writeAtomic(filePath, value, mode);

export const writeJsonAtomic = (filePath: string, value: unknown) =>
  writeTextAtomic(filePath, JSON.stringify(value, null, 2));

export const writeBufferAtomic = (filePath: string, value: Buffer) =>
  writeAtomic(filePath, value);
