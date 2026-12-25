import { mkdtemp, readFile, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { expect, it } from "vitest";
import { CoreStudioKernel } from "../kernel/kernel";
import { cardOf } from "../kernel/cards";
import { prepareCanvasFiles } from "./prepareCanvasFiles";

it("只导入指定文件，保留原件，不关联目录、不替画布写入场景", async () => {
  const root = await mkdtemp(path.join(tmpdir(), "cs-file-transfer-"));
  const kernel = new CoreStudioKernel({ settingsDir: path.join(root, "settings") });
  try {
    const room = await kernel.rooms.createAndOpen(path.join(root, "board"));
    const file = (name: string) => path.join(root, name);
    const prepare = (paths: string[], id: string = room.roomId) => prepareCanvasFiles(kernel, room.projectId, id, paths);
    await writeFile(file("测试 1.html"), "<h1>first</h1>");
    await writeFile(file("介绍.md"), "# 你好");
    await writeFile(file("图.svg"), '<svg xmlns="http://www.w3.org/2000/svg" width="16" height="16"></svg>');
    const result = await prepare([file("测试 1.html"), file("介绍.md"), file("图.svg")]);
    const [html, note, image] = result.items;
    expect(cardOf(html.element)).toMatchObject({ kind: "html", title: "测试 1.html" });
    expect(cardOf(note.element)).toMatchObject({ kind: "markdown", markdown: "# 你好" });
    expect(image.record?.fileId).toBe(image.element.fileId);
    expect(image.element.type).toBe("image");
    expect(room.data.scene.elements).toHaveLength(0);
    expect((await kernel.linkedDirs.getSnapshot(room.projectPath, { includeHostPaths: true })).roots).toHaveLength(0);
    expect(JSON.stringify(result)).not.toContain(root);
    await writeFile(file("测试 1.html"), "new");
    const copy = path.join(room.projectPath, room.data.meta.assetsDir, "presentations", cardOf(html.element)!.assetRef!);
    expect(await readFile(copy, "utf8")).toBe("<h1>first</h1>");
    await symlink(file("介绍.md"), file("alias.txt"));
    const bad = await prepare([file("alias.txt"), file("missing.html"), file("介绍.md")]);
    expect(bad.items).toHaveLength(1);
    expect(bad.error).toContain("2 个文件");
    expect((await prepare([file("missing.html")])).error).toContain("missing.html");
    await expect(prepare(Array(33).fill(file("介绍.md")))).rejects.toThrow("32");
    expect(bad.error).not.toContain(root);
    await expect(prepare([file("介绍.md")], "stale")).rejects.toThrow("画布");
    await expect(prepare(["relative.html"])).rejects.toThrow();
    await expect(prepare(["/tmp/one.json"])).rejects.toThrow();
  } finally {
    await kernel.close();
    await rm(root, { recursive: true, force: true });
  }
});
