import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { randomUUID } from "node:crypto";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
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
    expect(beforeClaim.reply.error?.recoveryHint).toContain("board_claim");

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
