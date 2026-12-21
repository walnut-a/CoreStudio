import { constants } from "node:fs";
import fs from "node:fs/promises";
import path from "node:path";

const TOLERATED_WALK_ERRORS = new Set(["EACCES", "EPERM", "ENOENT", "ELOOP"]);

export async function safeOpenRegularFile(filePath: string) {
  const handle = await fs.open(
    filePath,
    constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK,
  );
  try {
    const stat = await handle.stat({ bigint: true });
    if (!stat.isFile()) {
      throw new Error("Not a regular file");
    }
    return { handle, stat };
  } catch (error) {
    await handle.close().catch(() => {});
    throw error;
  }
}

export interface SafeWalkOptions {
  maxDepth?: number;
  maxFiles?: number;
  ignoreExternalDirs?: boolean;
  tolerateEntryErrors?: boolean;
  shouldIncludeFile?: (name: string, relative: string) => boolean;
}

export async function safeWalkDirectory(
  root: string,
  options: SafeWalkOptions,
  onFile: (entry: {
    filePath: string;
    relative: string;
    stat: Awaited<ReturnType<typeof fs.lstat>> & { dev: bigint; ino: bigint; size: bigint; ctimeNs: bigint };
  }) => void | Promise<void>,
) {
  const maxDepth = options.maxDepth ?? 16;
  const maxFiles = options.maxFiles ?? 2000;
  let files = 0;

  async function visit(dir: string, depth: number) {
    let entries;
    try {
      entries = await fs.readdir(dir, { withFileTypes: true });
    } catch (error) {
      if (
        options.tolerateEntryErrors &&
        depth > 0 &&
        TOLERATED_WALK_ERRORS.has((error as NodeJS.ErrnoException).code ?? "")
      )
        return;
      throw error;
    }

    for (const entry of entries) {
      if (
        entry.name.startsWith(".") ||
        (options.ignoreExternalDirs &&
          (entry.name === "node_modules" || entry.name === "__MACOSX"))
      )
        continue;

      const filePath = path.join(dir, entry.name);
      if (entry.isDirectory()) {
        if (depth + 1 > maxDepth)
          throw new Error("文件夹层级过深，请选择更具体的演示目录");
        await visit(filePath, depth + 1);
      } else if (entry.isFile()) {
        const relative = path.relative(root, filePath).replaceAll(path.sep, "/");
        if (options.shouldIncludeFile && !options.shouldIncludeFile(entry.name, relative))
          continue;
        let stat;
        try {
          stat = await fs.lstat(filePath, { bigint: true });
        } catch (error) {
          if (
            options.tolerateEntryErrors &&
            TOLERATED_WALK_ERRORS.has((error as NodeJS.ErrnoException).code ?? "")
          )
            continue;
          throw error;
        }
        if (!stat.isFile()) continue;
        files++;
        if (files > maxFiles)
          throw new Error("文件夹内资源文件过多，请选择更具体的演示目录");
        await onFile({ filePath, relative, stat });
      }
    }
  }

  await visit(root, 0);
}
