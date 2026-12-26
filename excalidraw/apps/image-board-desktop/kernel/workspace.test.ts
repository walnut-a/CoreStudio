import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { noteCard } from "./cards";
import { CoreStudioKernel } from "./kernel";
import { workspaceRequest } from "./workspaceRoutes";

describe("工作空间内核", () => {
  let root: string;
  let target: string;
  const kernels: CoreStudioKernel[] = [];
  function start() {
    const kernel = new CoreStudioKernel({ settingsDir: path.join(root, "settings"), persistDebounceMs: 60_000 });
    kernels.push(kernel);
    return kernel;
  }
  beforeEach(async () => {
    root = await fs.realpath(await fs.mkdtemp(path.join(os.tmpdir(), "cs-workspace-")));
    target = path.join(root, "工业设计");
  });
  afterEach(async () => {
    for (const kernel of kernels.splice(0)) await kernel.close();
    await fs.rm(root, { recursive: true, force: true });
  });

  it("按菜单顺序找第一张非空画布，读取未打开的画布不改变标签或最近访问", async () => {
    const kernel = start();
    const ws = await kernel.workspaces.create(target);
    const first = await ws.openBoard(ws.defaultBoardId);
    first.appendElements([{ ...noteCard("已删除"), isDeleted: true }], "user");
    const group = await ws.createFolder("第一组");
    const nested = await ws.createFolder("子组", group.id);
    const inside = await ws.createBoard("组内", nested.id);
    const last = await ws.createBoard("最后");
    const cover = (token?: string) =>
      workspaceRequest(kernel, { action: "cover", projectId: last.projectId, token }, vi.fn());
    expect(await cover()).toBeNull();

    const note = noteCard("第一份草稿");
    inside.updateScene({ upsert: [note], remove: [], appState: { viewBackgroundColor: "#f1f2f3" } }, "user");
    await ws.closeBoard(inside.boardId);
    last.appendElements([noteCard("当前画布")], "user");
    const result = await cover() as { signature: string };
    expect(result).toEqual({
      boardId: inside.boardId, elements: [note], background: "#f1f2f3", signature: expect.any(String),
    });
    expect(await cover(result.signature)).toEqual({ signature: result.signature });
    expect(ws.room(inside.boardId)).toBeUndefined();
    expect(ws.room(last.boardId)).toBe(last);

    await ws.move(last.boardId, null, 1);
    expect(await cover(result.signature)).toMatchObject({ boardId: last.boardId });
    first.appendElements([note], "user");
    const latest = await cover() as { signature: string };
    expect(latest).toMatchObject({ boardId: first.boardId, elements: [note] });
    first.updateScene({ upsert: [], remove: [], appState: { scrollX: 240, zoom: 2 } }, "user");
    expect(await cover(latest.signature)).toEqual({ signature: latest.signature });
    first.updateScene({ upsert: [{ ...note, x: 500 }], remove: [] }, "user");
    expect(await cover(latest.signature)).toMatchObject({ boardId: first.boardId, elements: [{ x: 500 }] });
    first.updateScene({ upsert: [], remove: [note.id] }, "user");
    expect(await cover()).toMatchObject({ boardId: last.boardId });
  });

  it("单画布项目也只返回封面需要的数据", async () => {
    const kernel = start();
    const room = await kernel.rooms.createAndOpen(target);
    const note = noteCard("测试");
    room.appendElements([note], "user");
    const args = { action: "cover", projectId: room.projectId };
    expect(await workspaceRequest(kernel, args, vi.fn())).toEqual({
      boardId: room.projectId, elements: [note], background: "#ffffff", signature: expect.any(String),
    });
    await expect(workspaceRequest(kernel, { ...args, projectId: "not-open" }, vi.fn()))
      .rejects.toMatchObject({ code: "NOT_FOUND" });
  });

  it("opens one usable board, persists two independent rooms and restores both after restart", async () => {
    const kernel = start();
    const intake = vi.spyOn(kernel.intake, "attach");
    const ws = await kernel.workspaces.create(target);
    const [first] = ws.list();
    expect(ws.list()).toEqual([
      { kind: "board", id: ws.defaultBoardId, name: "画布 1", parentId: null, position: 0 },
    ]);
    expect(ws.name).toBe("工业设计");
    const a = await ws.openBoard(first.id);
    const b = await ws.createBoard("结构验证");
    expect(a.workspaceId).toBe(ws.id);
    expect(a.boardId).not.toBe(b.boardId);
    expect(await ws.openBoard(a.boardId)).toBe(a);
    const note = noteCard("独立批注");
    const update = vi.fn();
    b.subscribe(update);
    a.updateScene({ upsert: [note], remove: [], appState: { zoom: 2 } }, "user", 0);
    expect(update).not.toHaveBeenCalled();
    expect(() => a.updateScene({ upsert: [], remove: [note.id] }, "stale", 0)).toThrow();
    expect(b.seq).toBe(0);
    b.appendElements([{ ...note, x: 500 }], "user");
    await ws.closeBoard(a.boardId);
    expect(b.closed).toBe(false);
    expect(() => a.appendElements([note], "stale")).toThrow();
    expect(intake).not.toHaveBeenCalled();
    expect(await kernel.rooms.listAvailableProjects()).toEqual([]);
    await kernel.close();
    expect(b.closed).toBe(true);
    const reopened = await start().workspaces.open(target);
    expect(reopened.id).toBe(ws.id);
    expect(reopened.list()).toEqual(wsList(first.id, b.boardId));
    const next = await reopened.openBoard(first.id);
    expect(next.roomId).not.toBe(a.roomId);
    expect(next.data.scene.elements).toEqual([note]);
    expect(next.data.scene.appState.zoom).toBe(2);
    expect((await reopened.openBoard(b.boardId)).data.scene.elements).toEqual([{ ...note, x: 500 }]);
  });

  function wsList(first: string, second: string) {
    return [
      { id: first, name: "画布 1", kind: "board", parentId: null, position: 0 },
      { id: second, name: "结构验证", kind: "board", parentId: null, position: 1 },
    ];
  }

  it("moves and orders nested groups by ID without touching files, rejecting cycles and non-folders", async () => {
    const kernel = start();
    const ws = await kernel.workspaces.create(target, "设计");
    const board = ws.defaultBoardId;
    const group = await ws.createFolder("晶石");
    const child = await ws.createFolder("第二轮", group.id);
    const other = await ws.createFolder("晶石");
    const file = path.join(target, "assets", "sample.png");
    const scene = path.join(target, "boards", board, "scene.excalidraw.json");
    await fs.writeFile(file, "sentinel");
    const stat = async (file: string) => {
      const { ino, mtimeNs } = await fs.stat(file, { bigint: true });
      return [ino, mtimeNs];
    };
    const before = await Promise.all([stat(file), stat(scene)]);
    await ws.move(board, child.id);
    await ws.move(group.id, other.id);
    await ws.rename(board, "结构 / A");
    await ws.rename(child.id, "第三轮");
    const items = ws.list();
    await expect(ws.move(other.id, child.id)).rejects.toMatchObject({ code: "BAD_REQUEST" });
    await expect(ws.move(child.id, board)).rejects.toMatchObject({ code: "BAD_REQUEST" });
    await expect(ws.move(group.id, null, 99)).rejects.toMatchObject({ code: "BAD_REQUEST" });
    await expect(ws.createFolder("  ")).rejects.toMatchObject({ code: "BAD_REQUEST" });
    await expect(ws.openBoard(child.id)).rejects.toMatchObject({ code: "BAD_REQUEST" });
    expect(ws.list()).toEqual(items);
    expect(await Promise.all([stat(file), stat(scene)])).toEqual(before);
    await ws.move(group.id, null, 0);
    await kernel.workspaces.close(ws.id);
    const next = await kernel.workspaces.open(target);
    expect(next.name).toBe("设计");
    expect(
      next
        .list()
        .filter((n) => n.parentId === null)
        .map((n) => n.id),
    ).toEqual([group.id, other.id]);
    expect(next.list()).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ id: board, name: "结构 / A", parentId: child.id }),
        expect.objectContaining({ id: child.id, name: "第三轮", parentId: group.id }),
      ]),
    );
  });

  it("isolates workspace ownership and keeps old projects discoverable without converting them", async () => {
    const kernel = start();
    const legacy = await kernel.rooms.createAndOpen(path.join(root, "old"));
    const file = path.join(legacy.projectPath, "project.json");
    const before = await fs.readFile(file, "utf8");
    await expect(kernel.workspaces.create(legacy.projectPath)).rejects.toThrow();
    const ws = await kernel.workspaces.create(target);
    const b = await kernel.workspaces.create(path.join(root, "other"));
    await expect(b.openBoard(ws.defaultBoardId)).rejects.toMatchObject({ code: "NOT_FOUND" });
    await expect(kernel.rooms.createAndOpen(target)).rejects.toThrow();
    await expect(kernel.rooms.createAndOpen(path.join(target, "boards", ws.defaultBoardId))).rejects.toThrow();
    const second = start();
    await expect(second.workspaces.open(target)).rejects.toMatchObject({ code: "CONFLICT" });
    await kernel.workspaces.close(ws.id);
    await expect(ws.createBoard("迟到")).rejects.toMatchObject({ code: "CONFLICT" });
    expect((await second.workspaces.open(target)).id).toBe(ws.id);
    expect((await kernel.rooms.listAvailableProjects()).map((p) => p.projectId)).toEqual([legacy.projectId]);
    expect(await fs.readFile(file, "utf8")).toBe(before);
  });

  it("serializes concurrent access and never reuses a closed handle", async () => {
    const kernel = start();
    const ws = await kernel.workspaces.create(target);
    const [a, b] = await Promise.all([ws.createBoard("A"), ws.createBoard("B")]);
    expect(ws.list().map((item) => item.position)).toEqual([0, 1, 2]);
    await ws.move(b.boardId, null, 0);
    await ws.move(b.boardId, null, 1);
    expect(ws.list().map((item) => item.id)).toEqual([ws.defaultBoardId, b.boardId, a.boardId]);
    await ws.close("test");
    expect(kernel.workspaces.listOpen()).toEqual([]);
    const [one, two] = await Promise.all([kernel.workspaces.open(target), kernel.workspaces.open(target)]);
    expect(one).toBe(two);
    const rooms = await Promise.all([one.openBoard(a.boardId), one.openBoard(a.boardId)]);
    expect(rooms[0]).toBe(rooms[1]);
    expect(rooms[0].roomId).not.toBe(a.roomId);
  });

  it("rejects invalid edits before publication and loads only the requested board", async () => {
    const kernel = start();
    const ws = await kernel.workspaces.create(target);
    const a = await ws.openBoard(ws.defaultBoardId);
    const b = await ws.createBoard("复核");
    expect(() => a.appendElements([{ ...noteCard("坏坐标"), x: Infinity }], "user")).toThrow();
    expect(a.seq).toBe(0);
    b.appendElements([noteCard("保留")], "user");
    await kernel.workspaces.close(ws.id);
    const scene = path.join(target, "boards", a.boardId, "scene.excalidraw.json");
    await fs.writeFile(scene, "broken");
    const next = await kernel.workspaces.open(target);
    expect(next.list()).toHaveLength(2);
    await expect(next.openBoard(a.boardId)).rejects.toMatchObject({ code: "BAD_REQUEST" });
    expect((await next.openBoard(b.boardId)).data.scene.elements).toHaveLength(1);
    expect(await fs.readFile(scene, "utf8")).toBe("broken");
  });

  it("keeps a dirty board and the workspace lock after a failed save, then retries on close", async () => {
    const kernel = start();
    const ws = await kernel.workspaces.create(target);
    const a = await ws.openBoard(ws.defaultBoardId);
    const board = path.join(target, "boards", a.boardId);
    a.appendElements([noteCard("不能丢")], "user");
    await fs.rename(board, board + "-moved");
    try {
      await expect(kernel.workspaces.close(ws.id)).rejects.toThrow();
      expect(a.closed).toBe(false);
      await expect(start().workspaces.open(target)).rejects.toMatchObject({ code: "CONFLICT" });
      await expect(ws.openBoard(a.boardId)).rejects.toThrow();
    } finally {
      await fs.rename(board + "-moved", board);
    }
    await kernel.workspaces.close(ws.id);
    const next = await kernel.workspaces.open(target);
    expect((await next.openBoard(a.boardId)).data.scene.elements).toHaveLength(1);
  });

  it("does not overwrite external scene edits or silently accept a swapped board", async () => {
    const kernel = start();
    const ws = await kernel.workspaces.create(target);
    const a = await ws.openBoard(ws.defaultBoardId);
    const dir = path.join(target, "boards", a.boardId);
    const file = path.join(dir, "scene.excalidraw.json");
    const external = JSON.stringify({ ...a.data.scene, elements: [noteCard("外部编辑")] });
    await fs.writeFile(file, external);
    await expect(a.assertWritable()).rejects.toMatchObject({ code: "CONFLICT" });
    await ws.closeBoard(a.boardId);
    const b = await ws.createBoard("另一张");
    await fs.copyFile(path.join(target, "boards", b.boardId, "board.json"), path.join(dir, "board.json"));
    await expect(ws.openBoard(a.boardId)).rejects.toMatchObject({ code: "CONFLICT" });
    expect(await fs.readFile(file, "utf8")).toBe(external);
  });

  it("keeps unrelated directories safe and does not publish a failed creation", async () => {
    const kernel = start();
    await fs.mkdir(target);
    const ws = await kernel.workspaces.create(target);
    await expect(ws.createBoard("无效", ws.defaultBoardId)).rejects.toMatchObject({ code: "BAD_REQUEST" });
    expect(await fs.readdir(path.join(target, "boards"))).toEqual([ws.defaultBoardId]);
    const external = path.join(root, "elsewhere");
    await fs.mkdir(external);
    const boards = path.join(target, "boards");
    await fs.rename(boards, boards + "-old");
    await fs.symlink(external, boards, "dir");
    await expect(ws.createBoard("越界")).rejects.toThrow();
    expect(await fs.readdir(external)).toEqual([]);
    await kernel.workspaces.close(ws.id);
    await expect(kernel.workspaces.open(target)).rejects.toThrow();
    await fs.unlink(boards);
    await fs.rename(boards + "-old", boards);
    expect((await kernel.workspaces.open(target)).id).toBe(ws.id);
  });

  it("retains unsaved changes on a conflict and retries only after the saved baseline returns", async () => {
    const kernel = start();
    const ws = await kernel.workspaces.create(target);
    const room = await ws.openBoard(ws.defaultBoardId);
    const file = path.join(target, "boards", room.boardId, "scene.excalidraw.json");
    const saved = await fs.readFile(file);
    const note = noteCard("待保存");
    room.appendElements([note], "user");
    await fs.writeFile(file, "outside");
    await expect(room.flush()).rejects.toMatchObject({ code: "CONFLICT" });
    expect(await fs.readFile(file, "utf8")).toBe("outside");
    expect(room.data.scene.elements).toEqual([note]);
    await fs.writeFile(file, saved);
    await room.flush();
    expect(JSON.parse(await fs.readFile(file, "utf8")).elements).toEqual([note]);
  });

  it("skips embedded workspaces during legacy folder intake", async () => {
    const kernel = start();
    const old = await kernel.rooms.createAndOpen(path.join(root, "old"));
    const ws = await kernel.workspaces.create(path.join(old.projectPath, "workspace"));
    const image = Buffer.from(
      "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==",
      "base64",
    );
    await fs.writeFile(path.join(ws.root, "only-here.png"), image);
    await kernel.intake.scan(old, 100);
    await kernel.intake.scan(old, 3000);
    expect(old.data.scene.elements).toHaveLength(0);
  });

  it("rejects a mismatched catalog, releases the lease, and never reuses a replaced workspace", async () => {
    const kernel = start();
    const ws = await kernel.workspaces.create(target);
    const other = await kernel.workspaces.create(path.join(root, "other"));
    await kernel.workspaces.close(other.id);
    const file = path.join(target, "catalog.sqlite");
    await fs.rename(file, file + ".orig");
    await fs.copyFile(path.join(other.root, "catalog.sqlite"), file);
    await expect(ws.createFolder("不能写入")).rejects.toMatchObject({ code: "CONFLICT" });
    await expect(kernel.workspaces.open(target)).rejects.toMatchObject({ code: "CONFLICT" });
    await kernel.workspaces.close(ws.id);
    await expect(kernel.workspaces.open(target)).rejects.toMatchObject({ code: "CONFLICT" });
    await fs.rename(file + ".orig", file);
    expect((await kernel.workspaces.open(target)).id).toBe(ws.id);
  });
});

describe("桌面端的最近工作空间", () => {
  let dir: string;
  const kernels: CoreStudioKernel[] = [];
  function start() {
    const kernel = new CoreStudioKernel({ settingsDir: path.join(dir, "settings") });
    kernels.push(kernel);
    return kernel;
  }
  beforeEach(async () => {
    dir = await fs.realpath(await fs.mkdtemp(path.join(os.tmpdir(), "cs-resume-")));
  });
  afterEach(async () => {
    for (const kernel of kernels) await kernel.close();
    await fs.rm(dir, { recursive: true, force: true });
  });
  it("重启后只在用户选择时打开上次画布，后台活动不改变目标", async () => {
    const kernel = start();
    const ws = await kernel.workspaces.create(path.join(dir, "工业设计"));
    const second = await ws.createBoard("评审");
    await kernel.workspaces.remember(second);
    await ws.openBoard(ws.defaultBoardId);
    await ws.createBoard("后台投递");
    await kernel.close();
    const next = start();
    const entries = await next.workspaces.desktopList();
    expect(entries).toMatchObject([{ id: ws.id, name: "工业设计", recent: true }]);
    expect(next.workspaces.listOpen()).toEqual([]);
    expect(await next.rooms.listAvailableProjects()).toEqual([]);
    const restored = await next.workspaces.resume(ws.id);
    expect(restored.boardId).toBe(second.boardId);
    expect(await next.workspaces.desktopList()).toHaveLength(1);
    expect(next.workspaces.get(ws.id).room(ws.defaultBoardId)).toBeUndefined();
  });
  it("路径被替换时拒绝误开，移除记录不修改目录", async () => {
    const kernel = start();
    const folder = path.join(dir, "设计");
    const ws = await kernel.workspaces.create(folder);
    await kernel.workspaces.remember(await ws.openBoard(ws.defaultBoardId));
    await ws.close();
    await fs.rename(folder, folder + "-moved");
    const other = await kernel.workspaces.create(folder);
    await other.close();
    await expect(kernel.workspaces.resume(ws.id)).rejects.toMatchObject({ code: "CONFLICT" });
    expect(kernel.workspaces.listOpen()).toEqual([]);
    await kernel.workspaces.forget(ws.id);
    expect(await kernel.workspaces.desktopList()).toEqual([]);
    expect((await kernel.workspaces.open(folder)).id).toBe(other.id);
    expect((await kernel.workspaces.open(folder + "-moved")).id).toBe(ws.id);
  });
});
