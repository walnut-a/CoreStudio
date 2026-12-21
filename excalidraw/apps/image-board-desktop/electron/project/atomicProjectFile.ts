import fs from "fs/promises";
import { constants as fsConstants } from "node:fs";
import { randomUUID } from "node:crypto";
import path from "path";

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

// Copy-on-Write clone (APFS/Btrfs/XFS) with automatic fallback to standard copy.
export const copyFileExclusive = async (
  sourcePath: string,
  targetPath: string,
) => {
  await fs.mkdir(path.dirname(targetPath), { recursive: true });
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
) => {
  await fs.mkdir(path.dirname(targetPath), { recursive: true });
  const tempPath = path.join(
    path.dirname(targetPath),
    `${path.basename(targetPath)}.${randomUUID()}.tmp`,
  );
  try {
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
