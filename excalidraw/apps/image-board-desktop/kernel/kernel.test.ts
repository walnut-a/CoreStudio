import { createHash, randomUUID } from "node:crypto";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import { afterEach, describe, expect, it, vi } from "vitest";
import { WebSocket } from "ws";
import { KernelHttpClient } from "../src/client/kernelClient";
import { SceneSync } from "../src/client/sceneSync";
import { runIntegrationSetup } from "./mcp/setupAgent";
import { CoreStudioKernel } from "./kernel";
import { cardOf } from "./cards";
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
    // Streaming adds an Escape bridge; it must not be persisted in the project file.
    const preview = await response.text();
    expect(preview.startsWith(html)).toBe(true);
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

  it("serves all 11 MCP tools, 2 Resources, sandboxed HTML streaming, WebSocket broadcasts, and security guards", async () => {
    const { root, projectsDir, kernel, server } = await setupEnv({ withPreview: true });
    // Put deliverables OUTSIDE os.tmpdir()? Wait: in tests temp root is inside os.tmpdir(),
    // so auto-link skips temp dirs — create a non-temp check separately and verify delivery + WS here.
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

    // 1) Verify exact 11 orthogonal tools & annotations
    const tools = await client.listTools();
    expect(tools.tools.map((t) => t.name).sort()).toEqual([
      "bind_project",
      "board_claim",
      "deliver",
      "list_projects",
      "locate_canvas",
      "read_preview",
      "read_workspace",
      "write_diagram",
      "write_html",
      "write_image",
      "write_markdown",
    ]);
    const listTool = tools.tools.find((t) => t.name === "list_projects");
    expect(listTool?.annotations?.readOnlyHint).toBe(true);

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
    await fs.writeFile(htmlFile, "<!doctype html><h1>Coffee Showcase</h1>");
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
    expect(await htmlResp.text()).toContain("Coffee Showcase");
    const ticket = await fetch(htmlResp.url + "?frame=1", {
      headers: { Authorization: `Bearer ${server.kernelToken}` },
    });
    const frame = (await ticket.json()).data.url;
    expect(frame).not.toContain(server.kernelToken);
    const served = await (await fetch(frame)).text();
    expect(served).toContain("Coffee Showcase");
    expect(served).toContain("corestudio:exit-presentation-fullscreen");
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
