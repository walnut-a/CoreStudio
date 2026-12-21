import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, expect, it } from "vitest";
import { safeOpenRegularFile, safeWalkDirectory } from "./safeFileAccess";

let root: string;

beforeEach(async () => {
  root = await fs.realpath(
    await fs.mkdtemp(path.join(os.tmpdir(), "safe-file-access-")),
  );
});

afterEach(async () => {
  await fs.rm(root, { recursive: true, force: true });
});

it("opens regular files and rejects symlinks and directories", async () => {
  const file = path.join(root, "note.txt");
  const link = path.join(root, "link.txt");
  const dir = path.join(root, "folder");
  await fs.writeFile(file, "hello");
  await fs.symlink(file, link);
  await fs.mkdir(dir);

  const opened = await safeOpenRegularFile(file);
  try {
    expect(Number(opened.stat.size)).toBe(5);
  } finally {
    await opened.handle.close();
  }

  await expect(safeOpenRegularFile(link)).rejects.toThrow();
  await expect(safeOpenRegularFile(dir)).rejects.toThrow();
});

it("enforces depth and file count bounds while skipping dot and ignored directories", async () => {
  await fs.mkdir(path.join(root, ".hidden"));
  await fs.writeFile(path.join(root, ".hidden", "secret.js"), "x");
  await fs.mkdir(path.join(root, "node_modules"));
  await fs.writeFile(path.join(root, "node_modules", "dep.js"), "x");
  await fs.writeFile(path.join(root, "a.js"), "1");
  await fs.mkdir(path.join(root, "sub", "deep"), { recursive: true });
  await fs.writeFile(path.join(root, "sub", "b.js"), "2");
  await fs.writeFile(path.join(root, "sub", "deep", "c.js"), "3");

  const found: string[] = [];
  await safeWalkDirectory(
    root,
    { maxDepth: 2, maxFiles: 10, ignoreExternalDirs: true },
    ({ relative }) => {
      found.push(relative);
    },
  );
  expect(found.sort()).toEqual(["a.js", "sub/b.js", "sub/deep/c.js"]);

  await expect(
    safeWalkDirectory(root, { maxDepth: 1, ignoreExternalDirs: true }, () => {}),
  ).rejects.toThrow("文件夹层级过深");

  await expect(
    safeWalkDirectory(root, { maxFiles: 2, ignoreExternalDirs: true }, () => {}),
  ).rejects.toThrow("文件夹内资源文件过多");
});
