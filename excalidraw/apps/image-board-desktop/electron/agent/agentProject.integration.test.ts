import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { createAgentMcpServer } from "./mcpServer";
import { normalizeAgentAccessSettings } from "./agentAccessStore";
import { createReadAgentProjectCommand } from "./readAgentProjectCommand";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { randomUUID } from "node:crypto";
import { afterEach, describe, expect, it } from "vitest";
import {
  readProjectAssetPayloads,
  createProjectStructure,
  ensureProjectStableBoardId,
  readProjectManifestSnapshot,
  readProjectBundle,
  persistImageAssets,
  writeProjectScene,
} from "../projectFs";
import { createProjectRoomService } from "../room/projectRoomService";
import { getProjectImageRecordBoardRepairFileIds } from "../../src/shared/projectRecordIntegrity";
import { createStableBoardSessionClaimStore } from "../room/stableBoardSessionClaimStore";
import { executeProjectRoomAgentWriterCommand } from "../room/projectRoomAgentWriter";
import { createAgentProjectLifecycle } from "./agentProjectLifecycle";
import { createLocalAgentSessionStore } from "./localAgentSessionStore";
import { createLocalBridgeServer } from "./localBridgeServer";
import { createPrepareAgentWriterCommand } from "./prepareAgentWriterCommand";
import { createTaskGrantStore } from "./taskGrants";
import { runCli } from "./cliRuntime";

// Integration fixtures are created by the real project service. No user project
// or Electron renderer is used; HTTP, CLI parsing and all write stages are real.
const cleanup: Array<() => Promise<void>> = [];
afterEach(async () => {
  for (const close of cleanup.splice(0).reverse()) await close();
});

const harness = async () => {
  const root = await fs.mkdtemp(
    path.join(os.tmpdir(), "corestudio-project-lifecycle-"),
  );
  cleanup.push(() => fs.rm(root, { recursive: true, force: true }));
  const projects = await Promise.all(
    ["甲", "乙"].map(async (name) => {
      const { projectPath } = await createProjectStructure(root, name);
      const { project, stableBoardId } = await ensureProjectStableBoardId(
        projectPath,
      );
      return {
        ...project,
        projectId: project.projectId!,
        projectPath,
        stableBoardId,
      };
    }),
  );
  let failStorage = false;
  let beforePrepare: (() => Promise<void> | void) | undefined;
  let beforeApply: (() => Promise<void> | void) | undefined;
  let storageGate: { entered: () => void; resume: Promise<void> } | null = null;
  let currentProject: typeof projects[number] | null = projects[1];
  const rooms = createProjectRoomService({
    readProjectBundle,
    writeProjectScene: async (input) => {
      if (failStorage) throw new Error("injected disk failure");
      const gate = storageGate;
      storageGate = null;
      if (gate) {
        gate.entered();
        await gate.resume;
      }
      return writeProjectScene(input);
    },
    persistenceDebounceMs: 100_000,
  });
  cleanup.push(async () => {
    for (const room of rooms.manager.list())
      await rooms.closeProject(room.identity.projectId, { force: true });
  });
  const sessions = createLocalAgentSessionStore();
  const claims = createStableBoardSessionClaimStore();
  const lifecycle = createAgentProjectLifecycle({
    getProjectByStableBoardId: async (id) =>
      projects.find((p) => p.stableBoardId === id) ?? null,
    readProject: readProjectManifestSnapshot,
    openRoom: (p) => rooms.openProject(p),
    getRoom: (id) => rooms.manager.get(id),
    claimPage: (input) => claims.claim(input),
    onChanged: () => {},
  });
  lifecycle.start();
  cleanup.push(async () => lifecycle.stop());
  const issuer = randomUUID();
  const bridge = await createLocalBridgeServer({
    preferredPort: 0,
    isAgentAccessEnabled: () => true,
    getCurrentProject: () => currentProject,
    participantIssuerToken: issuer,
    grants: createTaskGrantStore(),
    issueAgentSession: (input) => sessions.issue(input),
    resolveAgentSession: (ref) => sessions.resolve(ref),
    getProjectRoomParticipantState: async ({ project, actorId, threadId }) =>
      (
        await rooms.findOpenRoom(project.projectPath)
      )?.getParticipantSelectionByActor(actorId ?? `codex:${threadId}`) ?? null,
    isAgentBoardLive: (actorId, roomId) =>
      lifecycle.isBoardLive(actorId, roomId),
    resolveAgentProject: (identity) =>
      lifecycle.resolveTarget(identity.actorId!),
    claimStableBoardSession: (input) =>
      lifecycle.claim({
        ...input,
        actorId: input.actorId!,
        sessionRef: input.threadId,
      }),
    renderer: {
      request: async () => {
        throw new Error("This suite must never use a desktop renderer");
      },
    },
    readAgentProjectCommand: createReadAgentProjectCommand({
      readProjectBundle,
      inspectProjectHealth: async () => ({}),
      getRoomScene: async (projectPath) =>
        (await rooms.openProject(projectPath)).getSnapshot().scene,
      preview: {
        readAssets: readProjectAssetPayloads,
        render: async ({ assets }) => {
          // Electron rasterization is exercised by the desktop smoke. Use the actual
          // registered PNG bytes here so missing project assets fail the Node test.
          expect(assets).toHaveLength(1);
          return assets[0].dataBase64;
        },
        save: async (bytes) => {
          const out = path.join(root, "preview.png");
          await fs.writeFile(out, bytes);
          return out;
        },
      },
    }),
    prepareAgentWriterCommand: createPrepareAgentWriterCommand({
      readProjectBundle,
    }),
    withAgentWriterCommand: async (
      { project, actorId, displayLabel, request, dryRun },
      prepare,
    ) => {
      const room = await rooms.openProject(project.projectPath);
      return executeProjectRoomAgentWriterCommand({
        room,
        settingsDirectory: path.join(root, "settings"),
        actorId: actorId!,
        displayLabel,
        prepare: async (context) => {
          await beforePrepare?.();
          return prepare(context);
        },
        request,
        dryRun,
        validateOperation: async () => {
          await beforeApply?.();
        },
        persistAssets: (files) =>
          persistImageAssets({ projectPath: project.projectPath, files }),
      });
    },
  });
  cleanup.push(() => bridge.close());
  const sessionFile = path.join(root, "agent-session.json");
  await fs.writeFile(
    sessionFile,
    JSON.stringify({
      bridge: { baseUrl: bridge.baseUrl },
      projectToken: "",
      participantIssuerToken: issuer,
    }),
    { mode: 0o600 },
  );
  const cli = async (args: string[], session?: string, loseReply = false) => {
    let stdout = "";
    const code = await runCli(
      [...args, ...(session ? ["--agent-session", session] : []), "--json"],
      {
        env: { CORESTUDIO_AGENT_SESSION_FILE: sessionFile },
        stdout: {
          write: (text) => {
            stdout += text;
          },
        },
        stderr: { write: () => {} },
        ...(loseReply
          ? {
              fetch: async (...input: Parameters<typeof fetch>) => {
                const response = await fetch(...input);
                if (input[1]?.method === "GET") return response;
                await response.text();
                throw new Error(
                  "injected response loss after server committed",
                );
              },
            }
          : {}),
      },
    );
    return { code, ...JSON.parse(stdout) };
  };
  const connect = async (label: string) => {
    const result = await cli(["agent", "connect", "--label", label]);
    expect(result.ok).toBe(true);
    return result.data.sessionRef as string;
  };
  const claim = (session: string, index: number) =>
    cli(
      [
        "board",
        "claim",
        "--stable-board-id",
        projects[index].stableBoardId,
        "--page-nonce",
        randomUUID(),
      ],
      session,
    );
  const imagePath = path.join(root, "验收.png");
  await fs.writeFile(
    imagePath,
    Buffer.from(
      "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+a3ioAAAAASUVORK5CYII=",
      "base64",
    ),
  );
  const image = (session: string, id: string, loseReply = false) =>
    cli(
      [
        "write",
        "image",
        imagePath,
        "--source-type",
        "imported",
        "--request-id",
        id,
      ],
      session,
      loseReply,
    );
  const read = async (index: number) => {
    const bundle = await readProjectBundle(projects[index].projectPath);
    for (const record of Object.values(bundle.imageRecords)) {
      const asset = await fs.readFile(
        path.join(projects[index].projectPath, record.assetPath),
      );
      expect(asset).toEqual(await fs.readFile(imagePath));
    }
    return {
      ...bundle,
      elements: JSON.parse(bundle.sceneJson).elements as Array<{
        id: string;
        type: string;
        name?: string;
        frameId?: string | null;
        x: number;
        y: number;
        width: number;
        height: number;
        customData?: Record<string, unknown>;
        fileId?: string;
        text?: string;
      }>,
    };
  };
  return {
    projects,
    rooms,
    lifecycle,
    sessions,
    connect,
    claim,
    cli,
    image,
    imagePath,
    beforeApply: (callback: () => Promise<void> | void) => {
      beforeApply = callback;
    },
    beforePrepare: (callback: () => Promise<void> | void) => {
      beforePrepare = callback;
    },
    editElement: (id: string, changes: Record<string, unknown>) => {
      const room = rooms.manager.get(projects[0].projectId)!;
      const el = room
        .getSnapshot()
        .scene.elements.find((item) => item.id === id)!;
      room.applyMaintenanceOperation({
        ...room.identity,
        operationId: randomUUID(),
        baseSequence: room.sequence,
        elements: [{ ...el, ...changes, version: el.version + 1 }],
      });
    },
    openBoard: (
      session: string,
      index = 0,
      viewport?: {
        width: number;
        height: number;
        zoom: number;
        scrollX: number;
        scrollY: number;
      },
    ) => {
      const room = rooms.manager.get(projects[index].projectId)!;
      const sessionId = randomUUID();
      room.join({
        sessionId,
        actorId: sessions.resolve(session).actorId,
        transport: "websocket",
        role: "board-editor",
        displayLabel: "内嵌画布",
      });
      if (viewport)
        room.updateParticipantSelection(sessionId, {
          source: "agent-board",
          projectPath: room.identity.canonicalProjectPath,
          updatedAt: new Date().toISOString(),
          scene: { viewport },
        });
      return () => room.leave(sessionId);
    },
    read,
    root,
    pauseNextSave: () => {
      let entered!: () => void;
      let release!: () => void;
      const ready = new Promise<void>((resolve) => {
        entered = resolve;
      });
      const resume = new Promise<void>((resolve) => {
        release = resolve;
      });
      storageGate = { entered, resume };
      return { ready, release };
    },
    home: () => {
      currentProject = null;
    },
    failStorage: (fail: boolean) => {
      failStorage = fail;
    },
  };
};

describe("Agent artifact delivery", () => {
  const deliver = (file: string, task = "发布会提案") => [
    "write",
    "artifact",
    "--file",
    file,
    "--task",
    task,
  ];

  it("requires the matching live page, stops on close, and keeps manual writes working", async () => {
    const h = await harness();
    const a = await h.connect("甲");
    const b = await h.connect("乙");
    await h.claim(a, 0);
    await h.claim(b, 0);
    const status = async (session?: string) =>
      (await h.cli(["read", "status"], session)).data.autoDelivery;
    const close = h.openBoard(a);
    expect(await status(a)).toEqual({ active: true });
    expect(await status(b)).toEqual({ active: false });
    expect(await status()).toEqual({ active: false });
    expect(await h.cli(deliver(h.imagePath), b)).toMatchObject({
      ok: false,
      error: { code: "AGENT_TARGET_REQUIRED" },
    });
    close();
    expect(await status(a)).toEqual({ active: false });
    // A closed page must stop the CLI before opening files on the user's disk.
    expect(
      await h.cli(deliver(path.join(h.root, "not-created.md")), a),
    ).toMatchObject({
      ok: false,
      error: { code: "AGENT_TARGET_REQUIRED" },
    });
    expect(await h.cli(deliver(h.imagePath), a)).toMatchObject({
      ok: false,
      error: { code: "AGENT_TARGET_REQUIRED" },
    });
    expect((await h.read(0)).elements).toEqual([]);
    expect(await h.image(a, "manual")).toMatchObject({ ok: true });
    expect((await h.read(0)).elements).toHaveLength(1);
  });

  it("shows each completed file immediately in a task frame and updates the same card in place", async () => {
    const h = await harness();
    const a = await h.connect("甲");
    await h.claim(a, 0);
    h.openBoard(a);
    const doc = path.join(h.root, "说明.md");
    const slide = path.join(h.root, "发布会.html");
    await fs.writeFile(doc, "# 草图说明");
    await fs.writeFile(slide, "<h1>第一页</h1>");
    const first = await h.cli(deliver(doc), a);
    expect(first).toMatchObject({ ok: true, data: { persisted: true } });
    const one = await h.read(0);
    expect(one.elements).toHaveLength(2);
    const frame = one.elements.find((e) => e.type === "frame")!;
    expect(frame).toMatchObject({ id: first.data.frameId, name: "发布会提案" });
    const card = one.elements.find((e) => e.id === first.data.elementId)!;
    expect(card).toMatchObject({
      frameId: frame.id,
      customData: { markdown: "# 草图说明" },
    });
    const image = await h.cli(deliver(h.imagePath), a);
    const html = await h.cli(deliver(slide), a);
    expect(image).toMatchObject({ ok: true, data: { frameId: frame.id } });
    expect(html).toMatchObject({ ok: true, data: { frameId: frame.id } });
    await fs.writeFile(doc, "# 最终说明");
    await fs.writeFile(slide, "<h1>定稿</h1>");
    expect(await h.cli(deliver(doc, "修改"), a)).toMatchObject({
      ok: true,
      data: { elementId: card.id, frameId: frame.id, updated: true },
    });
    const revised = await h.cli(deliver(slide), a);
    expect(revised).toMatchObject({
      ok: true,
      data: {
        elementId: html.data.elementId,
        asset: html.data.asset,
        updated: true,
      },
    });
    expect(revised.data.version).not.toBe(html.data.version);
    const final = await h.read(0);
    expect(final.elements).toHaveLength(4);
    expect(final.elements.find((e) => e.id === card.id)).toMatchObject({
      x: card.x,
      y: card.y,
      customData: { markdown: "# 最终说明" },
    });
    expect(final.elements.filter((e) => e.frameId === frame.id)).toHaveLength(
      3,
    );
    expect(final.sceneJson).not.toContain(h.root);
    expect(final.sceneJson).not.toContain(a);
    expect((await h.read(1)).elements).toEqual([]);
  });

  it("preserves manual layout, refuses to overwrite edited content or resurrect deleted cards", async () => {
    const h = await harness();
    const a = await h.connect("甲");
    await h.claim(a, 0);
    h.openBoard(a);
    const doc = path.join(h.root, "说明.md");
    await fs.writeFile(doc, "v1");
    const { data } = await h.cli(deliver(doc), a);
    h.editElement(data.frameId, { locked: true });
    expect(await h.cli(deliver(doc), a)).toMatchObject({
      ok: false,
      error: { code: "WRITEBACK_CONFLICT" },
    });
    h.editElement(data.frameId, { locked: false });
    h.editElement(data.elementId, {
      x: 225,
      y: -55,
      width: 530,
      frameId: null,
    });
    await fs.writeFile(doc, "v2");
    expect(await h.cli(deliver(doc), a)).toMatchObject({
      ok: true,
      data: { updated: true, frameId: null, elementId: data.elementId },
    });
    expect(
      (await h.read(0)).elements.find((el) => el.id === data.elementId),
    ).toMatchObject({
      x: 225,
      y: -55,
      width: 530,
      frameId: null,
      customData: { markdown: "v2" },
    });
    h.editElement(data.elementId, { customData: { markdown: "用户改过" } });
    await fs.writeFile(doc, "v3");
    expect(await h.cli(deliver(doc), a)).toMatchObject({
      ok: false,
      error: { code: "WRITEBACK_CONFLICT" },
    });
    h.editElement(data.elementId, { isDeleted: true });
    expect(await h.cli(deliver(doc), a)).toMatchObject({
      ok: false,
      error: { code: "WRITEBACK_CONFLICT" },
    });
  });

  it("does not deliver after the page closes or the conversation switches board during preparation", async () => {
    const h = await harness();
    const a = await h.connect("甲");
    await h.claim(a, 0);
    const close = h.openBoard(a);
    h.beforePrepare(() => {
      close();
    });
    expect(await h.cli(deliver(h.imagePath), a)).toMatchObject({
      ok: false,
      error: { code: "AGENT_TARGET_REQUIRED" },
    });
    h.openBoard(a);
    h.beforePrepare(async () => {
      await h.claim(a, 1);
      h.openBoard(a, 1);
    });
    expect(await h.cli(deliver(h.imagePath), a)).toMatchObject({
      ok: false,
      error: { code: "AGENT_TARGET_REQUIRED" },
    });
    for (const index of [0, 1]) {
      const bundle = await h.read(index);
      expect(bundle.elements).toEqual([]);
      expect(bundle.imageRecords).toEqual({});
    }
  });

  it("rejects non-artifacts, retries lost replies once and keeps image provenance", async () => {
    const h = await harness();
    const a = await h.connect("甲");
    await h.claim(a, 0);
    h.openBoard(a);
    for (const name of ["build.js", "trace.log", "data.json", "part.md.tmp"]) {
      expect(await h.cli(deliver(path.join(h.root, name)), a)).toMatchObject({
        ok: false,
        error: { code: "BAD_REQUEST" },
      });
    }
    const args = [
      ...deliver(h.imagePath),
      "--request-id",
      "retry-once",
      "--prompt",
      "海报",
    ];
    expect(await h.cli(args, a, true)).toMatchObject({
      ok: false,
      error: { details: { writeStatus: { accepted: "unknown" } } },
    });
    const retry = await h.cli(args, a);
    expect(retry).toMatchObject({ ok: true, data: { persisted: true } });
    const { elements, imageRecords } = await h.read(0);
    expect(Object.values(imageRecords)).toHaveLength(1);
    expect(Object.values(imageRecords)[0]).toMatchObject({
      sourceType: "generated",
      generationOrigin: "agent-board",
      prompt: "海报",
    });
    expect(elements).toHaveLength(2);
    expect(
      await h.cli([...deliver(h.imagePath), "--request-id", "retry-once"], a),
    ).toMatchObject({
      ok: false,
      error: { code: "WRITEBACK_CONFLICT" },
    });
  });

  it("rolls back unpublished assets if the page closes during image validation", async () => {
    const h = await harness();
    const a = await h.connect("甲");
    await h.claim(a, 0);
    const close = h.openBoard(a);
    const assetFolder = path.join(h.projects[0].projectPath, "assets");
    const before = await fs.readdir(assetFolder);
    h.beforeApply(async () => {
      expect(Object.keys((await h.read(0)).imageRecords)).toHaveLength(1);
      close();
    });
    expect(await h.cli(deliver(h.imagePath), a)).toMatchObject({
      ok: false,
      error: { code: "AGENT_TARGET_REQUIRED" },
    });
    expect((await h.read(0)).imageRecords).toEqual({});
    expect(await fs.readdir(assetFolder)).toEqual(before);
  });

  it("retains an accepted delivery and resumes persistence without creating another frame", async () => {
    const h = await harness();
    const a = await h.connect("甲");
    await h.claim(a, 0);
    h.openBoard(a);
    const args = [...deliver(h.imagePath), "--request-id", "deliver-once"];
    h.failStorage(true);
    const failed = await h.cli(args, a);
    expect(failed).toMatchObject({
      ok: false,
      error: {
        code: "PERSISTENCE_FAILED",
        details: { writeStatus: { accepted: true } },
      },
    });
    expect(Object.keys((await h.read(0)).imageRecords)).toHaveLength(1);
    h.failStorage(false);
    const retry = await h.cli(args, a);
    expect(retry).toMatchObject({
      ok: true,
      data: {
        persisted: true,
        elementId: failed.error.details.writeStatus.elementId,
      },
    });
    expect((await h.read(0)).elements).toHaveLength(2);
    expect((await h.cli(deliver(h.imagePath), a)).data.unchanged).toBe(true);
  });

  it("never discards a project image edited on disk during a cancelled delivery", async () => {
    const h = await harness();
    const a = await h.connect("甲");
    await h.claim(a, 0);
    const close = h.openBoard(a);
    let changed = "";
    h.beforeApply(async () => {
      const record = Object.values((await h.read(0)).imageRecords)[0];
      changed = path.join(h.projects[0].projectPath, record.assetPath);
      await fs.writeFile(changed, "外部编辑");
      close();
    });
    const result = await h.cli(deliver(h.imagePath), a);
    expect(result).toMatchObject({
      ok: false,
      error: { code: "WRITEBACK_CONFLICT" },
    });
    expect(await fs.readFile(changed, "utf8")).toEqual("外部编辑");
    const { imageRecords, sceneJson } = await readProjectBundle(
      h.projects[0].projectPath,
    );
    expect(Object.keys(imageRecords)).toHaveLength(1);
    expect(JSON.parse(sceneJson).elements).toHaveLength(0);
  });

  it("updates an image without duplicate assets or obsolete pictures flagged for repair", async () => {
    const h = await harness();
    const a = await h.connect("甲");
    await h.claim(a, 0);
    h.openBoard(a);
    const svg = path.join(h.root, "图标.svg");
    const save = (colour: string) =>
      fs.writeFile(
        svg,
        `<svg xmlns="http://www.w3.org/2000/svg" width="240" height="160"><circle cx="100" cy="80" r="40" fill="${colour}"/></svg>`,
      );
    await save("orange");
    const first = await h.cli(deliver(svg), a);
    expect(first).toMatchObject({ ok: true });
    const retry = await h.cli(deliver(svg), a);
    expect(retry).toMatchObject({
      ok: true,
      data: {
        elementId: first.data.elementId,
        unchanged: true,
        roomSequence: first.data.roomSequence,
      },
    });
    await save("yellow");
    const updated = await h.cli(deliver(svg), a);
    expect(updated).toMatchObject({
      ok: true,
      data: { elementId: first.data.elementId, updated: true },
    });
    const { sceneJson, imageRecords } = await readProjectBundle(
      h.projects[0].projectPath,
    );
    const images = (
      JSON.parse(sceneJson).elements as Array<{
        type: string;
        fileId: string;
        isDeleted: boolean;
      }>
    ).filter((el) => el.type === "image");
    const visible = images.filter((el) => !el.isDeleted).map((el) => el.fileId);
    expect(visible).toEqual(updated.data.fileIds);
    expect(visible).not.toEqual(first.data.fileIds);
    expect(Object.keys(imageRecords)).toHaveLength(2);
    expect(
      getProjectImageRecordBoardRepairFileIds({
        imageRecords,
        sceneImageFileIds: visible,
        deletedSceneImageFileIds: images
          .filter((el) => el.isDeleted)
          .map((el) => el.fileId),
      }),
    ).toEqual([]);
  });

  it("fits the first four cards within the claimed viewport without shifting the earlier cards", async () => {
    const h = await harness();
    const a = await h.connect("甲");
    await h.claim(a, 0);
    const viewport = {
      width: 1280,
      height: 800,
      scrollX: 92,
      scrollY: 66,
      zoom: 1,
    };
    h.openBoard(a, 0, viewport);
    const doc = path.join(h.root, "计划.md");
    const slide = path.join(h.root, "演示.html");
    await fs.writeFile(doc, "# 计划");
    await fs.writeFile(slide, "<h1>标题</h1>");
    const originals = [];
    for (const [index, file] of [doc, slide, slide, doc].entries()) {
      const result = await h.cli(
        [...deliver(file), "--artifact-id", "card-" + index],
        a,
      );
      const { elements } = await h.read(0);
      const card = elements.find((item) => item.id === result.data.elementId)!;
      originals.push(card);
      for (const el of originals)
        expect(elements.find((item) => item.id === el.id)).toEqual(el);
      const frame = elements.find((item) => item.type === "frame")!;
      expect(frame.x + viewport.scrollX).toBeGreaterThanOrEqual(12);
      expect(frame.y + viewport.scrollY).toBeGreaterThanOrEqual(105);
      expect(frame.x + frame.width + viewport.scrollX).toBeLessThanOrEqual(
        viewport.width - 12,
      );
      expect(frame.y + frame.height + viewport.scrollY).toBeLessThanOrEqual(
        viewport.height - 48,
      );
    }
  });

  it("keeps frame contents contained, avoids adjacent work, and respects a renamed task frame", async () => {
    const h = await harness();
    const a = await h.connect("甲");
    await h.claim(a, 0);
    h.openBoard(a);
    const doc = path.join(h.root, "计划.md");
    await fs.writeFile(doc, "# 计划");
    const first = await h.cli(deliver(doc), a);
    const frameId = first.data.frameId;
    h.editElement(frameId, { name: "我命名的任务" });
    const second = await h.cli(
      [...deliver(doc, "其他任务"), "--artifact-id", "other"],
      a,
    );
    h.editElement(second.data.frameId, { x: 300, y: -164 });
    h.editElement(second.data.elementId, { x: 324, y: -140 });
    for (let i = 0; i < 5; i++) {
      expect(
        await h.cli([...deliver(doc), "--artifact-id", "part-" + i], a),
      ).toMatchObject({
        ok: true,
        data: { frameId },
      });
    }
    const { elements } = await h.read(0);
    const frame = elements.find((item) => item.id === frameId)!;
    expect(frame.name).toBe("我命名的任务");
    expect(frame.x + frame.width).toBeLessThanOrEqual(300);
    const cards = elements.filter((item) => item.frameId === frameId);
    expect(cards).toHaveLength(6);
    for (const [i, card] of cards.entries()) {
      expect(card.x).toBeGreaterThanOrEqual(frame.x);
      expect(card.y).toBeGreaterThanOrEqual(frame.y);
      expect(card.x + card.width).toBeLessThanOrEqual(frame.x + frame.width);
      expect(card.y + card.height).toBeLessThanOrEqual(frame.y + frame.height);
      for (const other of cards.slice(0, i)) {
        expect(
          card.x + card.width <= other.x ||
            other.x + other.width <= card.x ||
            card.y + card.height <= other.y ||
            other.y + other.height <= card.y,
        ).toBe(true);
      }
    }
  });

  it("serializes simultaneous completions and isolates other tasks and conversations", async () => {
    const h = await harness();
    const a = await h.connect("甲");
    const b = await h.connect("乙");
    await h.claim(a, 0);
    await h.claim(b, 0);
    h.openBoard(a);
    h.openBoard(b);
    const notes = await Promise.all(
      ["一", "二", "三"].map(async (name) => {
        const file = path.join(h.root, name + ".md");
        await fs.writeFile(file, "# " + name);
        return file;
      }),
    );
    const results = await Promise.all([
      h.cli(deliver(notes[0]), a),
      h.cli(deliver(notes[1]), a),
      h.cli(deliver(notes[2], "新任务"), a),
      h.cli(deliver(notes[0]), b),
    ]);
    for (const result of results) expect(result).toMatchObject({ ok: true });
    const { elements } = await h.read(0);
    expect(elements.filter((e) => e.type === "frame")).toHaveLength(3);
    expect(elements.filter((e) => e.type === "embeddable")).toHaveLength(4);
    expect(results[0].data.frameId).toBe(results[1].data.frameId);
    expect(results[0].data.frameId).not.toBe(results[3].data.frameId);
  });
});

describe("CLI to project lifecycle integration", () => {
  it("isolates two trusted sessions from desktop focus and works with no desktop project", async () => {
    const h = await harness();
    const a = await h.connect("甲任务");
    const b = await h.connect("乙任务");
    expect(a).not.toBe(b);
    expect(await h.image(a, "unclaimed")).toMatchObject({
      ok: false,
      error: { code: "AGENT_TARGET_REQUIRED" },
    });
    expect(await h.claim(a, 0)).toMatchObject({ ok: true });
    expect(await h.claim(b, 1)).toMatchObject({ ok: true });
    expect(await h.image(a, "same-id")).toMatchObject({
      ok: true,
      data: { persisted: true },
    });
    h.home();
    expect(
      await h.cli(
        ["write", "prompt", "--text", "仅属于乙", "--request-id", "same-id"],
        b,
      ),
    ).toMatchObject({ ok: true, data: { persisted: true } });
    const first = await h.read(0);
    const second = await h.read(1);
    expect(first.elements.filter((e) => e.type === "image")).toHaveLength(1);
    expect(first.elements.some((e) => e.text === "仅属于乙")).toBe(false);
    expect(second.elements.filter((e) => e.type === "image")).toHaveLength(0);
    expect(second.elements.some((e) => e.text === "仅属于乙")).toBe(true);
    expect(first.elements.find((e) => e.type === "image")?.fileId).toBe(
      Object.keys(first.imageRecords)[0],
    );
    expect(Object.keys(first.imageRecords)).toHaveLength(1);
    expect(Object.keys(second.imageRecords)).toHaveLength(0);
    for (const room of h.rooms.manager.list())
      expect(room.getSnapshot().participants).toEqual([]);
  });

  it("recovers disk failure and lost replies with one durable image and no lingering writer", async () => {
    const h = await harness();
    const a = await h.connect("恢复任务");
    expect(await h.claim(a, 0)).toMatchObject({ ok: true });
    h.home();
    h.failStorage(true);
    const failed = await h.image(a, "recover");
    expect(failed).toMatchObject({
      ok: false,
      error: {
        code: "PERSISTENCE_FAILED",
        details: { writeStatus: { accepted: true, persisted: false } },
      },
    });
    expect((await h.read(0)).elements).toHaveLength(0);
    h.failStorage(false);
    const [one, two] = await Promise.all([
      h.image(a, "recover"),
      h.image(a, "recover"),
    ]);
    expect(one).toMatchObject({ ok: true, data: { persisted: true } });
    expect(two.data).toEqual(one.data);
    expect(one.data.operationId).toBe(
      failed.error.details.writeStatus.operationId,
    );
    expect(
      await h.cli(
        [
          "write",
          "prompt",
          "--text",
          "changed command",
          "--request-id",
          "recover",
        ],
        a,
      ),
    ).toMatchObject({ ok: false, error: { code: "WRITEBACK_CONFLICT" } });
    const lost = await h.image(a, "lost", true);
    expect(lost).toMatchObject({
      ok: false,
      error: { details: { writeStatus: { accepted: "unknown" } } },
    });
    const before = await h.read(0);
    expect(await h.image(a, "lost")).toMatchObject({
      ok: true,
      data: { persisted: true },
    });
    const after = await h.read(0);
    expect(after.elements).toEqual(before.elements);
    expect(after.imageRecords).toEqual(before.imageRecords);
    expect(after.elements.filter((e) => e.type === "image")).toHaveLength(2);
    expect(Object.keys(after.imageRecords)).toHaveLength(2);
    const room = h.rooms.manager.get(h.projects[0].projectId)!;
    expect(room.getSnapshot().participants).toEqual([]);
    expect(room.persistedSequence).toBe(room.sequence);
  });

  it("finishes an accepted save during Bridge stop but rejects new writes", async () => {
    const h = await harness();
    const a = await h.connect("在途任务");
    expect(await h.claim(a, 0)).toMatchObject({ ok: true });
    const gate = h.pauseNextSave();
    const writing = h.image(a, "in-flight");
    try {
      await gate.ready;
      h.lifecycle.stop();
      expect(await h.image(a, "after-stop")).toMatchObject({
        ok: false,
        error: { code: "AGENT_TARGET_REQUIRED" },
      });
    } finally {
      gate.release();
    }
    expect(await writing).toMatchObject({
      ok: true,
      data: { persisted: true },
    });
    expect(
      (await h.read(0)).elements.filter((e) => e.type === "image"),
    ).toHaveLength(1);
    expect(
      h.rooms.manager.get(h.projects[0].projectId)!.getSnapshot().participants,
    ).toEqual([]);
  });

  it("requires a fresh claim after room close and Bridge lifecycle restart", async () => {
    const h = await harness();
    const a = await h.connect("关闭任务");
    expect(await h.claim(a, 0)).toMatchObject({ ok: true });
    const original = h.rooms.manager.get(h.projects[0].projectId)!.identity;
    await h.rooms.closeProject(h.projects[0].projectId);
    expect(h.lifecycle.listBindings()).toEqual([]);
    expect(await h.image(a, "after-close")).toMatchObject({
      ok: false,
      error: { code: "AGENT_TARGET_REQUIRED" },
    });
    expect(h.rooms.manager.list()).toEqual([]);
    expect(await h.claim(a, 0)).toMatchObject({ ok: true });
    expect(
      h.rooms.manager.get(h.projects[0].projectId)!.identity.sessionEpoch,
    ).toBe(original.sessionEpoch + 1);
    h.lifecycle.stop();
    h.lifecycle.start();
    expect(await h.image(a, "after-restart")).toMatchObject({
      ok: false,
      error: { code: "AGENT_TARGET_REQUIRED" },
    });
    expect(await h.claim(a, 1)).toMatchObject({ ok: true });
    expect(await h.image(a, "fresh")).toMatchObject({ ok: true });
    expect((await h.read(0)).elements).toEqual([]);
    expect(
      (await h.read(1)).elements.filter((e) => e.type === "image"),
    ).toHaveLength(1);
  });
});

it("writes and replaces a native image diagram as one room operation without a desktop tab", async () => {
  const h = await harness();
  const session = await h.connect("讲解图");
  await h.claim(session, 0);
  h.home();
  const image = await h.image(session, "asset");
  const source = path.join(h.root, "diagram.json");
  const fileId = image.data.fileIds[0];
  const save = (id: string) =>
    fs.writeFile(
      source,
      JSON.stringify([
        {
          id: "product",
          type: "image",
          x: 0,
          y: 0,
          width: 120,
          height: 80,
          fileId: id,
        },
      ]),
    );
  const write = (...args: string[]) =>
    h.cli(
      ["write", "diagram", "--format", "skeleton", "--file", source, ...args],
      session,
    );
  await save("unregistered");
  expect(await write("--dry-run")).toMatchObject({
    ok: false,
    error: { code: "BAD_REQUEST" },
  });
  await save(fileId);
  const first = await write("--request-id", "diagram-v1");
  expect(first).toMatchObject({
    ok: true,
    data: { elementCount: 1, persisted: true },
  });
  const replace = ["--replace", first.data.diagramId];
  expect(await write(...replace, "--dry-run")).toMatchObject({
    ok: true,
    data: {
      replacedElementCount: 1,
      bounds: first.data.bounds,
      persisted: false,
    },
  });
  const next = await write(...replace, "--request-id", "diagram-v2");
  expect(next).toMatchObject({
    ok: true,
    data: {
      diagramId: first.data.diagramId,
      roomSequence: first.data.roomSequence + 1,
      persisted: true,
      bounds: first.data.bounds,
    },
  });
  expect(
    (await write(...replace, "--request-id", "diagram-v2")).data.operationId,
  ).toBe(next.data.operationId);
  expect(await write("--replace", "unknown")).toMatchObject({
    ok: false,
    error: { code: "BAD_REQUEST" },
  });
  const room = await h.rooms.openProject(h.projects[0].projectPath);
  const scene = room.getSnapshot().scene.elements;
  expect(scene.find((e) => e.id === first.data.elementIds[0])?.isDeleted).toBe(
    true,
  );
  expect(scene.filter((e) => !e.isDeleted && e.type === "image")).toHaveLength(
    2,
  );
  const preview = await h.cli(
    [
      "read",
      "preview",
      "--diagram-id",
      first.data.diagramId,
      "--max-dimension",
      "100",
    ],
    session,
  );
  expect(preview).toMatchObject({
    ok: true,
    data: { elementCount: 1, bounds: first.data.bounds },
  });
  expect(preview.data.width).toBeLessThanOrEqual(100);
  expect((await fs.readFile(preview.data.path)).subarray(1, 4).toString()).toBe(
    "PNG",
  );
});

it("reads only the claimed actor’s selected originals through the CLI", async () => {
  const h = await harness();
  const first = await h.connect("选区甲"),
    second = await h.connect("选区乙");
  await h.claim(first, 0);
  await h.claim(second, 0);
  const image = await h.image(first, "selected-product");
  const { projectPath } = h.projects[0];
  const room = await h.rooms.openProject(projectPath);
  room.join({
    actorId: h.sessions.resolve(first).actorId,
    sessionId: "board-a",
    role: "board-editor",
    transport: "websocket",
    displayLabel: "选区甲",
  });
  room.updateParticipantSelection("board-a", {
    source: "agent-board",
    projectPath: room.identity.canonicalProjectPath,
    updatedAt: new Date().toISOString(),
    scene: { selectedElementIds: image.data.elementIds },
  });
  const args = ["read", "image-paths", "--selection"];
  expect(
    (await h.cli(args, first)).data.items.map(
      (item: { fileId: string }) => item.fileId,
    ),
  ).toEqual(image.data.fileIds);
  expect((await h.cli(args, second)).data.items).toEqual([]);
});

it("requires an explicit global opt-in when migrating individual generation permissions", () => {
  expect(
    normalizeAgentAccessSettings({
      enabled: true,
      integrations: { codex: { allowImageGeneration: true } },
    }),
  ).toEqual({ enabled: true, allowImageGeneration: false });
  expect(
    normalizeAgentAccessSettings({ enabled: true, allowImageGeneration: true })
      .allowImageGeneration,
  ).toBe(true);
});

it("connects a standard MCP client, writes and previews a native diagram using the claimed session", async () => {
  const h = await harness();
  const server = createAgentMcpServer({
    env: {
      CORESTUDIO_AGENT_SESSION_FILE: path.join(h.root, "agent-session.json"),
    },
  });
  const client = new Client({ name: "unlisted-local-client", version: "1" });
  const [left, right] = InMemoryTransport.createLinkedPair();
  await server.connect(right);
  await client.connect(left);
  try {
    const call = async (name: string, args: Record<string, unknown>) => {
      const result = await client.callTool({ name, arguments: args });
      const content = result.content as {
        type: string;
        text?: string;
        mimeType?: string;
      }[];
      return { reply: JSON.parse(content[0].text!), content };
    };
    const { reply: connected } = await call("agent_connect", {});
    const sessionRef = connected.data.sessionRef;
    expect(h.sessions.resolve(sessionRef).actorId).not.toContain(sessionRef);
    expect(
      (await call("read_context", { sessionRef, view: "project" })).reply.ok,
    ).toBe(false);
    const { reply: claim } = await call("board_claim", {
      sessionRef,
      stableBoardId: h.projects[0].stableBoardId,
      pageNonce: randomUUID(),
    });
    expect(claim.ok).toBe(true);
    const closeBoard = h.openBoard(sessionRef);
    const artifactPath = path.join(h.root, "提案.md");
    await fs.writeFile(artifactPath, "# 提案");
    const artifact = { file: artifactPath, sessionRef, task: "提案" };
    expect((await call("deliver_artifact", artifact)).reply).toMatchObject({
      ok: true,
      data: { persisted: true, updated: false },
    });
    closeBoard();
    expect((await call("deliver_artifact", artifact)).reply).toMatchObject({
      ok: false,
      error: { code: "AGENT_TARGET_REQUIRED" },
    });
    const create = {
      sessionRef,
      source: "<h1>First</h1>",
      name: "Review.html",
      requestId: "html-create",
    };
    const html = (await call("write_html", create)).reply;
    expect(html.ok).toBe(true);
    expect((await call("write_html", create)).reply.data.elementId).toBe(
      html.data.elementId,
    );
    const updated = (
      await call("write_html", {
        ...create,
        requestId: "html-update",
        source: "<h1>Second</h1>",
        elementId: html.data.elementId,
        expectedVersion: html.data.version,
      })
    ).reply;
    expect(updated.ok).toBe(true);
    expect(updated.data.elementId).toBe(html.data.elementId);
    expect(updated.data.version).not.toBe(html.data.version);
    const stale = (
      await call("write_html", {
        ...create,
        requestId: "html-stale",
        elementId: html.data.elementId,
        expectedVersion: html.data.version,
      })
    ).reply;
    expect(stale.ok).toBe(false);
    const asset = await h.image(sessionRef, "mcp-product");
    const elements = [
      {
        id: "product",
        type: "image",
        fileId: asset.data.fileIds[0],
        x: 0,
        y: 0,
        width: 100,
        height: 90,
      },
    ];
    const { reply: written } = await call("write_diagram", {
      sessionRef,
      elements,
      requestId: "native",
    });
    expect(written).toMatchObject({
      ok: true,
      data: { elementCount: 1, persisted: true },
    });
    const diagramId = written.data.diagramId;
    expect(
      (await call("read_preview", { sessionRef, diagramId })).content[1],
    ).toMatchObject({ type: "image", mimeType: "image/png" });
    expect(
      (
        await call("write_diagram", {
          sessionRef,
          elements: [{ ...elements[0], x: 20 }],
          requestId: "revision",
          replaceDiagramId: diagramId,
        })
      ).reply,
    ).toMatchObject({ ok: true, data: { diagramId, replacedElementCount: 1 } });
    const other = (await call("agent_connect", {})).reply.data.sessionRef;
    expect(
      (await call("read_preview", { sessionRef: other, diagramId })).reply.ok,
    ).toBe(false);
  } finally {
    await client.close();
    await server.close();
  }
});
