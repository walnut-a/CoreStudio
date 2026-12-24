import { ErrorCode } from "@modelcontextprotocol/sdk/types.js";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";
import { build } from "esbuild";
import { afterAll, beforeAll, expect, it } from "vitest";
import { CoreStudioKernel } from "../kernel";
import { startKernelServer } from "../server";

// Build just the Node entry next to an isolated copy of the actual CLI. Never
// depend on an existing dist-electron, desktop session, or user's settings.
const app = fileURLToPath(new URL("../../", import.meta.url));
let root: string;
beforeAll(async () => {
  root = await fs.realpath(await fs.mkdtemp(path.join(os.tmpdir(), "cs-stdio-")));
  await fs.mkdir(path.join(root, "bin"));
  for (const file of ["bin/corestudio.cjs", "package.json"]) {
    await fs.copyFile(path.join(app, file), path.join(root, file));
  }
  await build({
    entryPoints: [path.join(app, "kernel/mcp/stdio.ts")],
    outfile: path.join(root, "dist-electron/kernel/mcp/stdio.js"),
    bundle: true, platform: "node", format: "cjs", external: ["electron"],
  });
});
afterAll(async () => {
  if (root) await fs.rm(root, { recursive: true, force: true });
});

async function fixture(name: string) {
  const settingsDir = path.join(root, name);
  const sessionFilePath = path.join(settingsDir, "session.json");
  const kernel = new CoreStudioKernel({ settingsDir });
  const { projectPath, meta } = await kernel.store.createProject(path.join(root, `${name}-board`), name);
  const connect = async () => {
    const client = new Client({ name: "lifecycle-test", version: "1" });
    const transport = new StdioClientTransport({
      command: process.execPath, args: [path.join(root, "bin/corestudio.cjs"), "mcp"],
      cwd: root, stderr: "pipe",
      env: { HOME: root, CORESTUDIO_SETTINGS_DIRECTORY: settingsDir, CORESTUDIO_KERNEL_SESSION_PATH: sessionFilePath },
    });
    try {
      await client.connect(transport, { timeout: 4000 });
      const call = async (tool: string, args: Record<string, string> = {}) => {
        const result = await client.callTool({ name: tool, arguments: args }, undefined, { timeout: 3000 });
        const content = result.content as Array<{ text: string }>;
        expect(result.isError).not.toBe(true);
        return JSON.parse(content[0].text).data;
      };
      const bound = await call("bind_project", { project: projectPath });
      expect(bound.project.projectId).toBe(meta.projectId);
      return { client, call };
    } catch (error) {
      await client.close();
      throw error;
    }
  };
  return { kernel, sessionFilePath, projectPath, projectId: meta.projectId, connect };
}

it("checks a delivered batch in a fresh MCP process after the source has gone", async () => {
  const { kernel, connect, projectId } = await fixture("receipt");
  const file = path.join(root, "entry.html");
  await fs.writeFile(file, "<h1>Review</h1>");
  const args = { file, deliveryId: "review-once", task: "评审" };
  try {
    const first = await connect();
    let elementId: string;
    try {
      const placed = await first.call("deliver", args);
      elementId = placed.elementIds[0];
    } finally {
      await first.client.close();
    }
    await fs.unlink(file);
    const next = await connect();
    try {
      const receipt = await next.call("read_workspace", { deliveryId: args.deliveryId });
      expect(receipt.project.projectId).toBe(projectId);
      expect(receipt.delivery).toMatchObject({
        found: true, elementIds: [elementId], positions: [{ id: elementId, x: expect.any(Number), y: expect.any(Number) }],
      });
      expect(receipt).not.toHaveProperty("selection");
      expect(receipt).not.toHaveProperty("linkedDirectories");
      expect((await next.call("read_workspace", { deliveryId: "new" })).delivery.found).toBe(false);
      const retry = await next.client.callTool({ name: "deliver", arguments: args });
      expect(retry.structuredContent).toMatchObject({ ok: false, error: { details: {
        code: "DELIVERY_ALREADY_PLACED", elementIds: [elementId],
      } } });
      expect((await next.call("read_workspace")).scene.elementCount).toBe(2);
    } finally {
      await next.client.close();
    }
  } finally {
    await kernel.close("test-end");
  }
}, 15000);

it("runs offline, excludes a second writer and releases the durable project on exit", async () => {
  const { kernel, projectPath, connect } = await fixture("offline");
  try {
    const { client, call } = await connect();
    try {
      expect((await client.listTools()).tools).toHaveLength(11);
      await call("write_markdown", { source: "offline marker" });
      await expect(kernel.rooms.open(projectPath)).rejects.toMatchObject({ code: "CONFLICT" });
    } finally {
      await client.close();
    }
    const reopened = await kernel.rooms.open(projectPath);
    expect(reopened.data.scene.elements).toHaveLength(1);
  } finally {
    await kernel.close("test-end");
  }
}, 15000);

it("shares the live host, reports host loss without a timeout, and rebinds offline without replay", async () => {
  const { kernel, sessionFilePath, projectPath, projectId, connect } = await fixture("online");
  const server = await startKernelServer({ kernel, webDistDir: root, sessionFilePath });
  let stopped = false;
  try {
    const { client, call } = await connect();
    try {
      await call("write_markdown", { source: "online marker" });
      expect(kernel.rooms.get(projectId)?.data.scene.elements).toHaveLength(1);
      await kernel.close("app-closed");
      await server.stop();
      stopped = true;
      // Check both read and write requests, with different IDs. Neither may
      // time out or silently start a fallback kernel after host shutdown.
      await Promise.all([
        expect(client.listTools({}, { timeout: 2000 })).rejects.toMatchObject({
          code: ErrorCode.InternalError,
        }),
        expect(call("write_markdown", { source: "must not be replayed" })).rejects.toMatchObject({
          code: ErrorCode.InternalError,
          message: expect.stringContaining("结果未确认"),
        }),
      ]);
    } finally {
      await client.close();
    }
    const offline = await connect();
    try {
      expect((await offline.call("read_workspace")).project.projectId).toBe(projectId);
      await offline.call("write_markdown", { source: "after restart" });
    } finally {
      await offline.client.close();
    }
    const reader = new CoreStudioKernel({ settingsDir: path.dirname(sessionFilePath) });
    try {
      const room = await reader.rooms.open(projectPath);
      expect(room.data.scene.elements).toHaveLength(2);
    } finally {
      await reader.close("test-end");
    }
  } finally {
    if (!stopped) {
      await kernel.close("test-end");
      await server.stop();
    }
  }
}, 15000);
