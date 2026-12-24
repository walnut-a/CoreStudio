import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { CoreStudioKernel } from "./kernel";
import { cardOf, noteCard } from "./cards";
import { resolveBundleResource } from "./documentBundle";
import type { Workspace } from "./workspace";

const png = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==",
  "base64",
);
let root: string, kernel: CoreStudioKernel, ws: Workspace;
beforeEach(async () => {
  root = await fs.realpath(await fs.mkdtemp(path.join(os.tmpdir(), "cs-flow-")));
  kernel = new CoreStudioKernel({ settingsDir: path.join(root, "settings") });
  ws = await kernel.workspaces.create(path.join(root, "design"));
});
afterEach(async () => {
  await kernel.close();
  await fs.rm(root, { recursive: true, force: true });
});

it("stores image bytes once, copies instances and protects shared objects through edits and trash", async () => {
  const a = await ws.openBoard(ws.defaultBoardId);
  const b = await ws.createBoard("B");
  const file = path.join(root, "sample.png");
  await fs.writeFile(file, png);
  await kernel.delivery.deliverFiles(a, { files: [file, file], task: "A" });
  await fs.unlink(file);
  const [asset] = ws.library.list();
  expect(asset.kind).toBe("image");
  await ws.place(b.boardId, asset.id);
  expect(await ws.uses(asset.id)).toHaveLength(3);
  expect(await fs.readdir(path.join(ws.root, "assets", "objects"))).toHaveLength(1);
  await expect(ws.trash(asset.id)).rejects.toMatchObject({ code: "CONFLICT" });
  const el = b.data.scene.elements[0];
  b.appendElements(
    [{ ...el, crop: { x: 1, y: 0, width: 1, height: 1, naturalWidth: 2, naturalHeight: 1 }, isDeleted: true }],
    "user",
  );
  for (const item of a.data.scene.elements.filter((e) => e.fileId)) {
    expect(item.crop).toBe(null);
    a.appendElements([{ ...item, isDeleted: true }], "user");
  }
  await ws.trash(asset.id);
  expect(ws.library.list()).toHaveLength(0);
  await ws.restore(asset.id);
  expect(ws.library.list()).toHaveLength(1);
});

it("keeps HTML entry bytes shared but separates distinct dependency manifests", async () => {
  const a = await ws.openBoard(ws.defaultBoardId);
  const page = path.join(root, "view.html"),
    css = path.join(root, "a.css");
  await fs.writeFile(page, '<link rel="stylesheet" href="a.css"><p>demo</p>');
  for (const color of ["red", "blue"]) {
    await fs.writeFile(css, "p{color:" + color + "}");
    await kernel.delivery.deliverFiles(a, { files: [page], resourceFiles: [css], task: "html" });
  }
  const items = ws.library.list();
  expect(items).toHaveLength(2);
  expect(new Set(items.map((i) => i.bundle)).size).toBe(2);
  expect(
    (await fs.readdir(path.join(ws.root, "assets", "objects"))).filter((n) => n.endsWith(".html")),
  ).toHaveLength(1);
  await fs.unlink(css);
  await fs.unlink(page);
  const b = await ws.createBoard("比较");
  const placed = await ws.place(b.boardId, items[0].id);
  expect(cardOf(placed)?.kind).toBe("html");
  expect((await resolveBundleResource(b, items[0].bundle!, "a.css")).entry.mimeType).toBe("text/css");
  const id = b.boardId;
  await ws.close();
  ws = await kernel.workspaces.open(ws.root);
  expect((await ws.openBoard(id)).data.scene.elements[0].link).toBe(placed.link);
});

it("imports legacy projects as one batch, preserves originals, notes, IDs of elements and rejects repeat imports", async () => {
  const dirs = [path.join(root, "a"), path.join(root, "b")];
  for (const dir of dirs) {
    const room = await kernel.rooms.createAndOpen(dir, "同名");
    const file = path.join(root, "a.png");
    await fs.writeFile(file, png);
    await kernel.delivery.deliverFiles(room, { files: [file], task: "图片" });
    room.appendElements([{ ...noteCard("批注"), id: "note", x: 31 }], "user");
    await kernel.rooms.close(room.projectId);
  }
  const before = await fs.readFile(path.join(dirs[0], "project.json"));
  const plan = await kernel.migration.preview(ws, dirs);
  expect(plan.boards).toHaveLength(2);
  expect(plan.uniqueBytes).toBe(png.length);
  const imported = await kernel.migration.commit(ws, dirs, plan.token);
  expect(imported).toHaveLength(2);
  expect(ws.library.list().filter((asset) => asset.kind === "image")).toHaveLength(1);
  expect(ws.list()).toHaveLength(3);
  expect(await fs.readFile(path.join(dirs[0], "project.json"))).toEqual(before);
  await fs.rm(dirs[0], { recursive: true });
  const a = await ws.openBoard(imported[0]);
  expect(a.data.scene.elements.find((e) => e.id === "note")?.x).toBe(31);
  expect(Object.keys(a.data.imageRecords)).toHaveLength(1);
  await expect(kernel.migration.preview(ws, [dirs[1]])).rejects.toThrow();
});

it("creates from a closed project without a spare board and rejects a changed preflight", async () => {
  const dir = path.join(root, "old"),
    dest = path.join(root, "new");
  const a = await kernel.rooms.createAndOpen(dir, "第一轮");
  a.appendElements([noteCard("初稿")], "user");
  await kernel.rooms.close(a.projectId);
  const plan = await kernel.migration.previewNew(dest, [dir]);
  const changed = await kernel.rooms.open(dir);
  changed.appendElements([noteCard("末稿")], "user");
  await kernel.rooms.close(changed.projectId);
  await expect(kernel.migration.create(kernel.workspaces, dest, [dir], plan.token)).rejects.toMatchObject({
    code: "CONFLICT",
  });
  await expect(fs.stat(dest)).rejects.toMatchObject({ code: "ENOENT" });
  const next = await kernel.migration.previewNew(dest, [dir]);
  const created = await kernel.migration.create(kernel.workspaces, dest, [dir], next.token);
  expect(created.list()).toMatchObject([{ id: created.defaultBoardId, name: "第一轮" }]);
  expect(await created.search("末稿")).toHaveLength(1);
});

it("copies nested selections, remaps bindings and never restores trash on unrelated metadata writes", async () => {
  const a = await ws.openBoard(ws.defaultBoardId),
    b = await ws.createBoard("B");
  const note = { ...noteCard("用户备注"), id: "item", frameId: "nested" };
  const frame = { ...noteCard("内层"), id: "nested", frameId: "frame", type: "frame", link: null };
  a.appendElements([note, frame, { ...frame, frameId: null, id: "frame" }], "user");
  const ids = await ws.transfer(a.boardId, b.boardId, ["frame"], true);
  expect(ids).toHaveLength(3);
  expect(b.data.scene.elements[0].frameId).toBe(ids[1]);
  expect((await ws.search("用户备注")).map((h) => h.boardId)).toEqual([b.boardId]);
  const record = await kernel.assets.ingestImageFromBuffer(a, { buffer: png, mimeType: "image/png" });
  await ws.trash(record.fileId);
  await a.setAgentAccess(false);
  expect(ws.library.list(true)).toHaveLength(1);
});

it("rejects missing dependencies without adding a partial board", async () => {
  const dir = path.join(root, "broken");
  const old = await kernel.rooms.createAndOpen(dir, "旧设计");
  const file = path.join(root, "sample.png");
  await fs.writeFile(file, png);
  await kernel.delivery.deliverFiles(old, { files: [file], task: "示例" });
  await kernel.rooms.close(old.projectId);
  await fs.unlink(path.join(dir, Object.values(old.data.imageRecords)[0].assetPath));
  await expect(kernel.migration.preview(ws, [dir])).rejects.toThrow();
  expect(ws.list()).toHaveLength(1);
});

it("finishes an interrupted move after target persistence without duplicating it", async () => {
  const a = await ws.openBoard(ws.defaultBoardId),
    b = await ws.createBoard("目标");
  const card = noteCard("仅此一份");
  a.appendElements([card], "test");
  await a.flush();
  const source = path.join(ws.root, "boards", a.boardId, "scene.excalidraw.json");
  const original = await fs.readFile(source);
  const close = await import("node:sqlite");
  const db = new close.DatabaseSync(path.join(ws.root, "catalog.sqlite"));
  const tables = db.prepare("SELECT name FROM sqlite_master WHERE type='table'").all();
  expect(tables).toContainEqual(expect.objectContaining({ name: "pending_moves" }));
  db.exec("CREATE TRIGGER interrupt BEFORE DELETE ON pending_moves BEGIN SELECT RAISE(ABORT,'interrupt'); END");
  await expect(ws.transfer(a.boardId, b.boardId, [card.id], true)).rejects.toThrow();
  db.exec("DROP TRIGGER interrupt");
  db.close();
  await ws.close();
  await fs.writeFile(source, original);
  ws = await kernel.workspaces.open(ws.root);
  expect((await ws.search("仅此一份")).map((hit) => hit.boardId)).toEqual([b.boardId]);
});

it("signals library changes to the other desktop board without changing its scene", async () => {
  const a = await ws.openBoard(ws.defaultBoardId),
    b = await ws.createBoard("B");
  const events: string[] = [];
  b.subscribe((e) => events.push(e.type));
  await kernel.delivery.writeMarkdownCard(a, { source: "初稿" });
  expect(events).toContain("library.updated");
  expect(b.data.scene.elements).toEqual([]);
});

it("migrates a root image from separate metadata and checks free space and source format", async () => {
  const dir = path.join(root, "old");
  const a = await kernel.rooms.createAndOpen(dir, "资料");
  await kernel.rooms.close(a.projectId);
  const file = path.join(dir, "project.json");
  const meta = JSON.parse(await fs.readFile(file, "utf8"));
  delete meta.imageRecords;
  meta.imageRecordsFile = "images.json";
  await fs.writeFile(path.join(dir, "root.png"), png);
  await fs.writeFile(
    path.join(dir, "images.json"),
    JSON.stringify({
      one: { fileName: "示例", assetPath: "root.png", mimeType: "image/png", width: 1, height: 1 },
    }),
  );
  await fs.writeFile(file, JSON.stringify({ ...meta, formatVersion: 999 }));
  await expect(kernel.migration.preview(ws, [dir])).rejects.toThrow(/版本/);
  await fs.writeFile(file, JSON.stringify(meta));
  const space = vi.spyOn(fs, "statfs").mockResolvedValueOnce({ ...(await fs.statfs(dir)), bavail: 0 });
  try {
    await expect(kernel.migration.preview(ws, [dir])).rejects.toThrow(/空间不足/);
  } finally {
    space.mockRestore();
  }
  const copy = path.join(root, "copy");
  await fs.cp(dir, copy, { recursive: true });
  const plan = await kernel.migration.preview(ws, [dir, copy]);
  const ids = await kernel.migration.commit(ws, [dir, copy], plan.token);
  expect(new Set(ids).size).toBe(2);
  expect(ws.library.list()).toHaveLength(1);
  expect((await ws.openBoard(ids[0])).data.scene.elements).toHaveLength(0);
  expect((await ws.place(ids[1], ws.library.list()[0].id)).type).toBe("image");
});

it("reopens only published boards after an interrupted import and allows retry", async () => {
  const dir = path.join(root, "source");
  const a = await kernel.rooms.createAndOpen(dir, "复原");
  await kernel.rooms.close(a.projectId);
  const plan = await kernel.migration.preview(ws, [dir]);
  const { DatabaseSync } = await import("node:sqlite");
  const db = new DatabaseSync(path.join(ws.root, "catalog.sqlite"));
  db.exec("CREATE TRIGGER stop BEFORE INSERT ON imports BEGIN SELECT RAISE(ABORT,'interrupt'); END");
  try {
    await expect(kernel.migration.commit(ws, [dir], plan.token)).rejects.toThrow(/interrupt/);
  } finally {
    db.exec("DROP TRIGGER stop");
    db.close();
  }
  await ws.close();
  ws = await kernel.workspaces.open(ws.root);
  expect(ws.list()).toHaveLength(1);
  await kernel.migration.commit(ws, [dir], plan.token);
  expect(ws.list()).toHaveLength(2);
});
