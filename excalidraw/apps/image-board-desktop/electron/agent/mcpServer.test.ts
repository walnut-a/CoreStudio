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
import { KernelClient } from "../kernel/kernelClient";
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

it("supports auto-connect board_claim, one-shot read_workspace, unified deliver, file-based write_html, env session and recoveryHint", async () => {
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
    // 1) Error includes actionable recoveryHint when calling deliver before bind/claim
    const beforeClaim = await call("deliver", {
      file: path.join(root, "missing.md"),
      task: "测试",
    });
    expect(beforeClaim.reply.ok).toBe(false);
    expect(beforeClaim.reply.error?.code).toBe("AGENT_TARGET_REQUIRED");
    expect(beforeClaim.reply.error?.recoveryHint).toContain("bind_project");

    // 2) board_claim auto-connects without needing a separate connect call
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

    // 4) deliver (batch mode) delivers 3 mixed files into one shared task frame & auto-links directory
    const outDir = path.join(root, "concept-pack");
    await fs.mkdir(outDir, { recursive: true });
    const htmlFile = path.join(outDir, "prototype.html");
    const mdFile = path.join(outDir, "spec.md");
    const pngFile = path.join(outDir, "hero.png");
    await fs.writeFile(htmlFile, "<!doctype html><html><body><h1>Demo</h1></body></html>");
    await fs.writeFile(mdFile, "# 设计说明\n\n批量交付测试。");
    await fs.writeFile(pngFile, TINY_PNG);

    const progressEvents: Array<{ progress: number; total?: number }> = [];
    const batchRes = await client.callTool(
      {
        name: "deliver",
        arguments: {
          files: [htmlFile, mdFile, pngFile],
          task: "概念方案包",
        },
      },
      undefined,
      {
        onprogress: (p) => {
          progressEvents.push({ progress: p.progress, total: p.total });
        },
      },
    );
    const batch = {
      isError: batchRes.isError,
      reply: JSON.parse(
        (batchRes.content as Array<{ text: string }>)[0].text,
      ) as {
        ok: boolean;
        data?: Record<string, unknown>;
      },
    };
    expect(batch.reply.ok).toBe(true);
    expect(progressEvents).toEqual([
      { progress: 1, total: 3 },
      { progress: 2, total: 3 },
      { progress: 3, total: 3 },
    ]);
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

  // Verify unauthenticated /mcp and /v1/agent/projects are rejected with 401
  const unauthMcp = await fetch(kernel.mcpUrl, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "initialize", params: {} }),
  });
  expect(unauthMcp.status).toBe(401);
  const unauthProjects = await fetch(`${kernel.baseUrl}/v1/agent/projects`);
  expect(unauthProjects.status).toBe(401);

  // Verify browser Origin requests on /mcp are rejected with 403 even with token
  const originMcp = await fetch(kernel.mcpUrl, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${kernel.participantIssuerToken}`,
      Origin: "http://127.0.0.1:5174",
    },
    body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "initialize", params: {} }),
  });
  expect(originMcp.status).toBe(403);

  const client = new Client({ name: "http-mcp-client", version: "1" });
  const transport = new StreamableHTTPClientTransport(new URL(kernel.mcpUrl), {
    requestInit: {
      headers: {
        Authorization: `Bearer ${kernel.participantIssuerToken}`,
      },
    },
  });
  await client.connect(transport);

  try {
    const tools = await client.listTools();
    const toolNames = tools.tools.map((t) => t.name).sort();
    expect(toolNames).toEqual([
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
    const listProjectsTool = tools.tools.find((t) => t.name === "list_projects");
    expect(listProjectsTool?.annotations).toMatchObject({
      readOnlyHint: true,
      destructiveHint: false,
      idempotentHint: true,
      openWorldHint: false,
    });
    const resources = await client.listResources();
    expect(resources.resources.map((r) => r.uri)).toEqual(
      expect.arrayContaining([
        "corestudio://projects",
        "corestudio://workspace",
      ]),
    );
    const projectsResource = await client.readResource({
      uri: "corestudio://projects",
    });
    expect(
      JSON.parse(
        (projectsResource.contents[0] as { text: string }).text,
      ).ok,
    ).toBe(true);

    const claimRes = await client.callTool({
      name: "board_claim",
      arguments: {
        stableBoardId: projectRecord.agentAccess.stableBoardId,
        pageNonce: randomUUID(),
        label: "Streamable HTTP MCP",
      },
    });
    expect(claimRes.structuredContent).toMatchObject({ ok: true });
    const claimJson = JSON.parse(
      (claimRes.content as Array<{ text: string }>)[0].text,
    );
    expect(claimJson.ok).toBe(true);

    const outDir = path.join(root, "http-mcp-out");
    await fs.mkdir(outDir, { recursive: true });
    const deck = path.join(outDir, "deck.html");
    await fs.writeFile(deck, "<!doctype html><html><body>HTTP MCP</body></html>");

    const deliveredRes = await client.callTool({
      name: "deliver",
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
  const transport = new StreamableHTTPClientTransport(new URL(kernel.mcpUrl), {
    requestInit: {
      headers: {
        Authorization: `Bearer ${kernel.participantIssuerToken}`,
      },
    },
  });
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
    const delivered = await callJson("deliver", {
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

    // Verify write_image places a standalone reference PNG cleanly via zero-copy sourcePath
    const refPng = path.join(outDir, "ref-sketch.png");
    await fs.writeFile(refPng, TINY_PNG);
    const writtenImg = await callJson("write_image", {
      files: [refPng],
      sourceType: "imported",
    });
    expect(writtenImg.ok).toBe(true);
    expect(writtenImg.data?.persisted).toBe(true);
    // Verify KernelClient.writeImage sends sourcePath with zero Base64 payload when localFileTransfer is active
    const capturedBodies: Array<Record<string, unknown>> = [];
    const spyClient = new KernelClient({
      connection: { baseUrl: kernel.baseUrl, projectToken: "" },
      fetch: async (url, init) => {
        if (url.endsWith("/v1/status")) {
          return {
            json: async () => ({
              ok: true,
              data: { ready: true, localFileTransfer: true },
            }),
          };
        }
        if (init?.body) {
          capturedBodies.push(JSON.parse(init.body));
        }
        return { json: async () => ({ ok: true, data: { persisted: true } }) };
      },
    });
    const zeroCopyRes = await spyClient.writeImage({
      files: [refPng],
      sourceType: "imported",
    });
    expect(zeroCopyRes.ok).toBe(true);
    expect(capturedBodies).toHaveLength(1);
    expect(capturedBodies[0].sourcePath).toBe(refPng);
    expect(capturedBodies[0].dataBase64).toBeUndefined();

    // Verify KernelClient.readPreview and readWorkspace send `selectionOnly: true`
    // and extract nested `reference.source.fileIds` properly.
    const capturedPreviewAndWorkspace: Array<{ url: string; body?: Record<string, unknown> }> = [];
    const spyReadClient = new KernelClient({
      connection: { baseUrl: kernel.baseUrl, projectToken: "" },
      fetch: async (url, init) => {
        const parsed = init?.body ? JSON.parse(init.body) : undefined;
        capturedPreviewAndWorkspace.push({ url, body: parsed });
        if (url.endsWith("/v1/scene/selection")) {
          return {
            json: async () => ({
              ok: true,
              data: {
                selected: true,
                reference: { source: { elementIds: ["el-1"], fileIds: ["file-1"] } },
              },
            }),
          };
        }
        if (url.endsWith("/v1/scene/image-paths")) {
          return {
            json: async () => ({ ok: true, data: { images: [{ fileId: "file-1", path: "/tmp/a.png" }] } }),
          };
        }
        if (url.endsWith("/v1/agent/linked-directories")) {
          return { json: async () => ({ ok: true, data: { directories: [] } }) };
        }
        return { json: async () => ({ ok: true, data: { ready: true } }) };
      },
    });
    const wsRes = await spyReadClient.readWorkspace("sess-1");
    expect(wsRes.ok).toBe(true);
    expect(wsRes.ok && wsRes.data.selectedImages).toEqual({
      images: [{ fileId: "file-1", path: "/tmp/a.png" }],
    });
    const imgPathCall = capturedPreviewAndWorkspace.find((c) =>
      c.url.endsWith("/v1/scene/image-paths"),
    );
    expect(imgPathCall?.body).toEqual({ selectionOnly: true });
    await spyReadClient.readPreview({ sessionRef: "sess-1" });
    const previewCall = capturedPreviewAndWorkspace.find((c) =>
      c.url.endsWith("/v1/scene/preview"),
    );
    expect(previewCall?.body).toEqual({ selectionOnly: true });

    // Verify write_markdown({ file }) routes through localArtifactLoader guards
    // (rejects disallowed extensions and parent-directory symlinks into /etc)
    const badExtFile = path.join(root, "secret.key");
    await fs.writeFile(badExtFile, "not-markdown", "utf8");
    const badExtRes = await callJson("write_markdown", { file: badExtFile });
    expect(badExtRes.ok).toBe(false);
    expect(badExtRes.error?.code).toBe("BAD_REQUEST");

    const etcLinkDir = path.join(root, "etc-link");
    await fs.symlink("/etc", etcLinkDir);
    const symlinkSensitiveRes = await callJson("write_markdown", {
      file: path.join(etcLinkDir, "hosts.txt"),
    });
    expect(symlinkSensitiveRes.ok).toBe(false);
    expect(symlinkSensitiveRes.error?.code).toBe("BAD_REQUEST");

    // Verify relative path is rejected upfront with BAD_REQUEST
    const relErr = await callJson("deliver", {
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
