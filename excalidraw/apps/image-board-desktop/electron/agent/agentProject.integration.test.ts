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
        prepare,
        request,
        dryRun,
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
