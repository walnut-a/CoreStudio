import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { randomUUID } from "node:crypto";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { afterEach, beforeEach, expect, it } from "vitest";
import { createAgentMcpServer } from "./mcpServer";
import { runCli } from "./cliRuntime";
import { startHeadlessKernelServer } from "../kernel/headlessKernelServer";
import { LinkedDirectoryStore } from "../project/linkedDirectories";
import { createProjectStructure, readProjectBundle } from "../projectFs";

const TINY_PNG = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==",
  "base64",
);

let root: string;
let projectPath: string;
let settingsDir: string;
let sessionPath: string;
let stopServer: (() => Promise<void>) | null = null;

beforeEach(async () => {
  root = await fs.realpath(
    await fs.mkdtemp(path.join(os.tmpdir(), "mcp-collab-")),
  );
  settingsDir = path.join(root, "settings");
  sessionPath = path.join(root, "agent-session.json");
  const created = await createProjectStructure(root, "Collab Project");
  projectPath = created.projectPath;
});

afterEach(async () => {
  if (stopServer) {
    await stopServer();
    stopServer = null;
  }
  await fs.rm(root, { recursive: true, force: true });
});

it("supports auto-connect board_claim, one-shot read_workspace, batch deliver_artifacts, file-based write_html, env session and recoveryHint", async () => {
  const kernel = await startHeadlessKernelServer({
    settingsDirectory: settingsDir,
    sessionPath,
    projectPaths: [projectPath],
  });
  stopServer = kernel.stop;
  const projectRecord = await kernel.registerProject(projectPath);

  const server = createAgentMcpServer({
    env: { CORESTUDIO_AGENT_SESSION_FILE: sessionPath },
  });
  const client = new Client({ name: "collab-mcp-test", version: "1" });
  const [left, right] = InMemoryTransport.createLinkedPair();
  await server.connect(right);
  await client.connect(left);

  const call = async (name: string, args: Record<string, unknown> = {}) => {
    const result = await client.callTool({ name, arguments: args });
    const content = result.content as Array<{ type: string; text?: string }>;
    return {
      isError: result.isError,
      reply: JSON.parse(content[0].text!) as {
        ok: boolean;
        data?: Record<string, unknown>;
        error?: { code?: string; message?: string; recoveryHint?: string };
      },
    };
  };

  try {
    // 1) Error includes actionable recoveryHint when calling deliver before claim
    const beforeClaim = await call("deliver_artifact", {
      file: path.join(root, "missing.md"),
      task: "测试",
    });
    expect(beforeClaim.reply.ok).toBe(false);
    expect(beforeClaim.reply.error?.code).toBe("AGENT_TARGET_REQUIRED");
    expect(beforeClaim.reply.error?.recoveryHint).toContain("bind_project");

    // 2) board_claim auto-connects without needing a prior agent_connect call
    const claimed = await call("board_claim", {
      stableBoardId: projectRecord.agentAccess.stableBoardId,
      pageNonce: randomUUID(),
      label: "One-Click MCP Agent",
    });
    expect(claimed.reply.ok).toBe(true);
    const sessionRef = claimed.reply.data?.sessionRef as string;
    expect(typeof sessionRef).toBe("string");
    expect(sessionRef.length).toBeGreaterThan(8);

    // 3) read_workspace returns status + context + selection in one shot
    const workspace = await call("read_workspace");
    expect(workspace.reply.ok).toBe(true);
    expect(workspace.reply.data?.sessionRef).toBe(sessionRef);
    expect(
      (workspace.reply.data?.status as { ready?: boolean; localFileTransfer?: boolean })
        ?.localFileTransfer,
    ).toBe(true);

    // 4) deliver_artifacts delivers 3 mixed files into one shared task frame & auto-links directory
    const outDir = path.join(root, "concept-pack");
    await fs.mkdir(outDir, { recursive: true });
    const htmlFile = path.join(outDir, "prototype.html");
    const mdFile = path.join(outDir, "spec.md");
    const pngFile = path.join(outDir, "hero.png");
    await fs.writeFile(htmlFile, "<!doctype html><html><body><h1>Demo</h1></body></html>");
    await fs.writeFile(mdFile, "# 设计说明\n\n批量交付测试。");
    await fs.writeFile(pngFile, TINY_PNG);

    const batch = await call("deliver_artifacts", {
      files: [htmlFile, mdFile, pngFile],
      task: "概念方案包",
    });
    expect(batch.reply.ok).toBe(true);
    expect(batch.reply.data).toMatchObject({
      total: 3,
      delivered: 3,
      unchanged: 0,
      failed: 0,
      linkedDirectories: [outDir],
    });
    expect(typeof batch.reply.data?.frameId).toBe("string");

    // 5) write_html with local `file` path (zero inline source tokens, auto requestId)
    const standaloneHtml = path.join(outDir, "standalone.html");
    await fs.writeFile(standaloneHtml, "<!doctype html><html><body>Standalone</body></html>");
    const directHtml = await call("write_html", {
      file: standaloneHtml,
      name: "Standalone Deck",
    });
    expect(directHtml.reply.ok).toBe(true);
    expect(typeof directHtml.reply.data?.asset).toBe("string");

    // 6) CLI respects CORESTUDIO_AGENT_SESSION env var without explicit --agent-session
    let cliOut = "";
    const cliCode = await runCli(["read", "status", "--json"], {
      env: {
        CORESTUDIO_AGENT_SESSION_FILE: sessionPath,
        CORESTUDIO_AGENT_SESSION: sessionRef,
      },
      stdout: {
        write: (c) => {
          cliOut += c;
        },
      },
      stderr: { write: () => {} },
    });
    expect(cliCode).toBe(0);
    const cliStatus = JSON.parse(cliOut);
    expect(cliStatus.ok).toBe(true);
    expect(cliStatus.data.autoDelivery.active).toBe(true);

    await kernel.stop();
    stopServer = null;

    // Verify persisted scene + linked directory
    const bundle = await readProjectBundle(projectPath);
    const scene = JSON.parse(bundle.sceneJson) as {
      elements: Array<{ type: string; isDeleted?: boolean }>;
    };
    const live = scene.elements.filter((el) => !el.isDeleted);
    expect(live.filter((el) => el.type === "frame")).toHaveLength(1);
    expect(live.filter((el) => el.type === "image")).toHaveLength(1);
    expect(live.filter((el) => el.type === "embeddable")).toHaveLength(3);

    const store = await LinkedDirectoryStore.open(projectPath, settingsDir);
    expect(store.snapshot().roots.map((r) => r.path)).toEqual([outDir]);
  } finally {
    await client.close();
    await server.close();
  }
});

it("connects directly to SyncKernel native Streamable HTTP /mcp endpoint without stdio CLI", async () => {
  const kernel = await startHeadlessKernelServer({
    settingsDirectory: settingsDir,
    sessionPath,
    projectPaths: [projectPath],
  });
  stopServer = kernel.stop;
  const projectRecord = await kernel.registerProject(projectPath);

  const client = new Client({ name: "http-mcp-client", version: "1" });
  const transport = new StreamableHTTPClientTransport(new URL(kernel.mcpUrl));
  await client.connect(transport);

  try {
    const tools = await client.listTools();
    expect(tools.tools.map((t) => t.name)).toEqual(
      expect.arrayContaining([
        "board_claim",
        "read_workspace",
        "deliver_artifacts",
        "write_html",
        "locate_canvas",
      ]),
    );

    const claimRes = await client.callTool({
      name: "board_claim",
      arguments: {
        stableBoardId: projectRecord.agentAccess.stableBoardId,
        pageNonce: randomUUID(),
        label: "Streamable HTTP MCP",
      },
    });
    const claimJson = JSON.parse(
      (claimRes.content as Array<{ text: string }>)[0].text,
    );
    expect(claimJson.ok).toBe(true);

    const outDir = path.join(root, "http-mcp-out");
    await fs.mkdir(outDir, { recursive: true });
    const deck = path.join(outDir, "deck.html");
    await fs.writeFile(deck, "<!doctype html><html><body>HTTP MCP</body></html>");

    const deliveredRes = await client.callTool({
      name: "deliver_artifacts",
      arguments: {
        files: [deck],
        task: "直连 HTTP MCP 交付",
      },
    });
    const deliveredJson = JSON.parse(
      (deliveredRes.content as Array<{ text: string }>)[0].text,
    );
    expect(deliveredJson.ok).toBe(true);
    expect(deliveredJson.data).toMatchObject({
      total: 1,
      delivered: 1,
      failed: 0,
      linkedDirectories: [outDir],
    });
  } finally {
    await client.close();
  }
});

it("lists available projects and binds closed or unregistered projects directly without pageNonce", async () => {
  const coffee = await createProjectStructure(root, "咖啡机外观探索");
  const lamp = await createProjectStructure(root, "台灯结构方案");
  const unindexed = await createProjectStructure(root, "未打开的独立项目");

  // Note: start with ONLY coffee & lamp registered (neither room opened yet!)
  const kernel = await startHeadlessKernelServer({
    settingsDirectory: settingsDir,
    sessionPath,
    projectPaths: [coffee.projectPath, lamp.projectPath],
    allowHeadlessDelivery: false, // Prove bindDirect enables delivery even without allowHeadlessDelivery!
  });
  stopServer = kernel.stop;

  const client = new Client({ name: "direct-bind-mcp", version: "1" });
  const transport = new StreamableHTTPClientTransport(new URL(kernel.mcpUrl));
  await client.connect(transport);

  const callJson = async (name: string, args: Record<string, unknown> = {}) => {
    const res = await client.callTool({ name, arguments: args });
    return JSON.parse((res.content as Array<{ text: string }>)[0].text) as {
      ok: boolean;
      data?: Record<string, unknown>;
      error?: {
        code?: string;
        details?: { candidates?: Array<{ name: string }> };
      };
    };
  };

  try {
    // 1) list_projects returns both closed projects without opening any GUI
    const listed = await callJson("list_projects");
    expect(listed.ok).toBe(true);
    const names = (listed.data?.projects as Array<{ name: string; open: boolean }>).map(
      (p) => ({ name: p.name, open: p.open }),
    );
    expect(names).toEqual(
      expect.arrayContaining([
        { name: "咖啡机外观探索", open: false },
        { name: "台灯结构方案", open: false },
      ]),
    );

    // 2) Zero-arg bind_project refuses to guess when 2 projects exist
    const ambiguous = await callJson("bind_project");
    expect(ambiguous.ok).toBe(false);
    expect(ambiguous.error?.code).toBe("PROJECT_REQUIRED");
    expect(ambiguous.error?.details?.candidates).toHaveLength(2);

    // 3) Bind a CLOSED project by partial name — auto-connects & lazily opens room
    const boundByName = await callJson("bind_project", { project: "咖啡机" });
    expect(boundByName.ok).toBe(true);
    expect(boundByName.data).toMatchObject({
      bound: true,
      project: { name: "咖啡机外观探索", projectPath: coffee.projectPath },
      autoDelivery: { active: true },
    });

    // Deliver immediately into the lazily opened closed project
    const outDir = path.join(root, "coffee-deliverables");
    await fs.mkdir(outDir, { recursive: true });
    const note = path.join(outDir, "brief.md");
    await fs.writeFile(note, "# 咖啡机方案\n\n未开窗口也能直接投递。");
    const delivered = await callJson("deliver_artifact", {
      file: note,
      task: "直绑投递",
    });
    expect(delivered.ok).toBe(true);
    expect(delivered.data?.persisted).toBe(true);

    // Verify read_workspace now exposes the auto-linked directory
    const ws = await callJson("read_workspace");
    expect(ws.ok).toBe(true);
    expect(
      (ws.data?.linkedDirectories as Array<{ path?: string }>).map(
        (d) => d.path,
      ),
    ).toContain(outDir);

    // Verify write_image places a standalone reference PNG cleanly via MCP
    const refPng = path.join(outDir, "ref-sketch.png");
    await fs.writeFile(refPng, TINY_PNG);
    const writtenImg = await callJson("write_image", {
      files: [refPng],
      sourceType: "imported",
    });
    expect(writtenImg.ok).toBe(true);
    expect(writtenImg.data?.persisted).toBe(true);

    // Verify relative path is rejected upfront with BAD_REQUEST
    const relErr = await callJson("deliver_artifact", {
      file: "relative-only.md",
      task: "直绑投递",
    });
    expect(relErr.ok).toBe(false);
    expect(relErr.error?.code).toBe("BAD_REQUEST");

    // Verify non-CoreStudio plain folder returns clean BAD_REQUEST without polluting it
    const plainDir = path.join(root, "not-a-project");
    await fs.mkdir(plainDir, { recursive: true });
    const badBind = await callJson("bind_project", { project: plainDir });
    expect(badBind.ok).toBe(false);
    expect(badBind.error?.code).toBe("BAD_REQUEST");
    expect(await fs.readdir(plainDir)).toEqual([]);

    // 4) Bind an UNINDEXED closed project by absolute path
    const boundByPath = await callJson("bind_project", {
      project: unindexed.projectPath,
    });
    expect(boundByPath.ok).toBe(true);
    expect(boundByPath.data).toMatchObject({
      bound: true,
      project: { name: "未打开的独立项目", projectPath: unindexed.projectPath },
    });

    await kernel.stop();
    stopServer = null;

    const coffeeBundle = await readProjectBundle(coffee.projectPath);
    expect(coffeeBundle.sceneJson).toContain("未开窗口也能直接投递");
  } finally {
    await client.close();
  }
});
