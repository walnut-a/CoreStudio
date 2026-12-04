import {
  mkdtemp,
  mkdir,
  writeFile,
  rm,
  readFile,
  truncate,
} from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { it, expect } from "vitest";
import {
  importDocument,
  listDocuments,
  readMarkdown,
  saveMarkdown,
  resolveDocument,
} from "./documentAssets";
it("keeps independent project copies and detects concurrent Markdown edits", async () => {
  const root = await mkdtemp(path.join(os.tmpdir(), "cs-doc-"));
  try {
    await mkdir(path.join(root, "assets"));
    const src = path.join(root, "工程笔记.md");
    await writeFile(src, "# 第一版");
    const a = (await importDocument(root, src, async () => true))!;
    const b = await importDocument(root, src, async () => true);
    expect(b).not.toBe(a);
    expect(await listDocuments(root)).toHaveLength(2);
    await saveMarkdown(root, a, "# 第一版", "新版本");
    await expect(saveMarkdown(root, a, "# 第一版", "其他")).rejects.toThrow();
    expect(await readMarkdown(root, a)).toBe("新版本");
    expect(await readFile(src, "utf8")).toBe("# 第一版");
    await expect(resolveDocument(root, "../外部")).rejects.toThrow();
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

it("asks before copying a large attachment and cancelling creates no archive entry", async () => {
  const root = await mkdtemp(path.join(os.tmpdir(), "cs-large-"));
  try {
    await mkdir(path.join(root, "assets"));
    const file = path.join(root, "视频.mp4");
    await writeFile(file, "");
    await truncate(file, 100 * 1024 * 1024 + 1);
    let prompted = false;
    expect(
      await importDocument(root, file, async (name, size) => {
        prompted = true;
        expect(name).toBe("视频.mp4");
        expect(size).toBe(100 * 1024 * 1024 + 1);
        return false;
      }),
    ).toBeNull();
    expect(prompted).toBe(true);
    expect(await listDocuments(root)).toEqual([]);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});
