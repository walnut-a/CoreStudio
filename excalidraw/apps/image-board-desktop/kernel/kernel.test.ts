import { createHash, randomUUID } from "node:crypto";
import fs from "node:fs/promises";
import os from "node:os";
import http from "node:http";
import path from "node:path";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import { afterEach, describe, expect, it, vi } from "vitest";
import { WebSocket } from "ws";
import { KernelHttpClient } from "../src/client/kernelClient";
import { SceneSync } from "../src/client/sceneSync";
import { runIntegrationSetup } from "./mcp/setupAgent";
import { CoreStudioKernel } from "./kernel";
import { cardOf, noteCard } from "./cards";
import { mapHtmlResources, mapStyleUrls } from "./documentResources";
import { startKernelServer, type RunningKernelServer } from "./server";
import type { RoomEvent, SceneElement } from "./types";

// Valid 1x1 PNG (67 bytes)
const TINY_PNG = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==",
  "base64",
);

describe("CoreStudio v2 Kernel (M1)", () => {
  const tempRoots: string[] = [];
  const cleanups: Array<() => Promise<void>> = [];

  afterEach(async () => {
    while (cleanups.length) {
      await cleanups.pop()?.().catch(() => {});
    }
    while (tempRoots.length) {
      await fs.rm(tempRoots.pop()!, { recursive: true, force: true }).catch(() => {});
    }
  });

  async function setupEnv(options?: { withPreview?: boolean; withThumbGen?: boolean }) {
    const root = await fs.realpath(
      await fs.mkdtemp(path.join(os.tmpdir(), "cs-v2-kernel-")),
    );
    tempRoots.push(root);
    const settingsDir = path.join(root, "settings");
    const projectsDir = path.join(root, "projects");
    const deliverablesDir = path.join(root, "deliverables");
    await fs.mkdir(settingsDir, { recursive: true });
    await fs.mkdir(projectsDir, { recursive: true });
    await fs.mkdir(deliverablesDir, { recursive: true });

    const thumbGen = vi.fn(async ({ maxDimension }: { maxDimension: number }) => ({
      buffer: TINY_PNG,
      mimeType: "image/png",
      width: maxDimension,
      height: maxDimension,
    }));

    const kernel = new CoreStudioKernel({
      settingsDir,
      persistDebounceMs: 20,
      ...(options?.withThumbGen ? { renditionGenerator: thumbGen } : {}),
      ...(options?.withPreview
        ? {
            renderPreviewPng: async () => ({
              png: TINY_PNG,
              width: 1,
              height: 1,
            }),
          }
        : {}),
    });
    await fs.writeFile(path.join(root, "index.html"), '<head><script src="./assets/app.js"></script></head>');
    const server: RunningKernelServer = await startKernelServer({
      webDistDir: root,
      kernel,
      sessionFilePath: path.join(settingsDir, "kernel-session.json"),
    });
    cleanups.push(async () => {
      await server.stop();
      await kernel.close("test-end");
    });

    return { root, settingsDir, projectsDir, deliverablesDir, kernel, server, thumbGen };
  }

  const rect: SceneElement = {
    id: "box", type: "rectangle", x: 7, y: 4, width: 10, height: 15, angle: 0, version: 1,
  };

  it("keeps favorite directories desktop-only and independent of project links", async () => {
    const { server, kernel, projectsDir, deliverablesDir } = await setupEnv();
    const room = await kernel.rooms.createAndOpen(path.join(projectsDir, "demo"));
    const desktop = new KernelHttpClient(server.baseUrl, server.kernelToken);
    const board = new KernelHttpClient(server.baseUrl, server.getBoardToken(room.projectId));
    const save = { action: "save" as const, name: "素材", path: deliverablesDir };
    await expect(board.favoriteDirectories()).rejects.toThrow();
    await expect(board.favoriteDirectories(save)).rejects.toThrow();
    const dirs = await desktop.favoriteDirectories(save);
    const { id } = dirs.find(item => item.name === "素材")!;
    expect((await desktop.getLinkedDirectories(room.projectId)).roots).toHaveLength(0);
    await desktop.linkDirectory(room.projectId, deliverablesDir);
    await desktop.favoriteDirectories({ ...save, id, name: "新目录", path: projectsDir });
    await desktop.favoriteDirectories({ action: "remove", id });
    expect((await desktop.getLinkedDirectories(room.projectId)).roots.map(r => r.path)).toEqual([deliverablesDir]);
  });

  it("binds isolated HTML and its document resources to one frame and live room", async () => {
    const { kernel, server, projectsDir, deliverablesDir } = await setupEnv();
    const room = await kernel.rooms.createAndOpen(path.join(projectsDir, "preview"));
    const original = '<!doctype html><link rel="stylesheet" href="page.css"><script>localStorage.getItem("theme")</script>';
    await fs.writeFile(path.join(deliverablesDir, "page.html"), original);
    await fs.writeFile(path.join(deliverablesDir, "page.css"), 'body{background:url(image.png)}');
    await fs.writeFile(path.join(deliverablesDir, "image.png"), TINY_PNG);
    await kernel.linkedDirs.linkDirectory(room.projectPath, deliverablesDir);
    const { files } = await kernel.linkedDirs.getSnapshot(room.projectPath, { includeHostPaths: false });
    const ref = "linked_" + files.find(f => f.kind === "html")!.id;
    const client = new KernelHttpClient(server.baseUrl, server.kernelToken);
    const frame = async (id: string) => new URL(await client.presentationUrl(room.projectId, ref, id));
    const a = await frame("a"), b = await frame("b");
    expect(a.hostname).toMatch(/^cs-[0-9a-f]{32}\.localhost$/);
    expect(a.port).toBe(String(server.port));
    expect(a.origin).not.toBe(b.origin);
    expect((await frame("a")).origin).toBe(a.origin);
    expect(a.href).not.toContain(server.kernelToken);
    expect(a.href).not.toContain(server.getBoardToken(room.projectId));
    // Node does not resolve *.localhost on every platform.
    const get = (url: URL, host = url.host, token = "") => new Promise<{ status: number; body: string; headers: http.IncomingHttpHeaders }>((resolve, reject) => {
      http.get(server.baseUrl + url.pathname + url.search, {
        headers: { host, ...(token ? { Authorization: "Bearer " + token } : {}) },
      }, res => {
        let body = "";
        res.setEncoding("utf8").on("data", chunk => body += chunk);
        res.on("end", () => resolve({ status: res.statusCode!, body, headers: res.headers }));
      }).on("error", reject);
    });
    const response = await get(a);
    expect(response.status).toBe(200);
    expect(response.headers["content-security-policy"]).toContain("sandbox allow-scripts allow-same-origin");
    expect(response.headers["content-security-policy"]).toContain("connect-src 'none'");
    expect(response.body).not.toContain("Object.defineProperty(window");
    expect(response.body).toContain('localStorage.getItem("theme")');
    const css = new URL(response.body.match(/href="([^"]+)"/)![1]);
    expect(css.origin).toBe(a.origin);
    const image = new URL((await get(css)).body.match(/url\("([^"]+)"\)/)![1]);
    expect(image.origin).toBe(a.origin);
    expect((await get(image)).headers["content-type"]).toBe("image/png");
    for (const url of [a, css, image]) {
      expect((await get(url, b.host, server.kernelToken)).status).toBe(403);
      expect((await get(url, new URL(server.baseUrl).host)).status).not.toBe(200);
    }
    for (const route of ["/api/health", "/mcp", "/board/preview", "/api/projects", a.pathname + "?frame=1"]) {
      expect((await get(new URL(route, a), a.host, server.kernelToken)).status).toBe(403);
    }
    const legacy = new URL(await client.presentationUrl(room.projectId, ref));
    expect((await get(legacy)).headers["content-security-policy"]).not.toContain("allow-same-origin");
    const raw = new URL(a.pathname, server.baseUrl);
    const rawResult = await get(raw, raw.host, server.kernelToken);
    expect(rawResult.body).toBe(original);
    expect(rawResult.headers["content-security-policy"]).not.toContain("allow-same-origin");
    expect((await get(legacy, a.host)).status).toBe(403);
    await kernel.rooms.close(room.projectId, "closed");
    expect((await get(a)).status).not.toBe(200);
    expect((await get(css)).status).not.toBe(200);
    await kernel.rooms.open(room.projectPath);
    expect((await frame("a")).origin).not.toBe(a.origin);
    expect((await get(a)).status).toBe(403);
  });

  it("accepts stable external images, ignores managed folders and never revives deletions", async () => {
    const { kernel, projectsDir } = await setupEnv();
    const dir = path.join(projectsDir, "intake");
    const room = await kernel.rooms.createAndOpen(dir);
    const other = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=", "base64");
    for (const folder of ["inbox", "child", "cache"]) await fs.mkdir(path.join(dir, folder), { recursive: true });
    await fs.writeFile(path.join(dir, "child/project.json"), "{}");
    for (const name of ["child/skip.png", "cache/skip.png", "assets/skip.png", "exports/skip.png", ".hidden.png"]) {
      await fs.writeFile(path.join(dir, name), other);
    }
    await fs.writeFile(path.join(dir, "a.png"), TINY_PNG);
    await fs.writeFile(path.join(dir, "b.png"), TINY_PNG);
    await fs.writeFile(path.join(dir, "inbox/new.png"), other);
    await fs.writeFile(path.join(dir, "bad.png"), "broken");
    await fs.writeFile(path.join(dir, "bad.svg"), '<svg onload="alert(1)"></svg>');
    await kernel.intake.scan(room, 100);
    expect(room.seq).toBe(0);
    await kernel.intake.scan(room, 3000);
    const records = Object.values(room.data.imageRecords);
    expect(records).toHaveLength(2);
    expect(records.some(r => r.assetPath.startsWith("assets/") && r.fileName === "new.png")).toBe(true);
    expect(records.some(r => r.assetPath === "a.png" || r.assetPath === "b.png")).toBe(true);
    expect(room.data.scene.elements).toHaveLength(2);
    expect(room.seq).toBe(1);
    room.appendElements(room.data.scene.elements.map(e => ({ ...e, isDeleted: true })), "test");
    await kernel.rooms.close(room.projectId);
    const reopened = await kernel.rooms.open(dir);
    await kernel.intake.scan(reopened, 5000);
    await kernel.intake.scan(reopened, 9000);
    expect(reopened.data.scene.elements.filter(el => !el.isDeleted)).toHaveLength(0);
    expect(Object.keys(reopened.data.imageRecords)).toHaveLength(2);
  });

  it("saves three large editable documents atomically and accepts their deletion", async () => {
    const { server, kernel, projectsDir } = await setupEnv();
    const client = new KernelHttpClient(server.baseUrl, server.kernelToken);
    const snap = await client.createProject(path.join(projectsDir, "long-text"));
    const text = "中文".repeat(1024 * 1024 * 2);
    const elements = [1, 2, 3].map(i => noteCard(text + i, i + ".txt", "text"));
    const send = (baseSeq: number, upsert: SceneElement[]) => client.updateScene(snap.projectId,
      { roomId: snap.roomId, upsert, remove: [], origin: "ui", baseSeq });
    expect((await send(0, elements)).seq).toBe(1);
    const saved = await kernel.store.readProject(snap.projectPath!);
    expect(saved.scene.elements.map((e, i) => e.customData?.markdown === text + (i + 1))).toEqual([true, true, true]);
    expect((await send(1, elements.map(e => ({ ...e, isDeleted: true })))).seq).toBe(2);
  }, 15000);

  it("copies only the specified Markdown bundle between projects, including after source close", async () => {
    const { kernel, projectsDir, server, deliverablesDir } = await setupEnv();
    const client = new KernelHttpClient(server.baseUrl, server.kernelToken);
    const a = await kernel.rooms.createAndOpen(path.join(projectsDir, "a"));
    const b = await kernel.rooms.createAndOpen(path.join(projectsDir, "b"));
    await fs.writeFile(path.join(deliverablesDir, "index.md"), "![test](a.png)");
    await fs.writeFile(path.join(deliverablesDir, "a.png"), TINY_PNG);
    const el = await kernel.delivery.prepareDocumentFolder(a, deliverablesDir);
    a.appendElements([el], "test");
    const bundle = cardOf(el)!.documentBundle!;
    const token = await client.copyBundle(a.projectId, a.roomId, bundle);
    await kernel.rooms.close(a.projectId);
    await expect(client.pasteBundle(b.projectId, b.roomId, bundle, "bad")).rejects.toThrow();
    await client.pasteBundle(b.projectId, b.roomId, bundle, token);
    expect((await client.fetchDocumentImage(b.projectId, bundle, "a.png", new AbortController().signal, true)).size).toBe(TINY_PNG.length);
  });

  it("abandons only the final unadopted request and releases its writer lease", async () => {
    const { server, kernel, projectsDir } = await setupEnv();
    const c = new KernelHttpClient(server.baseUrl, server.kernelToken);
    const dir = path.join(projectsDir, "canceled");
    const a = await c.createProject(dir, "canceled", "open-a");
    await c.openProject(dir, "open-b");
    expect(await c.closeProject(a.projectId, "ui", a.roomId, "open-a")).toEqual({ closed: false });
    expect(await c.closeProject(a.projectId, "ui", a.roomId, "open-b")).toEqual({ closed: true });
    const other = new CoreStudioKernel({ settingsDir: projectsDir });
    try { await other.rooms.open(dir); } finally { await other.close(); }
    const adopted = await c.openProject(dir, "open-c");
    await kernel.rooms.open(dir);
    expect(await c.closeProject(a.projectId, "ui", adopted.roomId, "open-c")).toEqual({ closed: false });
  });

  it("saves a separate recovery project without overwriting divergent scene files", async () => {
    const { kernel, projectsDir } = await setupEnv();
    const original = await kernel.rooms.createAndOpen(path.join(projectsDir, "external"));
    const record = await kernel.assets.ingestImageFromBuffer(original, { buffer: TINY_PNG, mimeType: "image/png" });
    const disk = path.join(original.projectPath, original.data.meta.sceneFile);
    const local = { ...original.data.scene, elements: [rect] };
    await fs.writeFile(disk, "external");
    await expect(original.assertWritable()).rejects.toMatchObject({ code: "CONFLICT" });
    const target = await kernel.store.saveRecoveryCopy(original.data, local, projectsDir);
    const copy = await kernel.store.readProject(target);
    expect(copy.meta.projectId).not.toBe(original.projectId);
    expect(copy.scene.elements).toEqual([rect]);
    expect(await fs.readFile(path.join(target, copy.imageRecords[record.fileId].assetPath))).toEqual(TINY_PNG);
    expect(await fs.readFile(disk, "utf8")).toBe("external");
  });

  it("首页合并两种项目，根目录恢复最近画布，移除记录不会删除文件或向 Agent 暴露历史", async () => {
    const { kernel, server, projectsDir } = await setupEnv();
    const client = new KernelHttpClient(server.baseUrl, server.kernelToken);
    const legacy = await kernel.store.createProject(path.join(projectsDir, "旧版"));
    const root = path.join(projectsDir, "新版");
    const project = await kernel.workspaces.create(root);
    const board = await project.createBoard("评审");
    await kernel.workspaces.remember(board);
    await kernel.workspaces.close(project.id);
    const list = await client.listProjects();
    expect(list.recent).toHaveLength(2);
    expect(list.recent).toContainEqual(expect.objectContaining({
      name:"新版", workspaceId:project.id, projectId:project.id, projectPath:root,
      lastOpenedAt:expect.any(String)
    }));
    expect(kernel.workspaces.listOpen()).toHaveLength(0);
    const opened = await client.openProject(root);
    expect(opened).toMatchObject({projectId:board.boardId,workspacePath:root});
    expect((await client.openProject(path.join(root,"boards",project.defaultBoardId))).projectId).toBe(project.defaultBoardId);
    await client.forgetProject(root);
    expect((await client.listProjects()).recent?.map(e => e.projectPath)).toEqual([legacy.projectPath]);
    expect((await client.openProject(root)).meta.workspaceId).toBe(project.id);
  });

  it("最后一张画布关闭后释放项目，其他窗口和活跃会话仍然受保护", async () => {
    const { kernel, server, projectsDir } = await setupEnv();
    const other = await setupEnv();
    const client = new KernelHttpClient(server.baseUrl, server.kernelToken);
    const ws = await kernel.workspaces.create(path.join(projectsDir, "工作台"));
    const a = await ws.openBoard(ws.defaultBoardId);
    const b = await ws.createBoard("二");
    const detach = a.subscribe(() => {}, "other");
    const close = (room: typeof a) => client.closeProject(room.boardId, "ui", room.roomId);
    expect((await close(a)).closed).toBe(false);
    detach();
    expect((await close(a)).closed).toBe(true);
    expect(kernel.workspaces.listOpen()).toHaveLength(1);
    const session = kernel.sessions.create(b, true);
    expect((await close(b)).closed).toBe(false);
    expect(session.live).toBe(true);
    session.end();
    await vi.waitFor(() => expect(kernel.workspaces.listOpen()).toHaveLength(0));
    expect((await other.kernel.workspaces.open(ws.root)).id).toBe(ws.id);
  });

  it("关闭唯一画布或放弃导航都释放占用，不误关已接管的项目", async () => {
    const { kernel, server, projectsDir } = await setupEnv();
    const c = new KernelHttpClient(server.baseUrl, server.kernelToken);
    const root = path.join(projectsDir, "桌面");
    const a = await c.workspace<{ projectId: string; roomId: string }>({
      action: "create",
      path: root,
      attempt: "one",
    });
    expect(await c.closeProject(a.projectId, "ui", a.roomId, "one")).toEqual({ closed: true });
    expect(kernel.workspaces.listOpen()).toHaveLength(0);
    const b = await c.openProject(root, "two");
    await c.openProject(root);
    expect(await c.closeProject(b.projectId, "ui", b.roomId, "two")).toEqual({ closed: false });
    expect(await c.closeProject(b.projectId, "ui", b.roomId)).toEqual({ closed: true });
    expect(kernel.workspaces.listOpen()).toHaveLength(0);
  });

  it("两个画布并发关联不丢记录，暂停与解除也通知同项目其他画布", async () => {
    const { kernel, server, projectsDir, deliverablesDir } = await setupEnv();
    const c = new KernelHttpClient(server.baseUrl, server.kernelToken);
    const ws = await kernel.workspaces.create(path.join(projectsDir, "设计"));
    const a = await ws.openBoard(ws.defaultBoardId);
    const b = await ws.createBoard("B");
    const events: string[] = [];
    b.subscribe((e) => {
      if (e.type === "linked.updated") events.push(e.projectId);
    });
    const dirs = ["甲", "乙", "丙", "丁"].map((n) => path.join(deliverablesDir, n));
    for (const d of dirs) await fs.mkdir(d);
    const results = await Promise.all(dirs.map((d, i) => c.linkDirectory(i % 2 ? a.boardId : b.boardId, d)));
    expect((await c.getLinkedDirectories(a.boardId)).roots).toHaveLength(4);
    await Promise.all([
      c.pauseDirectory(a.boardId, results[0].root.id, true),
      c.unlinkDirectory(b.boardId, results[1].root.id),
    ]);
    const { roots } = await c.getLinkedDirectories(b.boardId);
    expect(roots).toHaveLength(3);
    expect(roots.find((r) => r.id === results[0].root.id)?.paused).toBe(true);
    expect(events).toEqual(Array(6).fill(b.boardId));
  });

  it("关联目录扫描 dist 和 build，保留其他目录排除规则和四层深度限制", async () => {
    const { kernel, projectsDir, deliverablesDir } = await setupEnv();
    const room = await kernel.rooms.createAndOpen(path.join(projectsDir, "产物"));
    const visible = ["dist/index.html", "应用/build/预览.html", "dist/甲/乙/丙/说明.md"];
    const skipped = [
      "node_modules/dist/index.html", "dist-electron/index.html", "build/.cache/index.html",
      "dist/甲/乙/丙/丁/index.html",
    ];
    for (const relative of [...visible, ...skipped]) {
      const file = path.join(deliverablesDir, relative);
      await fs.mkdir(path.dirname(file), { recursive: true });
      await fs.writeFile(file, "示例");
    }
    await kernel.linkedDirs.linkDirectory(room.projectPath, deliverablesDir);
    const { files, roots } = await kernel.linkedDirs.getSnapshot(room.projectPath, { includeHostPaths: true });
    expect(files.map(file => file.relative).sort()).toEqual(visible.sort());
    expect(roots[0].scanLimits).toEqual({ depth: 4 });
  });

  it("同名网页放上画布时以所在文件夹区分，保留原文件名，不保存来源路径", async () => {
    const { kernel, projectsDir, deliverablesDir } = await setupEnv();
    const room = await kernel.rooms.createAndOpen(path.join(projectsDir, "同名"));
    for (const folder of ["第一轮", "第二轮"]) {
      await fs.mkdir(path.join(deliverablesDir, folder));
      await fs.writeFile(path.join(deliverablesDir, folder, "index.html"), "<title>支架评审</title>");
    }
    await kernel.linkedDirs.linkDirectory(room.projectPath, deliverablesDir);
    const { files, roots } = await kernel.linkedDirs.getSnapshot(room.projectPath, { includeHostPaths: false });
    expect(roots[0].scanLimits).toBeUndefined();
    for (const file of files) {
      const { element, name } = await kernel.delivery.prepareLinkedFile(room, file.id);
      expect(name).toBe("index.html");
      expect(cardOf(element)?.title).toBe(file.relative.replace("/", " · "));
      expect(JSON.stringify(element)).not.toContain(deliverablesDir);
    }
  });

  it("关联素材信息只读已授权的文件头，识别真实标题、原图尺寸，跳过失效文件", async () => {
    const { kernel, server, projectsDir, deliverablesDir } = await setupEnv();
    const room = await kernel.rooms.createAndOpen(path.join(projectsDir, "素材"));
    const client = new KernelHttpClient(server.baseUrl, server.kernelToken);
    const files = {
      "a.html": '<!--<title>注释</title>--><script>"<title>代码</title>"</script><TITLE> 车床 &amp;\n 控制 </TITLE>',
      "b.md": "---\ntitle: 示例\n---\n\n```\n# 示例\n```\n\n# **设计** [评审](./a.html)",
      "c.png": TINY_PNG,
      "d.html": "<title>Untitled</title>",
      "e.html": " ".repeat(70000) + "<title>不读到这里</title>",
      "f.md": "# 已过期",
    };
    for (const [name, data] of Object.entries(files)) await fs.writeFile(path.join(deliverablesDir, name), data);
    // Double precision can round a fractional mtime up to the next millisecond.
    await fs.utimes(path.join(deliverablesDir, "a.html"), 1798264765.362, 1798264765.362);
    await client.linkDirectory(room.projectId, deliverablesDir);
    const snapshot = await client.getLinkedDirectories(room.projectId);
    const stat = await fs.stat(path.join(deliverablesDir, "a.html"), { bigint: true });
    expect(snapshot.files.find(f => f.name === "a.html")?.modifiedAt).toBe(Number(stat.mtimeMs));
    await fs.writeFile(path.join(deliverablesDir, "f.md"), "# 另一个版本");
    const ids = snapshot.files.map(f => f.id);
    const result = await client.getLinkedMetadata(room.projectId, [...ids, "unknown"]);
    const info = (name: string) => result.find(item => item.id === snapshot.files.find(f => f.name === name)!.id);
    expect(info("a.html")?.title).toBe("车床 & 控制");
    expect(info("b.md")?.title).toBe("设计 评审");
    expect(info("c.png")).toMatchObject({ width: 1, height: 1 });
    expect(info("d.html")?.title).toBeUndefined();
    expect(info("e.html")?.title).toBeUndefined();
    expect(info("f.md")).toBeUndefined();
    expect(JSON.stringify(result)).not.toContain(deliverablesDir);
    await expect(client.getLinkedMetadata(room.projectId, Array(80).fill("x"))).rejects.toThrow();
    await client.unlinkDirectory(room.projectId, snapshot.roots[0].id);
    expect(await client.getLinkedMetadata(room.projectId, ids)).toEqual([]);
    expect(room.data.scene.elements).toEqual([]);
  });

  it("路径关联支持本地文件 URL、去重和无效目录反馈，不改变画布", async () => {
    const { kernel, server, projectsDir, deliverablesDir } = await setupEnv();
    const room = await kernel.rooms.createAndOpen(path.join(projectsDir, "参考"));
    const client = new KernelHttpClient(server.baseUrl, server.kernelToken);
    const dir = path.join(deliverablesDir, "样机 草图");
    await fs.mkdir(dir);
    await fs.writeFile(path.join(dir, "稿件.txt"), "样本");
    const first = await client.linkDirectory(room.projectId, new URL("file://" + dir).href);
    expect(first.added).toBe(true);
    expect((await client.linkDirectory(room.projectId, dir)).added).toBe(false);
    await expect(client.linkDirectory(room.projectId, "资料")).rejects.toThrow("绝对路径");
    await expect(client.linkDirectory(room.projectId, path.join(dir, "稿件.txt"))).rejects.toThrow("文件夹");
    await expect(client.linkDirectory(room.projectId, dir + "-missing")).rejects.toThrow("文件夹");
    const snapshot = await client.getLinkedDirectories(room.projectId);
    expect(snapshot.roots).toHaveLength(1);
    expect(snapshot.files.map(f => f.name)).toEqual(["稿件.txt"]);
    expect(room.data.scene.elements).toEqual([]);
  });

  it("项目被占用时保留写入保护，并明确标记占用原因", async () => {
    const owner = await setupEnv();
    const other = await setupEnv();
    const project = await owner.kernel.rooms.createAndOpen(path.join(owner.projectsDir, "评审"));
    const client = new KernelHttpClient(other.server.baseUrl, other.server.kernelToken);
    await expect(client.openProject(project.projectPath)).rejects.toMatchObject({
      status: 409, reason: "PROJECT_IN_USE", message: "此项目已在另一个 CoreStudio 中打开。",
    });
    expect(other.kernel.rooms.getByPath(project.projectPath)).toBeNull();
    await owner.kernel.rooms.close(project.projectId);
    expect((await client.openProject(project.projectPath)).projectId).toBe(project.projectId);
  });

  it("单画布项目直接打开，保留原目录结构和场景", async () => {
    const { kernel, server, projectsDir } = await setupEnv();
    const client = new KernelHttpClient(server.baseUrl, server.kernelToken);
    const original = await kernel.store.createProject(path.join(projectsDir, "设计"));
    const root = original.projectPath;
    const file = path.join(root, "project.json");
    const before = await fs.readFile(file);
    const opened = await client.openProject(root);
    expect(opened).toMatchObject({ projectId: original.meta.projectId, projectPath: root, scene: original.scene });
    expect((await client.openProject(root)).roomId).toBe(opened.roomId);
    expect(await fs.readFile(file)).toEqual(before);
    await client.updateScene(opened.projectId, {
      roomId: opened.roomId, upsert: [rect], remove: [], origin: "ui", baseSeq: opened.seq,
    });
    await kernel.rooms.close(opened.projectId);
    const reopened = await client.openProject(root);
    expect(reopened.projectId).toBe(opened.projectId);
    expect(reopened.scene.elements).toContainEqual(expect.objectContaining({ id: rect.id }));
    for (const entry of ["workspace.json", "catalog.sqlite", "boards"]) {
      await expect(fs.stat(path.join(root, entry))).rejects.toMatchObject({ code: "ENOENT" });
    }
  });

  it("keeps desktop recents independent of active rooms and never deletes the project", async () => {
    const { kernel, server, projectsDir } = await setupEnv();
    const first = await kernel.rooms.createAndOpen(path.join(projectsDir, "first"));
    const other = await kernel.rooms.createAndOpen(path.join(projectsDir, "other"));
    const headers = { Authorization: `Bearer ${server.kernelToken}`, "Content-Type": "application/json" };
    const list = async () => (await (await fetch(`${server.baseUrl}/api/projects?recent=1`, { headers })).json()).data.recent;
    const body = JSON.stringify({ projectPath: first.projectPath });
    expect((await list())[0].projectPath).toBe(other.projectPath);
    expect((await fetch(`${server.baseUrl}/api/projects/open`, { method: "POST", headers, body })).ok).toBe(true);
    expect((await list())[0].projectPath).toBe(first.projectPath);
    const url = `${server.baseUrl}/api/projects/forget`;
    expect((await fetch(url, { method: "POST", body })).ok).toBe(false);
    expect((await fetch(url, { method: "POST", headers, body })).ok).toBe(true);
    expect(await list()).toHaveLength(1);
    expect(kernel.rooms.get(first.projectId)).toBe(first);
    expect(await kernel.store.isCoreStudioProject(first.projectPath)).toBe(true);
  });

  it("serves only the referenced V1 text document and rejects non-HTML update targets", async () => {
    const { projectsDir, kernel, server } = await setupEnv();
    const room = await kernel.rooms.createAndOpen(path.join(projectsDir, "legacy"));
    const ref = `files/${randomUUID()}/test.md`;
    const full = path.join(room.projectPath, "assets", ref);
    await fs.mkdir(path.dirname(full), { recursive: true });
    await fs.writeFile(full, "# Design");
    const read = () => fetch(`${server.baseUrl}/api/projects/${room.projectId}/documents/${encodeURIComponent(ref)}`, {
      headers: { Authorization: `Bearer ${server.kernelToken}` },
    });
    expect((await read()).ok).toBe(false);
    room.appendElements([{ ...rect, type: "embeddable", link: "https://file.corestudio.invalid/" + encodeURIComponent(ref) }], "legacy");
    expect(await (await read()).text()).toBe("# Design");
    await expect(kernel.delivery.writeHtmlCard(room, {
      elementId: rect.id, expectedVersion: "unknown", source: "<html>different</html>",
    })).rejects.toMatchObject({ code: "CONFLICT" });
    await fs.unlink(full);
    await fs.symlink(path.join(room.projectPath, "project.json"), full);
    expect((await read()).ok).toBe(false);
  });

  it("does not repopulate the linked index when a scan outlives its room", async () => {
    const { kernel, projectsDir, deliverablesDir } = await setupEnv();
    const room = await kernel.rooms.createAndOpen(path.join(projectsDir, "scan-close"));
    await fs.writeFile(path.join(deliverablesDir, "ref.png"), TINY_PNG);
    await kernel.linkedDirs.linkDirectory(room.projectPath, deliverablesDir);
    const scan = () => kernel.linkedDirs.getSnapshot(room.projectPath, { includeHostPaths: false });
    const pending = expect(scan()).rejects.toMatchObject({ code: "CONFLICT" });
    await kernel.rooms.close(room.projectId);
    await pending;
    expect(kernel.linkedDirs["scans"].size).toBe(0);
    expect(kernel.linkedDirs["index"].has(room.projectPath)).toBe(false);
    await kernel.rooms.open(room.projectPath);
    expect((await scan()).files).toHaveLength(1);
    expect(kernel.linkedDirs["index"].has(room.projectPath)).toBe(true);
  });

  it("pauses indexing locally and resumes without losing the directory grant", async () => {
    const { kernel, server, projectsDir, deliverablesDir } = await setupEnv();
    const room = await kernel.rooms.createAndOpen(path.join(projectsDir, "paused"));
    await fs.writeFile(path.join(deliverablesDir, "ref.png"), TINY_PNG);
    const linked = await kernel.linkedDirs.linkDirectory(room.projectPath, deliverablesDir);
    if (!linked) throw new Error("Expected a linked directory");
    const { root } = linked;
    const snapshot = () => kernel.linkedDirs.getSnapshot(room.projectPath, { includeHostPaths: false });
    for (const paused of [true, false]) {
      const res = await fetch(`${server.baseUrl}/api/projects/${room.projectId}/linked/${root.id}`, {
        method: "POST", headers: { Authorization: `Bearer ${server.kernelToken}`, "Content-Type": "application/json" }, body: JSON.stringify({ paused }),
      });
      expect(res.ok).toBe(true);
      const view = await snapshot();
      expect(view.roots[0]?.paused).toBe(paused);
      expect(view.files).toHaveLength(paused ? 0 : 1);
    }
  });

  it("serves bounded, room-scoped thumbnail batches without leaking originals or caching holes", async () => {
    const { projectsDir, kernel, server } = await setupEnv();
    const room = await kernel.rooms.createAndOpen(path.join(projectsDir, "batch"));
    const hash = "a".repeat(64);
    const dir = path.join(room.projectPath, "cache", "thumbnails");
    await fs.mkdir(dir, { recursive: true });
    for (const id of ["a", "b", "large", "small"]) {
      room.data.imageRecords[id] = { fileId: id, width: id === "small" ? 50 : 800, height: 100,
        assetPath: `${id}.png`, contentHash: hash, mimeType: "image/png", createdAt: "" };
      await fs.writeFile(path.join(room.projectPath, `${id}.png`), "original");
      await fs.writeFile(path.join(dir, `${id}-800x100-320.${id === "b" ? "jpg" : "png"}`),
        id === "large" ? Buffer.alloc(262145) : `thumb-${id}`);
    }
    const client = new KernelHttpClient(server.baseUrl, server.kernelToken);
    const keys: [string, string][] = [["b", hash], ["a", hash]];
    const url = (items: unknown) => `${server.baseUrl}/api/projects/${room.projectId}/thumbnails?` +
      new URLSearchParams({ room: room.roomId, items: JSON.stringify(items) });
    const headers = { Authorization: `Bearer ${server.getBoardToken(room.projectId)}` };
    expect((await fetch(url(keys))).status).toBe(401);
    expect((await fetch(url(keys), { headers })).headers.get("cache-control")).toContain("immutable");
    for (const invalid of [[], [keys[0], keys[0]], [["../bad", null]], Array.from({ length: 25 }, (_, i) => [`id${i}`, null])]) {
      expect((await fetch(url(invalid), { headers })).status).toBe(400);
    }
    await expect(client.fetchThumbnails(room.projectId, "old", keys)).rejects.toThrow(/409/);
    const partial: [string, string][] = [keys[0], ["missing", hash], keys[1], ["large", hash], ["small", hash]];
    expect((await fetch(url(partial), { headers })).headers.get("cache-control")).toBe("no-store");
    const results = await client.fetchThumbnails(room.projectId, room.roomId, partial);
    expect(results.map(r => r?.mimeType ?? null)).toEqual(["image/jpeg", null, "image/png", null, null]);
    expect(results[0]?.blob.size).toBe(7);
    expect(await client.fetchThumbnails(room.projectId, room.roomId, [["a", "b".repeat(64)]])).toEqual([null]);
  });

  it("shares cached linked thumbnails and does not add an original to the project for a preview", async () => {
    const { projectsDir, deliverablesDir, kernel, server, thumbGen } = await setupEnv({ withThumbGen: true });
    const room = await kernel.rooms.createAndOpen(path.join(projectsDir, "gallery"));
    await fs.writeFile(path.join(deliverablesDir, "photo.png"), TINY_PNG);
    await kernel.linkedDirs.linkDirectory(room.projectPath, deliverablesDir);
    const { files } = await kernel.linkedDirs.getSnapshot(room.projectPath, { includeHostPaths: false });
    const get = () => fetch(`${server.baseUrl}/api/projects/${room.projectId}/linked/${files[0].id}/raw?r=thumb`, {
      headers: { Authorization: `Bearer ${server.kernelToken}` },
    });
    for (const result of await Promise.all([get(), get()])) {
      expect(result.status).toBe(200);
      expect(result.headers.get("x-corestudio-rendition")).toBe("thumb");
      expect(Buffer.from(await result.arrayBuffer())).toEqual(TINY_PNG);
    }
    expect(thumbGen).toHaveBeenCalledTimes(1);
    expect(room.data.imageRecords).toEqual({});
  });

  it("resolves linked document images only inside the indexed folder and revokes scoped previews", async () => {
    const { kernel, server, projectsDir, deliverablesDir } = await setupEnv();
    const room = await kernel.rooms.createAndOpen(path.join(projectsDir, "illustrated"));
    const dir = path.join(deliverablesDir, "report");
    await fs.mkdir(path.join(dir, "assets"), { recursive: true });
    const name = "图 1.svg";
    const svg = '<svg xmlns="http://www.w3.org/2000/svg" width="20" height="20"/>';
    const src = "./assets/图%201.svg?version=2#test";
    const script = `<script>const text = '<img src="ignored.png">'</script>`;
    const html = `${script}<IMG alt='demo' SRC="${src}"><img src="https://example.test/logo.png">`;
    await fs.writeFile(path.join(dir, "report.html"), html);
    await fs.writeFile(path.join(dir, "report.md"), `![图](${src})`);
    await fs.writeFile(path.join(dir, "assets", name), svg);
    await fs.writeFile(path.join(dir, name), "sibling");
    await fs.writeFile(path.join(deliverablesDir, name), "parent");
    await fs.symlink(path.join(deliverablesDir, name), path.join(dir, "outside.svg"));
    await kernel.linkedDirs.linkDirectory(room.projectPath, deliverablesDir);
    const { files } = await kernel.linkedDirs.getSnapshot(room.projectPath, { includeHostPaths: false });
    const doc = files.find(f => f.kind === "markdown")!;
    const page = files.find(f => f.kind === "html")!;
    const client = new KernelHttpClient(server.baseUrl, server.getBoardToken(room.projectId));
    const image = (source: string) => client.fetchDocumentImage(room.projectId, doc.id, source, new AbortController().signal);
    expect((await image(src)).size).toBe(Buffer.byteLength(svg));
    expect((await image(name)).size).toBe(7);
    for (const bad of ["../图 1.svg", "%2e%2e/图%201.svg", "outside.svg", "report.html", "/图 1.svg", "file:///a.png"]) {
      await expect(image(bad)).rejects.toThrow("Document image unavailable");
    }
    const frame = await client.presentationUrl(room.projectId, "linked_" + page.id);
    const body = await (await fetch(frame)).text();
    expect(body.includes(script) && body.includes('src="https://example.test/logo.png"')).toBe(true);
    const url = body.match(/alt='demo' src="([^"]+)"/)?.[1];
    if (!url?.startsWith(server.baseUrl + "/")) throw Error("Missing scoped image URL");
    const response = await fetch(url, { headers: { Origin: "null" } });
    expect(response.headers.get("access-control-allow-origin")).toBeNull();
    expect(response.headers.get("content-security-policy")).toContain("sandbox");
    expect(await response.text()).toBe(svg);
    const changed = new URL(url);
    changed.pathname = changed.pathname.replace(/images\/.+$/, "images/other.svg");
    expect((await fetch(changed)).status).toBe(401);
    await kernel.linkedDirs.pauseDirectory(room.projectPath, page.rootId, true);
    expect((await fetch(url)).status).toBe(404);
    await kernel.linkedDirs.pauseDirectory(room.projectPath, page.rootId, false);
    expect((await fetch(url)).status).toBe(200);
    await kernel.rooms.close(room.projectId);
    await kernel.rooms.open(room.projectPath);
    expect((await fetch(url)).status).toBe(401);
  });

  it("prepares an offline document from a desktop folder without linking or committing the scene", async () => {
    const { kernel, server, projectsDir, deliverablesDir: dir } = await setupEnv();
    const room = await kernel.rooms.createAndOpen(path.join(projectsDir, "one-shot"));
    const client = new KernelHttpClient(server.baseUrl, server.kernelToken);
    const prepare = () => client.prepareDocumentFolder(room.projectId, room.roomId, dir);
    await fs.mkdir(path.join(dir, "styles"));
    await fs.writeFile(path.join(dir, "index.html"), '<link rel="stylesheet" href="styles/main.css">');
    await fs.writeFile(path.join(dir, "styles/main.css"), 'body{background:url(../hero.png)}');
    await fs.writeFile(path.join(dir, "hero.png"), TINY_PNG);
    await fs.writeFile(path.join(dir, "unused.png"), "not referenced");
    await fs.writeFile(path.join(dir, "brief.md"), "![材料](hero.png)");
    const page = (await prepare()).element;
    expect(page.customData?.linkedFileId).toBeUndefined();
    const asset = cardOf(page)?.assetRef;
    if (!asset) throw Error("Missing HTML asset");
    await fs.unlink(path.join(dir, "index.html"));
    const note = (await prepare()).element;
    const bundle = cardOf(note)?.documentBundle;
    if (!bundle) throw Error("Missing document images");
    expect(room.data.scene.elements).toHaveLength(0);
    expect(await kernel.linkedDirs.getSnapshot(room.projectPath, { includeHostPaths: true })).toEqual({ roots: [], files: [] });
    const objects = await fs.readdir(path.join(room.projectPath, room.data.meta.assetsDir, "document-images"));
    expect(objects.filter(file => file.endsWith(".png"))).toHaveLength(1);
    await fs.rm(dir, { recursive: true });
    const html = await (await fetch(await client.presentationUrl(room.projectId, asset))).text();
    const css = html.match(/href="([^"]+)"/)?.[1];
    if (!css?.startsWith(server.baseUrl + "/")) throw Error("Missing offline CSS");
    expect(await (await fetch(css)).text()).toContain("/images/hero.png");
    const image = await client.fetchDocumentImage(room.projectId, bundle, "hero.png", new AbortController().signal, true);
    expect(image.size).toBe(TINY_PNG.length);
  });

  it("rejects embedded and stale folder imports, ambiguous entries, symlinks and paused grants", async () => {
    const { kernel, server, projectsDir, deliverablesDir: dir, root } = await setupEnv();
    const room = await kernel.rooms.createAndOpen(path.join(projectsDir, "restricted"));
    const client = new KernelHttpClient(server.baseUrl, server.kernelToken);
    const board = new KernelHttpClient(server.baseUrl, server.getBoardToken(room.projectId));
    const prepare = () => client.prepareDocumentFolder(room.projectId, room.roomId, dir);
    await fs.writeFile(path.join(dir, "brief.md"), "![x](figures/test.png)");
    await fs.writeFile(path.join(dir, "other.txt"), "other");
    await expect(board.prepareDocumentFolder(room.projectId, room.roomId, dir)).rejects.toThrow("Desktop");
    await expect(client.prepareDocumentFolder(room.projectId, "old", dir)).rejects.toThrow("重新打开");
    await expect(prepare()).rejects.toThrow("多份文档");
    await fs.unlink(path.join(dir, "other.txt"));
    await fs.writeFile(path.join(root, "test.png"), TINY_PNG);
    await fs.symlink(root, path.join(dir, "figures"), "dir");
    await expect(prepare()).rejects.toThrow("figures/test.png");
    const linked = await kernel.linkedDirs.linkDirectory(room.projectPath, dir);
    await kernel.linkedDirs.pauseDirectory(room.projectPath, linked!.root.id, true);
    await expect(prepare()).rejects.toThrow("关联目录");
    expect(room.data.scene.elements).toHaveLength(0);
  });

  it("resolves CSS from the stylesheet without granting unrelated paths or changing script strings", () => {
    const paths: string[] = [];
    const collect = (name: string) => { paths.push(name); return "mapped"; };
    const css = `/* url(ignored.png) */ @import url(other.css);
      @font-face{font-family:Test;src:local('A'),url('../fonts/demo.woff2?v=1') format('woff2')}
      .a{background:linear-gradient(red,blue), url(../figures/a%20b.png);content:'url(example.png)'}
      .b{background:url(../../secret.png),url(data:image/png;base64,AAAA),url(https://example.test/a.png),url(a.js)}`;
    const output = mapStyleUrls(css, "styles/main.css", collect);
    expect(paths).toEqual(["fonts/demo.woff2", "figures/a b.png"]);
    expect(output).toContain("content:'url(example.png)'");
    expect(output).toContain("@import url(other.css)");
    const script = `<script>const example = '<link rel="stylesheet" href="example.css">'</script>`;
    const page = `${script}<style>.hero{background-image:url(hero.svg)}</style><p style="background:url(tile.png)">Demo</p>`;
    expect(mapHtmlResources(page, collect)).toContain(script);
    expect(paths.slice(2).sort()).toEqual(["hero.svg", "tile.png"]);
    expect(mapHtmlResources(`<base href="https://example.test/">${page}`, collect)).not.toContain("mapped");
    expect(mapHtmlResources(page, collect, false)).toBe(page);
  });

  it("keeps styles and fonts private to HTML previews, including an offline relocated copy", async () => {
    const { kernel, server, projectsDir, deliverablesDir } = await setupEnv();
    const room = await kernel.rooms.createAndOpen(path.join(projectsDir, "styled"));
    const page = '<link rel="stylesheet" href="styles/design.css"><div class="hero">Sample</div>';
    const css = `@font-face{font-family:Sample;src:url(../body.woff2)}.hero{background:url('../图%201.svg')}`;
    const svg = '<svg xmlns="http://www.w3.org/2000/svg" width="24" height="24"/>';
    const styleFile = path.join(deliverablesDir, "styles/design.css");
    await fs.mkdir(path.dirname(styleFile));
    await fs.writeFile(path.join(deliverablesDir, "page.html"), page);
    await fs.writeFile(styleFile, css);
    await fs.writeFile(path.join(deliverablesDir, "图 1.svg"), svg);
    await fs.writeFile(path.join(deliverablesDir, "body.woff2"), "fixture-font");
    await kernel.linkedDirs.linkDirectory(room.projectPath, deliverablesDir);
    const { files } = await kernel.linkedDirs.getSnapshot(room.projectPath, { includeHostPaths: false });
    expect(files.map(f => f.kind).sort()).toEqual(["html", "image"]);
    const doc = files.find(f => f.kind === "html")!;
    const verify = async (projectId: string, ref: string) => {
      const client = new KernelHttpClient(server.baseUrl, server.getBoardToken(projectId));
      const preview = await fetch(await client.presentationUrl(projectId, ref));
      expect(preview.headers.get("content-security-policy")).toContain("sandbox");
      const sheet = (await preview.text()).match(/href="([^"]+)"/)?.[1];
      if (!sheet?.startsWith(server.baseUrl + "/")) throw Error("Missing stylesheet URL");
      const response = await fetch(sheet, { headers: { Origin: "null" } });
      expect(response.headers.get("content-type")).toContain("text/css");
      expect(response.headers.has("access-control-allow-origin")).toBe(false);
      const links = Array.from((await response.text()).matchAll(/url\("([^"]+)"\)/g), m => m[1]);
      if (links.length !== 2 || links.some(url => !url.startsWith(server.baseUrl + "/"))) throw Error("Missing CSS dependencies");
      const font = await fetch(links[0], { headers: { Origin: "null" } });
      expect(font.headers.get("content-type")).toBe("font/woff2");
      expect(font.headers.has("access-control-allow-origin")).toBe(false);
      expect(await font.text()).toBe("fixture-font");
      expect(await (await fetch(links[1])).text()).toBe(svg);
      expect((await fetch(sheet.split("?")[0], { headers: { Authorization: `Bearer ${server.kernelToken}` } })).status).toBe(403);
      return sheet;
    };
    const sheet = await verify(room.projectId, "linked_" + doc.id);
    await kernel.delivery.placeLinkedFileOnCanvas(room, doc.id);
    await fs.writeFile(styleFile, ".hero{background:url(../missing.svg)}");
    await expect(kernel.delivery.placeLinkedFileOnCanvas(room, doc.id)).rejects.toThrow("missing.svg");
    expect(room.data.scene.elements).toHaveLength(1);
    await kernel.linkedDirs.pauseDirectory(room.projectPath, doc.rootId, true);
    expect((await fetch(sheet)).status).toBe(404);
    await kernel.rooms.close(room.projectId);
    await fs.rm(deliverablesDir, { recursive: true });
    const destination = path.join(projectsDir, "moved");
    await fs.rename(room.projectPath, destination);
    const moved = await kernel.rooms.open(destination);
    const asset = cardOf(moved.data.scene.elements[0])?.assetRef;
    if (!asset) throw Error("Missing HTML copy");
    await verify(moved.projectId, asset);
  });

  it("moves illustrated Markdown and HTML copies offline with one immutable image and no source dependency", async () => {
    const { kernel, server, projectsDir, deliverablesDir } = await setupEnv();
    const room = await kernel.rooms.createAndOpen(path.join(projectsDir, "before"));
    const svg = '<svg xmlns="http://www.w3.org/2000/svg" width="42" height="32"/>';
    const folder = path.join(deliverablesDir, "figures");
    await fs.mkdir(folder);
    await fs.writeFile(path.join(folder, "图 1.svg"), svg);
    await fs.writeFile(path.join(folder, "same.svg"), svg);
    const md = "# 测试\n\n![图][one]\n\n[one]: ./figures/图%201.svg\n\n`![code](missing.svg)`";
    const html = '<!doctype html><title>测试</title><img src="figures/same.svg">';
    await fs.writeFile(path.join(deliverablesDir, "copy.md"), md);
    await fs.writeFile(path.join(deliverablesDir, "copy.html"), html);
    await fs.writeFile(path.join(folder, "unused.svg"), svg.replace("42", "81"));
    await fs.writeFile(path.join(deliverablesDir, "missing.md"), "![a](figures/unused.svg) ![b](absent.png)");
    await kernel.linkedDirs.linkDirectory(room.projectPath, deliverablesDir);
    const { files } = await kernel.linkedDirs.getSnapshot(room.projectPath, { includeHostPaths: false });
    const place = (name: string) => kernel.delivery.placeLinkedFileOnCanvas(room, files.find(f => f.name === name)!.id);
    await place("copy.md");
    await place("copy.html");
    expect(room.data.scene.elements.every(el => !el.customData?.linkedFileId)).toBe(true);
    await expect(place("missing.md")).rejects.toThrow("absent.png");
    expect(room.data.scene.elements).toHaveLength(2);
    expect(Object.keys(room.data.imageRecords)).toHaveLength(0);
    const objects = path.join(room.projectPath, room.data.meta.assetsDir, "document-images");
    const stored = await fs.readdir(objects);
    expect(stored.filter(name => name.endsWith(".svg"))).toHaveLength(1);
    expect(stored.some(name => name.startsWith(".import-"))).toBe(false);
    const replacement = svg.replace("42", "24");
    await fs.writeFile(path.join(folder, "图 1.svg"), replacement);
    await place("copy.md");
    expect((await fs.readdir(objects)).filter(name => name.endsWith(".svg"))).toHaveLength(2);
    await kernel.rooms.close(room.projectId);
    await fs.rm(deliverablesDir, { recursive: true });
    const moved = path.join(projectsDir, "after");
    await fs.rename(room.projectPath, moved);
    const next = await kernel.rooms.open(moved);
    const cards = next.data.scene.elements.map(cardOf);
    const note = cards.find(c => c?.kind === "markdown");
    const page = cards.find(c => c?.kind === "html");
    if (!note?.documentBundle || !page?.assetRef) throw Error("Missing document identity");
    expect(note.markdown).toBe(md);
    const client = new KernelHttpClient(server.baseUrl, server.getBoardToken(next.projectId));
    const other = cards.filter(c => c?.kind === "markdown")[1];
    if (!other?.documentBundle) throw Error("Missing updated document identity");
    expect(other.documentBundle).not.toBe(note.documentBundle);
    const read = (src: string) => client.fetchDocumentImage(next.projectId, note.documentBundle!, src, new AbortController().signal, true);
    const readVersion = async (bundle: string) => {
      const src = encodeURIComponent("figures/图%201.svg");
      const res = await fetch(`${server.baseUrl}/api/projects/${next.projectId}/bundles/${bundle}/images/${src}`,
        { headers: { Authorization: `Bearer ${server.kernelToken}` } });
      return res.text();
    };
    expect(await readVersion(note.documentBundle)).toBe(svg);
    expect(await readVersion(other.documentBundle)).toBe(replacement);
    expect((await read("./figures/图%201.svg")).size).toBe(Buffer.byteLength(svg));
    await expect(read("figures/same.svg")).rejects.toThrow("unavailable");
    await expect(read("../figures/图%201.svg")).rejects.toThrow("unavailable");
    const { handle } = await kernel.assets.openPresentationHtml(next, page.assetRef);
    try { expect(await handle.readFile("utf8")).toBe(html); } finally { await handle.close(); }
    const frame = await client.presentationUrl(next.projectId, page.assetRef);
    const preview = await (await fetch(frame)).text();
    const url = preview.match(/<img src="([^"]+)"/)?.[1];
    if (!url?.startsWith(server.baseUrl + "/")) throw Error("Missing offline image URL");
    expect(await (await fetch(url)).text()).toBe(svg);
    expect((await fetch(url.split("?")[0])).status).toBe(401);
  });

  it("preserves TXT, Markdown and HTML copies after removing the linked sources and reopening", async () => {
    const { projectsDir, kernel, deliverablesDir, server } = await setupEnv();
    const room = await kernel.rooms.createAndOpen(path.join(projectsDir, "documents"));
    const source = "# 样机\n\n**材料**\t<零件>\n";
    const html = "<!doctype html><title>样机</title><button>方案</button>";
    for (const ext of ["TXT", "markdown", "htm"]) {
      await fs.writeFile(path.join(deliverablesDir, `review.${ext}`), ext === "htm" ? html : source);
    }
    await kernel.linkedDirs.linkDirectory(room.projectPath, deliverablesDir);
    const { files } = await kernel.linkedDirs.getSnapshot(room.projectPath, { includeHostPaths: false });
    expect(files.map(f => f.kind).sort()).toEqual(["html", "markdown", "text"]);
    for (const file of files) {
      await kernel.delivery.placeLinkedFileOnCanvas(room, file.id);
      await fs.unlink(path.join(deliverablesDir, file.name));
    }
    await kernel.rooms.close(room.projectId);
    const reopened = await kernel.rooms.open(room.projectPath);
    const cards = reopened.data.scene.elements.map(cardOf);
    expect(cards).toHaveLength(3);
    for (const kind of ["text", "markdown"]) {
      expect(cards.find(card => card?.kind === kind)).toMatchObject({ kind, markdown: source });
    }
    const asset = cards.find(card => card?.kind === "html")?.assetRef;
    expect(asset).toBeTruthy();
    const { handle } = await kernel.assets.openPresentationHtml(reopened, asset!);
    try { expect(await handle.readFile("utf8")).toBe(html); } finally { await handle.close(); }
    const client = new KernelHttpClient(server.baseUrl, server.kernelToken);
    const response = await fetch(await client.presentationUrl(reopened.projectId, asset!));
    expect(response.headers.get("content-security-policy")).toContain("sandbox");
    // Remove only the preview bootstrap when comparing the streamed document.
    const preview = await response.text();
    expect(preview.replace(/<script>[\s\S]*?<\/script>/, "").startsWith(html)).toBe(true);
    expect(preview).toContain("corestudio:exit-presentation-fullscreen");
  });

  it("prepares linked files without committing a scene edit and preserves extreme aspect ratios", async () => {
    const { projectsDir, kernel, deliverablesDir, server } = await setupEnv();
    const room = await kernel.rooms.createAndOpen(path.join(projectsDir, "placement"));
    const file = path.join(deliverablesDir, "banner.svg");
    await fs.writeFile(file, '<svg xmlns="http://www.w3.org/2000/svg" width="1600" height="100"></svg>');
    await kernel.delivery.writeImages(room, { files: [file] });
    expect(room.data.scene.elements[0]).toMatchObject({ width: 560, height: 35 });
    await kernel.linkedDirs.linkDirectory(room.projectPath, deliverablesDir);
    const { files } = await kernel.linkedDirs.getSnapshot(room.projectPath, { includeHostPaths: false });
    const res = await fetch(`${server.baseUrl}/api/projects/${room.projectId}/linked/${files[0].id}/prepare`, {
      method: "POST", headers: { Authorization: `Bearer ${server.kernelToken}` },
    });
    expect(res.status).toBe(200);
    const { data } = await res.json();
    expect(data.element).toMatchObject({ width: 480, height: 30, fileId: data.record.fileId });
    expect(room.data.scene.elements).toHaveLength(1);
  });

  it("preserves custom CLI files before changing anything and upgrades V1 managed files", async () => {
    const { root } = await setupEnv();
    const homeDir = path.join(root, "home");
    const resourcesPath = path.join(root, "Contents", "Resources");
    const cli = path.join(homeDir, ".local/bin/corestudio");
    const skill = path.join(homeDir, ".agents/skills/corestudio/SKILL.md");
    const receipt = path.join(homeDir, "Library/Application Support/Excalidraw Image Board/agent-integration.json");
    const bundle = path.join(resourcesPath, "agent-integration");
    const exe = path.join(resourcesPath, "../MacOS/CoreStudio");
    const setup = () => runIntegrationSetup([], { homeDir, resourcesPath, appVersion: "2" });
    const hash = (s: string) => createHash("sha256").update(s).digest("hex");
    for (const file of [cli, skill, receipt, exe, path.join(bundle, "contract.json")]) {
      await fs.mkdir(path.dirname(file), { recursive: true });
    }
    await fs.writeFile(exe, "fixture");
    await fs.writeFile(path.join(bundle, "contract.json"), '{"integrationVersion":"2"}');
    await fs.writeFile(path.join(bundle, "SKILL.md"), "new");
    await fs.writeFile(cli, "private");
    expect((await setup()).ok).toBe(false);
    expect(await fs.readFile(cli, "utf8")).toBe("private");
    await expect(fs.access(skill)).rejects.toMatchObject({ code: "ENOENT" });
    await fs.writeFile(skill, "old");
    await fs.writeFile(cli, "managed");
    await fs.writeFile(receipt, JSON.stringify({ skillSha256: hash("old"), cliSha256: hash("managed") }));
    expect((await setup()).ok).toBe(true);
    expect(await fs.readFile(skill, "utf8")).toBe("new");
    const installed = JSON.parse(await fs.readFile(receipt, "utf8"));
    expect(installed.cliSha256).toBe(hash(await fs.readFile(cli, "utf8")));
    expect(installed.skillSha256).toBe(hash("new"));
    await fs.writeFile(cli, "hand edit");
    expect((await setup()).ok).toBe(false);
    expect(await fs.readFile(cli, "utf8")).toBe("hand edit");
  });

  async function agentSession(server: RunningKernelServer) {
    const client = new Client({ name: "reviewer", version: "2" });
    await client.connect(new StreamableHTTPClientTransport(new URL(server.mcpUrl), {
      requestInit: { headers: { Authorization: `Bearer ${server.kernelToken}` } },
    }));
    cleanups.push(() => client.close());
    return async (name: string, args: Record<string, unknown> = {}) => {
      const res = await client.callTool({ name, arguments: args });
      return JSON.parse((res.content as { text: string }[])[0].text);
    };
  }

  it("桌面活动流只汇总已关注房间的任务和投递，不参与视口、历史和占用判定", async () => {
    const { server, projectsDir, kernel, deliverablesDir } = await setupEnv();
    const space = await kernel.workspaces.create(path.join(projectsDir, "工作台"));
    const a = await space.openBoard(space.defaultBoardId);
    const b = await space.createBoard("B");
    const url = server.baseUrl.replace("http", "ws") + "/ws/activity?token=";
    const socket = new WebSocket(url + server.kernelToken);
    const events: import("./roomActivity").ActivityUpdate[] = [];
    socket.on("message", (raw) => events.push(JSON.parse(String(raw))));
    cleanups.push(async () => {
      socket.close();
    });
    await new Promise<void>((resolve, reject) => {
      socket.once("error", reject);
      socket.once("open", () => resolve());
    });
    const watch = (room: typeof a) =>
      socket.send(JSON.stringify([{ projectId: room.boardId, roomId: room.roomId }]));
    watch(a);
    await vi.waitFor(() =>
      expect(events.at(-1)).toMatchObject({ roomId: a.roomId, activity: { delivered: 0, agent: 0 } }),
    );
    expect(a.hasOtherViews("ui")).toBe(false);
    expect(await kernel.workspaces.recentProjects()).toEqual([]);
    const call = await agentSession(server);
    expect((await call("open_board", { workspaceId: space.id, boardId: a.boardId })).ok).toBe(true);
    expect(events).toHaveLength(1);
    expect((await call("write_markdown", { source: "不应出现在状态流" })).ok).toBe(true);
    const files = ["a.md", "b.md"].map((name) => path.join(deliverablesDir, name));
    for (const file of files) await fs.writeFile(file, "不应出现在状态流");
    await kernel.delivery.deliverFiles(a, { files, task: "不要传到导航" });
    await vi.waitFor(() => expect(events.at(-1)?.activity).toMatchObject({ agent: 0, delivered: 3 }));
    expect(events.some((e) => e.activity?.agent === 1)).toBe(true);
    expect(JSON.stringify(events)).not.toMatch(/不应出现在状态流|不要传到导航|scene|elements|projectPath/);
    await kernel.delivery.writeHtmlCard(b, { source: "<p>其他画布</p>" });
    watch(b);
    await vi.waitFor(() =>
      expect(events.at(-1)).toMatchObject({ roomId: b.roomId, activity: { delivered: 1 } }),
    );
    await kernel.delivery.writeMarkdownCard(a, { source: "不再订阅" });
    await kernel.delivery.writeMarkdownCard(b, { source: "第二次" });
    await vi.waitFor(() => expect(events.at(-1)?.activity?.delivered).toBe(2));
    expect(events.filter((e) => e.roomId === a.roomId).at(-1)?.activity?.delivered).toBe(3);
    expect(await kernel.closeTab(b, "ui")).toBe(true);
    await vi.waitFor(() => expect(events.at(-1)).toEqual({ roomId: b.roomId, activity: null }));
    const denied = new WebSocket(url + server.getBoardToken(a.boardId));
    await new Promise<void>((resolve, reject) => {
      denied.once("error", (e) => (String(e).includes("401") ? resolve() : reject(e)));
      denied.once("open", () => {
        denied.close();
        reject(new Error("内嵌页面不应订阅桌面活动"));
      });
    });
  });

  it("only desktop visits update the local recent list and closed spaces stay out of MCP", async () => {
    const { server, projectsDir, kernel } = await setupEnv();
    const space = await kernel.workspaces.create(path.join(projectsDir, "工业设计"));
    const board = await space.createBoard("材质");
    const visit = async (boardId: string, token: string) => {
      const socket = new WebSocket(
        server.baseUrl.replace("http", "ws") + "/ws?projectId=" + boardId + "&token=" + token
      );
      await new Promise<void>((resolve, reject) => {
        socket.once("error", reject);
        socket.once("open", () => socket.close());
        socket.once("close", () => resolve());
      });
    };
    await visit(board.boardId, server.kernelToken);
    const call = await agentSession(server);
    const other = await call("open_board", { workspaceId: space.id, boardId: space.defaultBoardId });
    await visit(space.defaultBoardId, new URL(other.data.boardUrl).searchParams.get("token")!);
    await call("end_session");
    await kernel.workspaces.close(space.id);
    expect((await call("list_workspaces")).data.workspaces).toEqual([]);
    expect(await kernel.workspaces.desktopList()).toMatchObject([{ id: space.id, recent: true }]);
    expect((await kernel.workspaces.resume(space.id)).boardId).toBe(board.boardId);
  });

  it("isolates the desktop library, per-session viewports, and a closed temporary board", async () => {
    const { server, projectsDir, kernel } = await setupEnv();
    const request = async (body: object, token = server.kernelToken) =>
      fetch(server.baseUrl + "/api/workspaces", {
        method: "POST",
        headers: { Authorization: "Bearer " + token, "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
    const res = await request({ action: "create", path: path.join(projectsDir, "space") });
    expect(res.status).toBe(200);
    const { data: snap } = (await res.json()) as any;
    const args = { workspaceId: snap.meta.workspaceId, boardId: snap.projectId };
    const room = kernel.workspaces.get(args.workspaceId).room(args.boardId)!;
    room.appendElements(
      [
        { ...rect, id: "one" },
        { ...rect, id: "two" },
      ],
      "test"
    );
    const a = await agentSession(server),
      b = await agentSession(server);
    const first = await a("open_board", args);
    const second = await b("open_board", { ...args, continuous: true });
    const connections: WebSocket[] = [];
    for (const [i, session] of [first, second].entries()) {
      const token = new URL(session.data.boardUrl).searchParams.get("token")!;
      expect((await request({ action: "list", ...args }, token)).status).toBe(401);
      const sock = new WebSocket(
        server.baseUrl.replace("http", "ws") + "/ws?projectId=" + args.boardId + "&token=" + token
      );
      connections.push(sock);
      await new Promise<void>((resolve) => sock.once("open", () => resolve()));
      sock.send(
        JSON.stringify({ type: "viewport.update", viewport: { selectedElementIds: [i ? "two" : "one"] } })
      );
    }
    await vi.waitFor(async () => expect((await a("read_workspace")).data.selection.elementIds).toEqual(["one"]));
    expect((await b("read_workspace")).data.selection.elementIds).toEqual(["two"]);
    for (const sock of connections) sock.close();
    await vi.waitFor(async () => expect((await a("read_workspace")).ok).toBe(false));
    expect((await a("write_markdown", { source: "迟到" })).ok).toBe(false);
    expect((await b("write_markdown", { source: "持续授权" })).ok).toBe(true);
    expect((await b("end_session")).ok).toBe(true);
    expect((await b("write_markdown", { source: "撤销" })).ok).toBe(false);
  });

  it("prevents a scoped session reading other boards, reusing stopped grants or falling back on a failed switch", async () => {
    const { server, projectsDir, kernel } = await setupEnv();
    const ws = await kernel.workspaces.create(path.join(projectsDir, "space"));
    const a = await ws.openBoard(ws.defaultBoardId),
      b = await ws.createBoard("保密");
    await kernel.delivery.writeHtmlCard(b, { source: "<b>private</b>" });
    const item = ws.library.list()[0];
    const call = await agentSession(server);
    const target = { workspaceId: ws.id, boardId: a.boardId };
    const { data } = await call("open_board", target);
    const token = new URL(data.boardUrl).searchParams.get("token")!;
    const url = server.baseUrl + "/api/projects/" + a.boardId + "/presentations/" + item.id + "?frame=1";
    const get = (key: string) => fetch(url, { headers: { Authorization: "Bearer " + key } });
    expect((await get(token)).status).toBe(403);
    const restricted = new KernelHttpClient(server.baseUrl, token);
    await expect(restricted.presentationUrl(a.boardId, item.id, "test")).rejects.toThrow("此网页不在当前画布");
    const signed = (await (await get(server.kernelToken)).json()) as any;
    expect(await (await fetch(signed.data.url)).text()).toContain("private");
    await b.setAgentAccess(false);
    expect((await call("open_board", { ...target, boardId: b.boardId })).ok).toBe(false);
    expect((await call("write_markdown", { source: "迟到" })).ok).toBe(false);
    expect((await get(token)).status).toBe(401);
    expect((await call("open_board", target)).ok).toBe(true);
    await a.setAgentAccess(false);
    await a.setAgentAccess(true);
    expect((await call("write_markdown", { source: "旧会话" })).ok).toBe(false);
    expect(a.seq).toBe(0);
  });

  it("drops the previous target when a project switch is rejected or fails", async () => {
    const { projectsDir, kernel, server } = await setupEnv();
    const first = await kernel.rooms.createAndOpen(path.join(projectsDir, "first"));
    const second = await kernel.rooms.createAndOpen(path.join(projectsDir, "second"));
    await second.setAgentAccess(false);
    const call = await agentSession(server);
    for (const project of [second.projectId, "missing"]) {
      expect((await call("bind_project", { project: first.projectId })).ok).toBe(true);
      expect((await call("bind_project", { project })).ok).toBe(false);
      expect((await call("list_projects")).data.boundProjectId).toBeNull();
      expect((await call("write_markdown", { source: "迟到" })).ok).toBe(false);
      expect((await call("write_markdown", { project: first.projectId, source: "迟到" })).ok).toBe(false);
    }
    expect(first.seq).toBe(0);
    expect(second.seq).toBe(0);
    await second.setAgentAccess(true);
    expect((await call("board_claim", { stableBoardId: second.data.meta.stableBoardId })).ok).toBe(true);
    expect((await call("write_markdown", { source: "新目标" })).ok).toBe(true);
    expect(second.seq).toBe(1);
  });

  it("requires a confirmed target for a batch ID and resolves racing retries across connections", async () => {
    const { projectsDir, deliverablesDir, kernel, server } = await setupEnv();
    const room = await kernel.rooms.createAndOpen(path.join(projectsDir, "race"));
    const file = path.join(deliverablesDir, "A.html");
    await fs.writeFile(file, "<h1>First</h1>");
    const a = await agentSession(server);
    const b = await agentSession(server);
    const args = { file, task: "竞态", deliveryId: randomUUID() };
    expect((await a("deliver", args)).error?.code).toBe("CONFLICT");
    await a("read_workspace", {});
    expect((await a("read_workspace", { deliveryId: args.deliveryId })).error?.code).toBe("CONFLICT");
    expect((await a("deliver", args)).error?.code).toBe("CONFLICT");
    expect(room.seq).toBe(0);
    await a("bind_project", { project: room.projectId });
    await b("bind_project", { project: room.projectId });
    const original = kernel.assets.ingestHtmlFromFile.bind(kernel.assets);
    vi.spyOn(kernel.assets, "ingestHtmlFromFile").mockImplementationOnce(async (...input) => {
      const page = await original(...input);
      await b("deliver", args);
      return page;
    });
    expect((await a("deliver", args)).error?.details.code).toBe("DELIVERY_ALREADY_PLACED");
    expect(room.seq).toBe(1);
    expect(await fs.readdir(path.join(room.projectPath, "assets/presentations"))).toHaveLength(1);
    expect((await a("read_workspace", { deliveryId: args.deliveryId })).data.delivery.positions).toHaveLength(1);
  });

  it("rejects an entire prepared batch if receiving was stopped and resumed before commit", async () => {
    const { projectsDir, deliverablesDir, kernel, server } = await setupEnv();
    const room = await kernel.rooms.createAndOpen(path.join(projectsDir, "stop"));
    const file = path.join(deliverablesDir, "A.png");
    await fs.writeFile(file, TINY_PNG);
    const call = await agentSession(server);
    await call("bind_project", { project: room.projectId });
    const original = kernel.assets.prepareImageFromFile.bind(kernel.assets);
    vi.spyOn(kernel.assets, "prepareImageFromFile").mockImplementationOnce(async (...input) => {
      const image = await original(...input);
      await room.setAgentAccess(false);
      await room.setAgentAccess(true);
      return image;
    });
    expect((await call("deliver", { file, task: "停止前发出" })).ok).toBe(false);
    expect(room.seq).toBe(0);
    expect(room.data.imageRecords).toEqual({});
    expect((await fs.readdir(path.join(room.projectPath, "assets"))).filter(f => f.endsWith(".png"))).toEqual([]);
  });

  it("cancels an unfinished HTML import when the agent switches boards", async () => {
    const { projectsDir, kernel, server } = await setupEnv();
    const first = await kernel.rooms.createAndOpen(path.join(projectsDir, "first"));
    const second = await kernel.rooms.createAndOpen(path.join(projectsDir, "second"));
    const call = await agentSession(server);
    await call("bind_project", { project: first.projectId });
    const original = kernel.assets.ingestHtmlFromString.bind(kernel.assets);
    const ingest = vi.spyOn(kernel.assets, "ingestHtmlFromString").mockImplementationOnce(async (...args) => {
      const entry = await original(...args);
      await call("bind_project", { project: second.projectId });
      return entry;
    });
    const result = await call("write_html", { source: "<h1>Late</h1>" });
    expect(ingest).toHaveBeenCalledOnce();
    expect(result.error?.code).toBe("CONFLICT");
    expect(first.seq).toBe(0);
    expect(second.seq).toBe(0);
    expect(await fs.readdir(path.join(first.projectPath, "assets/presentations"))).toEqual([]);
  });

  it("does not publish or retain partial image and HTML imports on a failed batch", async () => {
    const { projectsDir, deliverablesDir, kernel, server } = await setupEnv();
    const room = await kernel.rooms.createAndOpen(path.join(projectsDir, "batch"));
    const call = await agentSession(server);
    await call("bind_project", { project: room.projectId });
    const image = path.join(deliverablesDir, "ref.png");
    const html = path.join(deliverablesDir, "home.html");
    await fs.writeFile(image, TINY_PNG);
    await fs.writeFile(html, "<h1>home</h1>");
    const events: RoomEvent[] = [];
    room.subscribe(event => events.push(event));
    const missing = path.join(deliverablesDir, "missing.md");
    const args = { task: "首页", files: [image, html, missing], deliveryId: "retry-batch" };
    expect((await call("deliver", args)).ok).toBe(false);
    expect((await call("write_image", { files: [image, "missing.png"] })).ok).toBe(false);
    expect(room.data.imageRecords).toEqual({});
    expect(events).toEqual([]);
    const assets = path.join(room.projectPath, "assets");
    expect((await fs.readdir(assets)).filter(f => f.endsWith(".png"))).toEqual([]);
    expect(await fs.readdir(path.join(assets, "presentations"))).toEqual([]);
    await fs.writeFile(missing, "可交付");
    expect((await call("deliver", args)).data.delivered).toBe(3);
    expect(Object.keys(room.data.imageRecords)).toHaveLength(1);
    expect(events.map(e => e.type)).toEqual(["assets.updated", "scene.updated", "delivery.notice"]);
    await kernel.rooms.close(room.projectId);
    const reopened = await kernel.rooms.open(room.projectPath);
    expect(Object.keys(reopened.data.imageRecords)).toHaveLength(1);
    expect(reopened.data.scene.elements).toHaveLength(4);
  });

  it("reports an existing delivery after reconnect and reopen without replaying or reading its source", async () => {
    const { projectsDir, deliverablesDir, kernel, server } = await setupEnv();
    const room = await kernel.rooms.createAndOpen(path.join(projectsDir, "reopen"));
    const file = path.join(deliverablesDir, "independent.html");
    await fs.writeFile(file, "<h1>one</h1>");
    const agent = await agentSession(server);
    await agent("bind_project", { project: room.projectId });
    const args = { file, task: "首页", deliveryId: "retry-" + randomUUID() };
    const first = await agent("deliver", args);
    expect(first.ok).toBe(true);
    await fs.unlink(file);
    await kernel.rooms.close(room.projectId);
    const reopened = await kernel.rooms.open(room.projectPath);
    const next = await agentSession(server);
    await next("bind_project", { project: room.projectId });
    const replay = await next("deliver", args);
    expect(replay.error?.details).toMatchObject({ code: "DELIVERY_ALREADY_PLACED", elementIds: first.data.elementIds });
    expect(reopened.seq).toBe(0);
    const card = reopened.data.scene.elements.find(el => el.id === first.data.elementIds[0])!;
    reopened.appendElements([{ ...card, x: 300, y: 101, version: 2 }], "user");
    const current = await next("read_workspace", { deliveryId: args.deliveryId });
    expect(current.data.delivery.positions).toEqual([{ id: card.id, x: 300, y: 101 }]);
    reopened.appendElements([{ ...card, isDeleted: true }], "user");
    expect((await next("read_workspace", { deliveryId: args.deliveryId })).data.delivery)
      .toMatchObject({ found: true, elementIds: [], positions: [] });
    expect((await next("deliver", args)).error?.details.code).toBe("DELIVERY_ALREADY_PLACED");
    expect(JSON.stringify(reopened.data.scene)).not.toContain(deliverablesDir);
    expect(JSON.stringify(reopened.data.scene)).not.toContain(args.deliveryId);
  });

  it("keeps agent copies independent, resolves a fixed selection and delivers one row below it once", async () => {
    const { projectsDir, deliverablesDir: dir, kernel, server } = await setupEnv();
    const room = await kernel.rooms.createAndOpen(path.join(projectsDir, "review"));
    const call = await agentSession(server);
    const file = path.join(dir, "home.html");
    await fs.writeFile(file, "<button>Original</button>");
    const enroll = vi.spyOn(kernel.linkedDirs, "linkDirectory");
    await call("bind_project", { project: room.projectId });
    const first = await call("deliver", { files: [file, file], task: "首页" });
    expect(first.ok).toBe(true);
    expect(enroll).not.toHaveBeenCalled();
    await fs.writeFile(file, "<button>Changed</button>");
    const [a, b] = first.data.elementIds.map((id: string) => room.data.scene.elements.find(el => el.id === id)!);
    const note = noteCard("保留左侧布局");
    const obstacle = { ...noteCard("不移动"), x: a.x, y: a.y + a.height + 180 };
    room.appendElements([{ ...note, x: b.x, y: b.y }, obstacle], "user");
    const ref = { projectId: room.projectId, items: [b, a, note].map(({ id, version, versionNonce }) => ({ id, version, versionNonce })) };
    const read = await call("read_workspace", { reference: ref });
    expect(read.data.project).not.toHaveProperty("boardUrl");
    expect(read.data.project).not.toHaveProperty("projectPath");
    const items = read.data.selection.items;
    expect(items.map((item: SceneElement) => item.id)).toEqual([a.id, b.id, note.id]);
    expect(items[2].text).toBe("保留左侧布局");
    expect(items[0].path).not.toBe(items[1].path);
    expect(await fs.readFile(items[0].path, "utf8")).toContain("Original");
    expect(JSON.stringify(read)).not.toContain(dir);
    const args = { files: [file, file, file], below: ref, task: "下一轮", deliveryId: "group-1" };
    const place = () => call("deliver", args);
    const [placed, concurrent] = await Promise.all([place(), place()]);
    expect(concurrent.data.elementIds).toEqual(placed.data.elementIds);
    expect(placed.ok).toBe(true);
    const row = room.data.scene.elements.filter(el => placed.data.elementIds.includes(el.id));
    expect(row).toHaveLength(3);
    expect(row[0].y).toBeGreaterThan(obstacle.y + obstacle.height);
    expect(row[2].y).toBe(row[0].y);
    expect(row[2].x).toBeGreaterThan(row[1].x + row[1].width);
    const seq = room.seq;
    expect((await place()).data.elementIds).toEqual(placed.data.elementIds);
    expect(room.seq).toBe(seq);
    expect((await call("deliver", { ...args, below: { ...ref, projectId: "other" } })).ok).toBe(false);
    room.appendElements([{ ...a, version: a.version + 1 }], "user");
    expect((await call("read_workspace", { reference: ref })).ok).toBe(false);
    expect((await call("deliver", { ...args, deliveryId: "group-2" })).ok).toBe(false);
    expect(room.seq).toBe(seq + 1);
    const blocked = await fetch(`${server.baseUrl}/api/projects/${room.projectId}/agent-access`, {
      method: "POST", headers: { Authorization: `Bearer ${server.getBoardToken(room.projectId)}`, "Content-Type": "application/json" },
      body: JSON.stringify({ enabled: false, roomId: room.roomId }),
    });
    expect(blocked.status).toBe(403);
    const pendingAppend = room.agentWriter();
    const stop = await fetch(`${server.baseUrl}/api/projects/${room.projectId}/agent-access`, {
      method: "POST", headers: { Authorization: `Bearer ${server.kernelToken}`, "Content-Type": "application/json" },
      body: JSON.stringify({ enabled: false, roomId: room.roomId }),
    });
    expect(stop.ok).toBe(true);
    expect((await call("deliver", { file, task: "迟到" })).ok).toBe(false);
    expect((await call("bind_project", { project: room.projectId })).ok).toBe(false);
    await room.setAgentAccess(true);
    expect(() => pendingAppend([note], "agent:deliver")).toThrow("停止接收");
    expect((await call("deliver", { file, task: "旧绑定" })).ok).toBe(false);
    expect((await call("bind_project", { project: room.projectId })).ok).toBe(true);
    const other = await kernel.rooms.createAndOpen(path.join(projectsDir, "other"));
    expect((await call("deliver", { ...args, project: other.projectId })).ok).toBe(false);
    expect(other.data.scene.elements).toHaveLength(0);
    expect(room.seq).toBe(seq + 1);
  });

  it("delivers only explicitly listed document dependencies through MCP, with offline copies and safe replacement", async () => {
    const { projectsDir, deliverablesDir: dir, kernel, server } = await setupEnv();
    const room = await kernel.rooms.createAndOpen(path.join(projectsDir, "agent-package"));
    const client = new Client({ name: "studio", version: "2" });
    await client.connect(new StreamableHTTPClientTransport(new URL(server.mcpUrl), {
      requestInit: { headers: { Authorization: `Bearer ${server.kernelToken}` } },
    }));
    cleanups.push(() => client.close());
    const deliver = async (args: Record<string, unknown>) => {
      const res = await client.callTool({ name: "deliver", arguments: { task: "Review", ...args } });
      return JSON.parse((res.content as { text: string }[])[0].text);
    };
    const html = path.join(dir, "page.html"), md = path.join(dir, "notes.md");
    const css = path.join(dir, "styles/main.css"), hero = path.join(dir, "hero.png");
    await fs.mkdir(path.dirname(css));
    await fs.writeFile(html, '<link rel="stylesheet" href="styles/main.css">');
    await fs.writeFile(css, "body{background:url(../hero.png)}");
    await fs.writeFile(hero, TINY_PNG);
    await fs.writeFile(md, "![hero](hero.png)");
    const link = vi.spyOn(kernel.linkedDirs, "linkDirectory");
    const files = [md, html];
    expect((await client.listTools()).tools.find(tool => tool.name === "deliver")?.inputSchema.properties).toHaveProperty("resourceFiles");
    const denied = await deliver({ files, resourceFiles: [hero] });
    expect(denied.ok).toBe(false);
    expect(denied.error.message).toContain("styles/main.css");
    expect((await deliver({ file: html, resourceFiles: [css] })).error.message).toContain("hero.png");
    expect((await deliver({ file: md, resourceFiles: ["hero.png"] })).ok).toBe(false);
    expect(room.data.scene.elements).toHaveLength(0);
    const result = await deliver({ files, resourceFiles: [css, hero, path.join(dir, "unused.png")] });
    expect(result.data).toMatchObject({ delivered: 2, fileIds: [], linkedDirectories: [] });
    const cards = room.data.scene.elements.filter(el => el.frameId === result.data.frameId);
    expect(cards).toHaveLength(2);
    expect(JSON.stringify(cards)).not.toContain(dir);
    const update = () => deliver({ file: md, artifactId: "review", resourceFiles: [hero] });
    const initial = await update();
    const current = () => room.data.scene.elements.find(el => el.id === initial.data.elementIds[0])!;
    expect(cardOf(current())?.documentBundle).toBeTruthy();
    await fs.writeFile(md, "No image now");
    expect((await update()).data.elementIds).toEqual(initial.data.elementIds);
    expect(cardOf(current())?.documentBundle).toBeUndefined();
    const changed = current();
    room.appendElements([{ ...changed, version: (changed.version ?? 1) + 1,
      customData: { ...changed.customData, documentBundle: cardOf(cards[0])?.documentBundle } }], "user");
    expect((await update()).error.details.code).toBe("WRITEBACK_CONFLICT");
    const standalone = await deliver({ files: [hero, md], resourceFiles: [] });
    expect(standalone.data).toMatchObject({ delivered: 2, linkedDirectories: [] });
    expect(standalone.data.fileIds).toHaveLength(1);
    expect(link).not.toHaveBeenCalled();
    await kernel.rooms.close(room.projectId);
    await fs.rm(dir, { recursive: true });
    const reopened = await kernel.rooms.open(room.projectPath);
    const [note, page] = result.data.elementIds.map((id: string) => cardOf(reopened.data.scene.elements.find(el => el.id === id)!));
    const reader = new KernelHttpClient(server.baseUrl, server.getBoardToken(reopened.projectId));
    const image = await reader.fetchDocumentImage(reopened.projectId, note.documentBundle, "hero.png", new AbortController().signal, true);
    expect(image.size).toBe(TINY_PNG.length);
    const preview = await fetch(await reader.presentationUrl(reopened.projectId, page.assetRef));
    const sheet = (await preview.text()).match(/href="([^"]+)"/)?.[1];
    if (!sheet?.startsWith(server.baseUrl + "/")) throw Error("Missing stylesheet");
    expect(await (await fetch(sheet)).text()).toContain("/images/hero.png");
  });

  it("updates the same artifact only in its MCP session and preserves the designer's layout", async () => {
    const { projectsDir, deliverablesDir, kernel, server } = await setupEnv();
    const room = await kernel.rooms.createAndOpen(path.join(projectsDir, "design"));
    const file = path.join(deliverablesDir, "notes.md");
    const connect = async () => {
      const client = new Client({ name: "studio", version: "2" });
      await client.connect(new StreamableHTTPClientTransport(new URL(server.mcpUrl), {
        requestInit: { headers: { Authorization: `Bearer ${server.kernelToken}` } },
      }));
      cleanups.push(() => client.close());
      return async (value: string) => {
        await fs.writeFile(file, value);
        const res = await client.callTool({ name: "deliver", arguments: { file, artifactId: "shared", task: "Design" } });
        return JSON.parse((res.content as { text: string }[])[0].text);
      };
    };
    const a = await connect(), b = await connect();
    const first = (await a("a1")).data;
    const card = () => room.data.scene.elements.find(el => el.id === first.elementIds[0])!;
    const layout = { x: 101, y: 88, width: 200, height: 300, angle: 0.3, groupIds: ["ordered"] };
    room.appendElements([{ ...card(), ...layout, version: 2 }], "user");
    const second = (await b("b1")).data;
    expect(second.elementIds).not.toEqual(first.elementIds);
    expect(card()?.customData?.markdown).toBe("a1");
    expect((await a("a2")).data).toMatchObject({ frameId: first.frameId, elementIds: first.elementIds });
    expect(card()).toMatchObject({ ...layout, version: 3, customData: { markdown: "a2" } });
    expect(room.data.scene.elements.filter(el => el.type === "frame")).toHaveLength(2);
    room.appendElements([{ ...card(), customData: { ...card().customData, markdown: "mine" }, version: 4 }], "user");
    expect((await a("a3")).error?.details?.code).toBe("WRITEBACK_CONFLICT");
    expect(card().customData?.markdown).toBe("mine");
    room.appendElements([{ ...card(), isDeleted: true }], "user");
    expect((await a("a4")).error?.details?.code).toBe("WRITEBACK_CONFLICT");
  });

  it("never substitutes a code card for a diagram, and replaces only an unlocked diagram at its old position", async () => {
    const { settingsDir, projectsDir, kernel } = await setupEnv();
    const headless = await kernel.rooms.createAndOpen(path.join(projectsDir, "offline"));
    await expect(kernel.delivery.writeDiagram(headless, { mermaid: "graph TD; A-->B" }))
      .rejects.toMatchObject({ code: "BAD_REQUEST" });
    expect(headless.data.scene.elements).toHaveLength(0);
    const convertDiagram = vi.fn(async () => [{ ...rect, id: randomUUID() }]);
    const host = new CoreStudioKernel({ settingsDir, convertDiagram });
    cleanups.push(() => host.close("done"));
    const room = await host.rooms.createAndOpen(path.join(projectsDir, "diagrams"));
    const input = { mermaid: "graph TD; A-->B", diagramId: "concept" };
    await host.delivery.writeDiagram(room, input);
    expect(convertDiagram).toHaveBeenCalled();
    const first = room.data.scene.elements[0];
    expect(first.type).toBe("rectangle");
    room.appendElements([{ ...first, x: 70, y: 55, version: 2 }], "user");
    await expect(host.delivery.writeDiagram(room, input)).rejects.toMatchObject({ code: "CONFLICT" });
    await host.delivery.writeDiagram(room, { ...input, replace: true });
    expect(room.data.scene.elements).toHaveLength(1);
    const next = room.data.scene.elements[0];
    expect(next).toMatchObject({ x: 70, y: 55 });
    room.appendElements([{ ...next, locked: true }], "user");
    await expect(host.delivery.writeDiagram(room, { ...input, replace: true })).rejects.toMatchObject({ code: "CONFLICT" });
  });

  it("rejects stale snapshots and ACKs only the durable patch, preserving Agent edits", async () => {
    const { kernel, projectsDir, server } = await setupEnv();
    const room = await kernel.rooms.createAndOpen(path.join(projectsDir, "edits"));
    const save = (body: object) => fetch(`${server.baseUrl}/api/projects/${room.projectId}/scene`, {
      method: "PUT", headers: { Authorization: `Bearer ${server.kernelToken}` },
      body: JSON.stringify({ roomId: room.roomId, ...body }),
    });
    room.appendElements([{ ...rect, id: "agent" }], "agent");
    expect((await save({ elements: [rect] })).status).toBe(400);
    expect((await save({ baseSeq: 0, upsert: [rect], remove: [] })).status).toBe(409);
    expect((await save({ baseSeq: 1, upsert: [rect], remove: [] })).status).toBe(200);
    const disk = await kernel.store.readProject(room.projectPath);
    expect(disk.scene.elements.map(e => e.id)).toEqual(["agent", "box"]);
    expect(disk.meta.layout).toMatchObject({ elements: { box: { x: 7 } } });
    const invalid = await save({ baseSeq: 2, upsert: [{ id: "box" }], remove: [] });
    expect(invalid.status).toBe(400);
    expect(room.seq).toBe(2);
    const events: RoomEvent[] = [];
    const stop = room.subscribe(event => events.push(event));
    const pin = await save({ baseSeq: 2, upsert: [{ ...rect, version: 2, x: 77 }], remove: [] });
    expect(pin.status).toBe(200);
    expect(JSON.stringify(events)).not.toContain('"id":"agent"');
    const ack = await save({ baseSeq: 3, upsert: [], remove: [] });
    expect((await ack.json()).data.seq).toBe(3);
    expect(events).toHaveLength(1);
    stop();
  });

  it("preserves edits made during a save and an Agent insertion across close and reopen", async () => {
    const { kernel, projectsDir, server } = await setupEnv();
    const client = new KernelHttpClient(server.baseUrl, server.kernelToken);
    const snap = await client.createProject(path.join(projectsDir, "save-in-flight"));
    const { projectId, roomId } = snap;
    const room = kernel.rooms.get(projectId)!;
    let release!: () => void;
    const barrier = new Promise<void>(resolve => { release = resolve; });
    let committed!: () => void;
    const firstCommit = new Promise<void>(resolve => { committed = resolve; });
    const sync = new SceneSync(snap, async patch => {
      const ack = await client.updateScene(projectId, { ...patch, roomId, origin: "designer" });
      if (patch.baseSeq === 0) {
        committed();
        await barrier;
      }
      return ack;
    }, () => client.getSnapshot(projectId), vi.fn());
    const box = { ...rect, version: 1 };
    sync.edit([box]);
    const saving = sync.flush();
    try {
      await Promise.race([firstCommit, saving]);
      Object.assign(box, { version: 2, x: 83 });
      sync.edit([box]);
      expect(sync.flush()).toBe(saving);
      room.appendElements([{ ...rect, id: "agent" }], "agent");
    } finally {
      release();
      await saving;
    }
    expect(sync.dirty).toBe(false);
    expect(sync.seq).toBe(3);
    await kernel.rooms.close(projectId);
    const reopened = await kernel.rooms.open(room.projectPath);
    expect(reopened.data.scene.elements).toMatchObject([{ id: "box", x: 83 }, { id: "agent" }]);
    expect(reopened.data.meta.layout).toMatchObject({ elements: { box: { x: 83 } } });
  });

  it("accepts a competing window's element without reverting unrelated layer order", async () => {
    const { kernel, projectsDir, server } = await setupEnv();
    const room = await kernel.rooms.createAndOpen(path.join(projectsDir, "layer-conflict"));
    const box = { ...rect, version: 1 };
    const a = { ...rect, id: "a" }, b = { ...rect, id: "b" };
    room.appendElements([box, a, b], "initial");
    const client = new KernelHttpClient(server.baseUrl, server.kernelToken);
    const open = async (origin: string) => new SceneSync(await client.getSnapshot(room.projectId),
      patch => client.updateScene(room.projectId, { ...patch, roomId: room.roomId, origin }),
      () => client.getSnapshot(room.projectId), vi.fn());
    const first = await open("first"), second = await open("second");
    first.edit([{ ...box, version: 2, x: 10 }, b, a]);
    second.edit([{ ...box, version: 3, x: 20 }, a, b]);
    await second.flush();
    await expect(first.flush()).rejects.toThrow();
    expect(first.conflicted).toBe(true);
    first.resolve(false);
    await first.flush();
    await kernel.rooms.close(room.projectId);
    const disk = await kernel.store.readProject(room.projectPath);
    expect(disk.scene.elements).toMatchObject([{ id: "box", x: 20 }, { id: "b" }, { id: "a" }]);
  });

  it("expires scene saves, board URLs and closes from a previous opening, even at the same sequence", async () => {
    const { kernel, projectsDir, server } = await setupEnv();
    const room = await kernel.rooms.createAndOpen(path.join(projectsDir, "old"));
    const oldToken = server.getBoardToken(room.projectId);
    const url = server.baseUrl + "/api/projects/" + room.projectId;
    const headers = { Authorization: "Bearer " + server.kernelToken };
    const { data } = await (await fetch(url + "/snapshot", { headers })).json();
    await kernel.rooms.close(room.projectId);
    const next = await kernel.rooms.open(room.projectPath);
    const res = await fetch(url + "/scene", {
      method: "PUT", headers,
      body: JSON.stringify({ roomId: data.roomId, baseSeq: data.seq, upsert: [rect], remove: [] }),
    });
    expect(res.status).toBe(409);
    expect(next.data.scene.elements).toHaveLength(0);
    expect(server.getBoardToken(next.projectId)).not.toBe(oldToken);
    await fetch(url + "/close?clientId=old&roomId=" + data.roomId, { method: "POST", headers });
    expect(kernel.rooms.get(next.projectId)).toBe(next);
  });

  it("keeps a dirty room available after a failed close and refuses competing writers", async () => {
    const { kernel, projectsDir, settingsDir } = await setupEnv();
    const room = await kernel.rooms.createAndOpen(path.join(projectsDir, "one"));
    const other = new CoreStudioKernel({ settingsDir });
    cleanups.push(() => other.close());
    await expect(other.rooms.open(room.projectPath)).rejects.toMatchObject({ code: "CONFLICT" });
    const copy = path.join(projectsDir, "copy");
    await fs.cp(room.projectPath, copy, { recursive: true });
    await expect(kernel.rooms.open(copy)).rejects.toMatchObject({ code: "CONFLICT" });
    room.appendElements([rect], "ui");
    vi.spyOn(kernel.store, "saveScene").mockRejectedValueOnce(new Error("disk full"));
    await expect(kernel.rooms.close(room.projectId)).rejects.toThrow("disk full");
    expect(kernel.rooms.get(room.projectId)).toBe(room);
    expect(room.closed).toBe(false);
    await kernel.rooms.close(room.projectId);
    expect((await other.rooms.open(room.projectPath)).data.scene.elements).toEqual([rect]);
  });

  it("never initializes or writes over missing, malformed or externally replaced project data", async () => {
    const { kernel, projectsDir } = await setupEnv();
    const dir = path.join(projectsDir, "data");
    const project = await kernel.store.createProject(dir);
    const scene = path.join(dir, project.meta.sceneFile);
    const meta = path.join(dir, "project.json");
    const valid = await fs.readFile(scene);
    await fs.writeFile(scene, '{"elements":{}}');
    await expect(kernel.rooms.open(dir)).rejects.toMatchObject({ code: "BAD_REQUEST" });
    await fs.writeFile(scene, valid);
    const room = await kernel.rooms.open(dir);
    await fs.writeFile(scene, '{"elements":[],"edits":"external"}');
    await expect(room.assertWritable()).rejects.toMatchObject({ code: "CONFLICT" });
    await expect(kernel.delivery.writeMarkdownCard(room, { source: "stale" })).rejects.toMatchObject({ code: "CONFLICT" });
    expect(room.data.scene.elements).toHaveLength(0);
    room.appendElements([rect], "ui");
    await expect(room.flush()).rejects.toMatchObject({ code: "CONFLICT" });
    expect(await fs.readFile(scene, "utf8")).toContain("external");
    await fs.writeFile(scene, valid);
    await fs.writeFile(meta, JSON.stringify({ ...project.meta, intake: { future: 1 } }));
    await kernel.rooms.close(room.projectId);
    expect(JSON.parse(await fs.readFile(meta, "utf8")).intake).toEqual({ future: 1 });
    await fs.unlink(meta);
    await expect(kernel.store.createProject(dir)).rejects.toMatchObject({ code: "CONFLICT" });
    expect(JSON.parse(await fs.readFile(scene, "utf8")).elements).toEqual([rect]);
  });

  it("never substitutes an unrelated scene for the file declared by a project", async () => {
    const { kernel, projectsDir } = await setupEnv();
    const project = await kernel.store.createProject(path.join(projectsDir, "declared"));
    const file = path.join(project.projectPath, "project.json");
    const meta = JSON.parse(await fs.readFile(file, "utf8"));
    await fs.writeFile(file, JSON.stringify({ ...meta, sceneFile: "missing.json" }));
    await expect(kernel.rooms.open(project.projectPath)).rejects.toMatchObject({ code: "NOT_FOUND" });
    await fs.writeFile(file, JSON.stringify({ ...meta, imageRecords: { broken: null } }));
    await expect(kernel.rooms.open(project.projectPath)).rejects.toMatchObject({ code: "BAD_REQUEST" });
    await fs.writeFile(file, JSON.stringify({ ...meta, layout: { order: [null] } }));
    expect((await kernel.rooms.open(project.projectPath)).data.readOnlyReason).toBeTruthy();
  });

  it("resumes an interrupted scene + layout save only if both files still match the commit", async () => {
    const { kernel, projectsDir } = await setupEnv();
    const room = await kernel.rooms.createAndOpen(path.join(projectsDir, "commit"));
    const project = path.join(room.projectPath, "project.json");
    const marker = path.join(room.projectPath, "cache", "scene-commit.json");
    room.appendElements([rect], "ui");
    const rename = fs.rename;
    const interrupt = vi.spyOn(fs, "rename").mockImplementation(async (from, to) => {
      if (to === project) throw new Error("interrupted");
      await rename(from, to);
    });
    try {
      await expect(room.flush()).rejects.toThrow("interrupted");
    } finally {
      interrupt.mockRestore();
    }

    const copy = path.join(projectsDir, "interrupted");
    await fs.cp(room.projectPath, copy, { recursive: true });
    const pending = JSON.parse(await fs.readFile(marker, "utf8"));
    expect(pending.schemaVersion).toBe(1);
    await kernel.rooms.close(room.projectId);
    await expect(fs.stat(marker)).rejects.toMatchObject({ code: "ENOENT" });

    const file = path.join(copy, "project.json");
    const external = JSON.stringify({ ...JSON.parse(pending.projectBefore), name: "external" });
    await fs.writeFile(file, external);
    await expect(kernel.rooms.open(copy)).rejects.toMatchObject({ code: "CONFLICT" });
    expect(await fs.readFile(file, "utf8")).toBe(external);
    await fs.writeFile(file, pending.projectBefore);
    const reopened = await kernel.rooms.open(copy);
    expect(reopened.data.readOnlyReason).toBeUndefined();
    expect(reopened.data.scene.elements).toEqual([rect]);
    expect(await fs.readFile(file, "utf8")).toBe(pending.projectAfter);
    await expect(fs.stat(path.join(copy, "cache", "scene-commit.json"))).rejects.toMatchObject({ code: "ENOENT" });
  });

  it("accepts explicit layout edits on a matching scene and preserves divergent files read-only", async () => {
    const { projectsDir, kernel } = await setupEnv();
    const project = path.join(projectsDir, "placements");
    const file = path.join(project, "project.json");
    const scene = path.join(project, "scene.excalidraw.json");
    const room = await kernel.rooms.createAndOpen(project);
    room.appendElements([rect], "user");
    await kernel.rooms.close(room.projectId);
    const meta = JSON.parse(await fs.readFile(file, "utf8"));
    const original = await fs.readFile(scene, "utf8");
    meta.layout.elements.box.x = 101;
    await fs.writeFile(file, JSON.stringify(meta));
    const next = await kernel.rooms.open(project);
    expect(next.data.scene.elements[0]).toMatchObject({ x: 101, y: 4, version: 2 });
    expect(await fs.readFile(scene, "utf8")).toBe(original);
    next.appendElements([{ ...rect, id: "another" }], "ui");
    await kernel.rooms.close(room.projectId);
    const after = JSON.parse(await fs.readFile(scene, "utf8"));
    expect(after.elements[0].x).toBe(101);
    after.elements[0].x = 404;
    await fs.writeFile(scene, JSON.stringify(after));
    const stale = await kernel.rooms.open(project);
    expect(stale.data.readOnlyReason).toBeTruthy();
    expect(stale.data.scene.elements[0].x).toBe(404);
    expect(() => stale.appendElements([rect], "ui")).toThrow();
    await expect(stale.assertWritable()).rejects.toMatchObject({ code: "CONFLICT" });
    await kernel.rooms.close(room.projectId);
    expect(JSON.parse(await fs.readFile(file, "utf8")).layout.elements.box.x).toBe(101);
  });

  it("lists closed projects without opening their scenes and skips a different project at the same path", async () => {
    const { projectsDir, kernel } = await setupEnv();
    const project = path.join(projectsDir, "recent");
    const loaded = await kernel.store.createProject(project);
    const read = vi.spyOn(kernel.store, "readProject");
    expect(await kernel.rooms.listAvailableProjects()).toHaveLength(1);
    expect(read).not.toHaveBeenCalled();
    await fs.writeFile(path.join(project, "project.json"), JSON.stringify({ ...loaded.meta, projectId: randomUUID() }));
    expect(await kernel.rooms.listAvailableProjects()).toHaveLength(0);
  });

  it("does not recreate a renamed project or silently save to a replacement directory", async () => {
    const { kernel, projectsDir } = await setupEnv();
    const dir = path.join(projectsDir, "moved");
    const room = await kernel.rooms.createAndOpen(dir);
    await fs.rename(dir, dir + "-new");
    try {
      await expect(kernel.assets.ingestImageFromBuffer(room, {
        buffer: TINY_PNG, mimeType: "image/png",
      })).rejects.toMatchObject({ code: "CONFLICT" });
      await expect(fs.stat(dir)).rejects.toMatchObject({ code: "ENOENT" });
      room.appendElements([rect], "ui");
      await expect(room.flush()).rejects.toMatchObject({ code: "CONFLICT" });
      await expect(fs.stat(dir)).rejects.toMatchObject({ code: "ENOENT" });
    } finally {
      await fs.rename(dir + "-new", dir).catch(() => {});
    }
  });

  it("round-trips v1 grants, filters, and pinned references without rescanning on each request", async () => {
    const { kernel, settingsDir, projectsDir, deliverablesDir } = await setupEnv();
    const { projectPath } = await kernel.rooms.createAndOpen(path.join(projectsDir, "old"));
    const id = randomUUID(), fileId = randomUUID();
    const original = { id, linked: true, paused: false, name: "docs", rules: { includeTypes: "md" },
      references: [{ id: fileId, relative: "one.md" }] };
    const manifest = path.join(projectPath, "linked-directories.json");
    const hash = createHash("sha256").update(projectPath).digest("hex");
    const grants = path.join(settingsDir, "linked-directories", hash + ".json");
    await fs.writeFile(manifest, JSON.stringify({ version: 1, roots: [original] }));
    await fs.mkdir(path.dirname(grants), { recursive: true });
    await fs.writeFile(grants, JSON.stringify([{ ...original, path: deliverablesDir,
      files: [{ ...original.references[0], pinned: true }], folders: [] }]));
    await fs.writeFile(path.join(deliverablesDir, "one.md"), "one");
    await fs.writeFile(path.join(deliverablesDir, "excluded.txt"), "hidden");
    const dirs = kernel.linkedDirs;
    const snap = await dirs.getSnapshot(projectPath, { includeHostPaths: false });
    expect(snap.files.map(file => file.id)).toEqual([fileId]);
    const scan = vi.spyOn(dirs, "getSnapshot");
    for (let i = 0; i < 3; i++) expect((await dirs.readLinkedText(projectPath, fileId)).text).toBe("one");
    expect(scan).not.toHaveBeenCalled();
    await dirs.linkDirectory(projectPath, projectsDir);
    const stored = JSON.parse(await fs.readFile(manifest, "utf8"));
    expect(stored.roots[0]).toEqual(original);
    expect(stored.roots[1].references).toEqual([]);
    expect(JSON.stringify(stored)).not.toContain(deliverablesDir);
    await fs.writeFile(grants, "[]");
    await expect(dirs.resolveLinkedFile(projectPath, fileId)).rejects.toThrow();
    await fs.writeFile(manifest, "{broken");
    await expect(dirs.linkDirectory(projectPath, projectsDir)).rejects.toThrow();
    expect(await fs.readFile(manifest, "utf8")).toBe("{broken");
  });

  it("streams binary image assets with ETag/304, 3-tier cache, and strict Desktop vs Embedded Board token isolation", async () => {
    const { projectsDir, deliverablesDir, server, thumbGen } = await setupEnv({
      withThumbGen: true,
    });
    const projectPath = path.join(projectsDir, "alpha");
    const headers = {
      Authorization: `Bearer ${server.kernelToken}`,
      "Content-Type": "application/json",
    };

    // Create project via unified REST API
    const createRes = await fetch(`${server.baseUrl}/api/projects/create`, {
      method: "POST",
      headers,
      body: JSON.stringify({ projectPath, name: "Alpha Board" }),
    });
    expect(createRes.status).toBe(200);
    const created = (await createRes.json()) as {
      ok: boolean;
      data: { projectId: string; boardUrl: string };
    };
    const projectId = created.data.projectId;
    const boardToken = server.getBoardToken(projectId);
    const board = await fetch(server.getBoardUrl(projectId));
    expect(await board.text()).toContain('<base href="/">');
    expect((await fetch(`${server.baseUrl}/board/assets/missing.js`)).status).toBe(404);
    const unauthorizedJob = await fetch(`${server.baseUrl}/api/projects/${projectId}/generation/jobs`, {
      method: "POST", headers: { Authorization: `Bearer ${boardToken}` }, body: "{}",
    });
    expect(unauthorizedJob.status).toBe(403);

    // Upload raw binary image (no Base64 JSON)
    const uploadRes = await fetch(
      `${server.baseUrl}/api/projects/${projectId}/assets/upload`,
      {
        method: "POST",
        headers: {
          Authorization: `Bearer ${server.kernelToken}`,
          "Content-Type": "image/png",
          "X-File-Name": encodeURIComponent("render.png"),
        },
        body: TINY_PNG,
      },
    );
    expect(uploadRes.status).toBe(200);
    const uploaded = (await uploadRes.json()) as {
      data: { record: { fileId: string; width: number; height: number } };
    };
    const fileId = uploaded.data.record.fileId;
    expect(uploaded.data.record.width).toBe(1);
    expect(uploaded.data.record.height).toBe(1);

    const assetUrl = `${server.baseUrl}/api/projects/${projectId}/assets/${fileId}?r=original`;
    const preflight = (origin: string, method = "GET", url = assetUrl) => fetch(url, {
      method: "OPTIONS",
      headers: { Origin: origin, "Access-Control-Request-Method": method,
        "Access-Control-Request-Headers": "authorization" },
    });
    for (const origin of ["http://127.0.0.1:5174", "null"]) {
      const allowed = await preflight(origin);
      expect(allowed.status).toBe(204);
      expect(allowed.headers.get("Access-Control-Allow-Origin")).toBe(origin);
      expect(allowed.headers.get("Access-Control-Max-Age")).toBe("600");
      expect(allowed.headers.get("Access-Control-Allow-Methods")).toBe("GET");
    }
    const denied = await preflight("https://example.invalid");
    expect(denied.headers.has("Access-Control-Allow-Origin")).toBe(false);
    expect(denied.headers.has("Access-Control-Max-Age")).toBe(false);
    expect((await preflight("null", "POST")).headers.has("Access-Control-Max-Age")).toBe(false);
    expect((await preflight("null", "GET", `${server.baseUrl}/api/projects`)).headers.has("Access-Control-Max-Age")).toBe(false);
    expect((await fetch(assetUrl, { headers: { Origin: "null" } })).ok).toBe(false);

    // Fetch raw binary asset with scoped board token + verify ETag -> 304
    const imgRes = await fetch(
      `${server.baseUrl}/api/projects/${projectId}/assets/${fileId}?r=original`,
      { headers: { Authorization: `Bearer ${boardToken}` } },
    );
    expect(imgRes.status).toBe(200);
    expect(imgRes.headers.get("content-type")).toBe("image/png");
    const etag = imgRes.headers.get("etag")!;
    expect(etag).toBeTruthy();
    expect(Buffer.from(await imgRes.arrayBuffer())).toEqual(TINY_PNG);

    const notModified = await fetch(
      `${server.baseUrl}/api/projects/${projectId}/assets/${fileId}?r=original`,
      {
        headers: {
          Authorization: `Bearer ${boardToken}`,
          "If-None-Match": etag,
        },
      },
    );
    expect(notModified.status).toBe(304);

    // Link a local folder using Desktop token, then verify Embedded Board sees files WITHOUT host path
    await fs.writeFile(path.join(deliverablesDir, "note.md"), "# Design Review\nLooks sharp!");
    const linkRes = await fetch(`${server.baseUrl}/api/projects/${projectId}/linked`, {
      method: "POST",
      headers,
      body: JSON.stringify({ dirPath: deliverablesDir }),
    });
    expect(linkRes.status).toBe(200);

    const desktopLinked = (await (
      await fetch(`${server.baseUrl}/api/projects/${projectId}/linked`, {
        headers: { Authorization: `Bearer ${server.kernelToken}` },
      })
    ).json()) as { data: { roots: Array<{ path?: string }>; files: Array<{ id: string }> } };
    expect(desktopLinked.data.roots[0].path).toBe(deliverablesDir);
    expect(desktopLinked.data.files).toHaveLength(1);

    const boardLinked = (await (
      await fetch(`${server.baseUrl}/api/projects/${projectId}/linked`, {
        headers: { Authorization: `Bearer ${boardToken}` },
      })
    ).json()) as { data: { roots: Array<{ path?: string }>; files: Array<{ id: string }> } };
    expect(boardLinked.data.roots[0].path).toBeUndefined();
    expect(boardLinked.data.files).toHaveLength(1);

    // Embedded Board CAN place a linked file onto canvas (independent copy)
    const placeRes = await fetch(
      `${server.baseUrl}/api/projects/${projectId}/linked/${boardLinked.data.files[0].id}/place`,
      { method: "POST", headers: { Authorization: `Bearer ${boardToken}` } },
    );
    expect(placeRes.status).toBe(200);

    // Embedded Board CANNOT close room or link arbitrary host folders
    const forbiddenClose = await fetch(
      `${server.baseUrl}/api/projects/${projectId}/close`,
      { method: "POST", headers: { Authorization: `Bearer ${boardToken}` } },
    );
    expect(forbiddenClose.status).toBe(403);
    expect(thumbGen).not.toHaveBeenCalled(); // 1x1 image served directly as original
  });

  it("serves all 16 MCP tools, 2 Resources, sandboxed HTML streaming, WebSocket broadcasts, and security guards", async () => {
    const { root, projectsDir, kernel, server } = await setupEnv({ withPreview: true });
    const projectPath = path.join(projectsDir, "coffee-maker");
    const created = await kernel.store.createProject(projectPath, "咖啡机概念设计");

    // Reject browser Origin on /mcp
    const originBlocked = await fetch(server.mcpUrl, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${server.kernelToken}`,
        Origin: "https://evil.example",
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "initialize", params: {} }),
    });
    expect(originBlocked.status).toBe(403);

    // Reject unauthenticated /mcp
    const unauth = await fetch(server.mcpUrl, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "initialize", params: {} }),
    });
    expect(unauth.status).toBe(401);

    // Connect real MCP SDK client via Streamable HTTP
    const transport = new StreamableHTTPClientTransport(new URL(server.mcpUrl), {
      requestInit: {
        headers: { Authorization: `Bearer ${server.kernelToken}` },
      },
    });
    const client = new Client({ name: "v2-test-agent", version: "1.0.0" });
    await client.connect(transport);
    cleanups.push(() => client.close());

    // 1) Verify project and workspace tools and annotations
    const tools = await client.listTools();
    expect(tools.tools.map((t) => t.name).sort()).toEqual([
      "bind_project",
      "board_claim",
      "create_board",
      "deliver",
      "end_session",
      "list_boards",
      "list_projects",
      "list_workspaces",
      "locate_canvas",
      "open_board",
      "read_preview",
      "read_workspace",
      "write_diagram",
      "write_html",
      "write_image",
      "write_markdown",
    ]);
    for (const name of ["list_projects", "list_workspaces", "list_boards"]) {
      expect(tools.tools.find(t => t.name === name)?.annotations?.readOnlyHint).toBe(true);
    }

    const callJson = async (name: string, args: Record<string, unknown> = {}) => {
      const res = await client.callTool({ name, arguments: args });
      return {
        raw: res,
        body: JSON.parse((res.content as Array<{ text: string }>)[0].text),
      };
    };

    // 2) list_projects discovers closed recent project
    const listed = await callJson("list_projects");
    expect(listed.body.ok).toBe(true);
    expect(listed.body.data.projects).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ name: "咖啡机概念设计", isOpen: false }),
      ]),
    );

    // 3) bind_project opens closed project directly by name
    const bound = await callJson("bind_project", { project: "咖啡机概念设计" });
    expect(bound.body.ok).toBe(true);
    expect(bound.body.data.project.projectId).toBe(created.meta.projectId);

    // Connect live WebSocket consumer (same path used by Desktop & Embedded Board)
    const wsEvents: RoomEvent[] = [];
    const ws = new WebSocket(
      `ws://127.0.0.1:${server.port}/ws?projectId=${encodeURIComponent(
        created.meta.projectId,
      )}&token=${server.kernelToken}`,
    );
    await new Promise<void>((resolve, reject) => {
      ws.once("open", () => resolve());
      ws.once("error", reject);
    });
    ws.on("message", (raw: unknown) => {
      wsEvents.push(JSON.parse(String(raw)) as RoomEvent);
    });
    cleanups.push(async () => {
      ws.close();
    });

    // 4) Deliver batch (PNG + HTML + Markdown)
    const imgFile = path.join(root, "hero.png");
    const htmlFile = path.join(root, "showcase.html");
    const mdFile = path.join(root, "spec.md");
    await fs.writeFile(imgFile, TINY_PNG);
    const prologue = '<!doctype html><!-- 示例 --><html lang="zh"><head>';
    const page = '<script>localStorage.getItem("theme")</script></head><body>' +
      "咖啡".repeat(5000) + "<h1>Coffee Showcase</h1></body></html>";
    const original = prologue + page;
    await fs.writeFile(htmlFile, original);
    await fs.writeFile(mdFile, "# Spec\n- Dual boiler");

    const delivered = await callJson("deliver", {
      files: [imgFile, htmlFile, mdFile],
      task: "方案汇总",
    });
    expect(delivered.body.ok).toBe(true);
    expect(delivered.body.data.delivered).toBe(3);
    expect(delivered.body.data.elementIds).toHaveLength(3);
    expect(delivered.body.data.fileIds).toHaveLength(1);

    // Verify sandboxed HTML streaming CSP (NO allow-same-origin!)
    const room = kernel.rooms.get(created.meta.projectId)!;
    const htmlEl = room.data.scene.elements.find((e) =>
      String(e.link ?? "").startsWith("corestudio-presentation://"),
    );
    expect(htmlEl).toBeTruthy();
    const assetRef = decodeURIComponent(
      String(htmlEl!.link).slice("corestudio-presentation://".length),
    );
    const htmlResp = await fetch(
      `${server.baseUrl}/api/projects/${created.meta.projectId}/presentations/${encodeURIComponent(
        assetRef,
      )}`,
      { headers: { Authorization: `Bearer ${server.getBoardToken(created.meta.projectId)}` } },
    );
    expect(htmlResp.status).toBe(200);
    const csp = htmlResp.headers.get("content-security-policy") ?? "";
    expect(csp).toContain("sandbox allow-scripts");
    expect(csp).not.toContain("allow-same-origin");
    expect(await htmlResp.text()).toBe(original);
    const ticket = await fetch(htmlResp.url + "?frame=1", {
      headers: { Authorization: `Bearer ${server.kernelToken}` },
    });
    const frame = (await ticket.json()).data.url;
    expect(frame).not.toContain(server.kernelToken);
    const served = await (await fetch(frame)).text();
    expect(served).toContain("Coffee Showcase");
    expect(served).toContain("corestudio:exit-presentation-fullscreen");
    for (const html of [served, await (await fetch(frame + "&canvas=1")).text()]) {
      expect(html.startsWith(prologue)).toBe(true);
      expect(html).toContain(page);
      const bootstrap = html.slice(prologue.length, html.indexOf(page));
      expect(bootstrap).toMatch(/^<script>[\s\S]+<\/script>$/);
      // Only evaluate the injected bootstrap from this test fixture.
      const run = () => {
        const denied = () => { throw Object.assign(new Error(), { name: "SecurityError" }); };
        const window = Object.defineProperties({}, {
          localStorage: { configurable: true, get: denied },
          sessionStorage: { configurable: true, get: denied },
        });
        process.getBuiltinModule("node:vm").runInNewContext(
          bootstrap.slice("<script>".length, -"</script>".length), { window },
        );
        return window as Pick<Window, "localStorage" | "sessionStorage">;
      };
      const first = run();
      first.localStorage.setItem("theme", "dark");
      expect(first.localStorage.getItem("theme")).toBe("dark");
      expect(first.sessionStorage.getItem("theme")).toBeNull();
      expect(run().localStorage.getItem("theme")).toBeNull();
      first.localStorage.removeItem("theme");
      expect(first.localStorage.length).toBe(0);
    }
    const denied = await fetch(frame.replace(/\/presentations\/[^?]+/, "/snapshot"));
    expect(denied.status).toBe(401);

    // 5) Security: reject parent-directory symlink to /etc and disallowed extension
    const etcLink = path.join(root, "etc-link");
    await fs.symlink("/etc", etcLink);
    const blockedSymlink = await callJson("write_markdown", {
      file: path.join(etcLink, "hosts.txt"),
    });
    expect(blockedSymlink.body.ok).toBe(false);
    expect(blockedSymlink.body.error.code).toBe("FORBIDDEN");

    const keyFile = path.join(root, "private.key");
    await fs.writeFile(keyFile, "SECRET");
    const blockedExt = await callJson("write_markdown", { file: keyFile });
    expect(blockedExt.body.ok).toBe(false);
    expect(blockedExt.body.error.code).toBe("BAD_REQUEST");

    // 6) write_html create + versioned update + conflict rejection
    const htmlCard = await callJson("write_html", {
      source: "<!doctype html><p>v1</p>",
      name: "demo.html",
    });
    expect(htmlCard.body.ok).toBe(true);
    const { elementId, version } = htmlCard.body.data;
    const htmlUpdated = await callJson("write_html", {
      source: "<!doctype html><p>v2</p>",
      elementId,
      expectedVersion: version,
    });
    expect(htmlUpdated.body.ok).toBe(true);
    const htmlConflict = await callJson("write_html", {
      source: "<!doctype html><p>v3</p>",
      elementId,
      expectedVersion: version, // stale!
    });
    expect(htmlConflict.body.ok).toBe(false);
    expect(htmlConflict.body.error.code).toBe("CONFLICT");

    // 7) read_preview returns native MCP ImageContent inline
    room.setClientViewport("view", {
      selectedElementIds: delivered.body.data.elementIds, scrollX: 0, scrollY: 0, zoom: 1, width: 800, height: 600,
    });
    const preview = await callJson("read_preview", { maxDimension: 1024 });
    expect(preview.body.ok).toBe(true);
    const imageBlock = (
      preview.raw.content as Array<{ type: string; mimeType?: string; data?: string }>
    ).find((c) => c.type === "image");
    expect(imageBlock?.mimeType).toBe("image/png");
    expect(imageBlock?.data).toBe(TINY_PNG.toString("base64"));

    // 8) locate_canvas broadcasts over WebSocket
    const located = await callJson("locate_canvas", { elementId });
    expect(located.body.ok).toBe(true);
    await new Promise((r) => setTimeout(r, 40));
    expect(wsEvents.some((e) => e.type === "delivery.notice")).toBe(true);
    expect(
      wsEvents.some((e) => e.type === "viewport.locate" && e.elementId === elementId),
    ).toBe(true);

    // 9) MCP Resources (`corestudio://projects`, `corestudio://workspace`)
    const resProjects = await client.readResource({ uri: "corestudio://projects" });
    const firstProj = resProjects.contents[0];
    expect("text" in firstProj ? firstProj.text : "").toContain("咖啡机概念设计");
    const resWorkspace = await client.readResource({ uri: "corestudio://workspace" });
    const firstWs = resWorkspace.contents[0];
    expect("text" in firstWs ? firstWs.text : "").toContain("咖啡机概念设计");

    // Closing A must never redirect a bound session's writes to the remaining project B.
    const socketClosed = vi.fn();
    ws.once("close", socketClosed);
    await kernel.rooms.close(room.projectId);
    await vi.waitFor(() => expect(socketClosed).toHaveBeenCalledWith(1000, expect.anything()));
    expect(wsEvents.some(e => e.type === "room.closed")).toBe(true);
    const reopened = await kernel.rooms.open(room.projectPath);
    expect(reopened.roomId).not.toBe(room.roomId);
    expect((await callJson("read_workspace")).body.error?.code).toBe("CONFLICT");
    await kernel.rooms.close(reopened.projectId);
    const other = await kernel.rooms.createAndOpen(path.join(projectsDir, "other"));
    const stale = await callJson("write_markdown", { source: "for A" });
    expect(stale.body.error?.code).toBe("CONFLICT");
    expect(other.data.scene.elements).toEqual([]);
  });
});
