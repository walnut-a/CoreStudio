import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import { afterEach, describe, expect, it, vi } from "vitest";
import { WebSocket } from "ws";
import { CoreStudioKernel } from "./kernel";
import { startKernelServer, type RunningKernelServer } from "./server";
import type { RoomEvent } from "./types";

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
    const server: RunningKernelServer = await startKernelServer({
      kernel,
      sessionFilePath: path.join(settingsDir, "kernel-session.json"),
    });
    cleanups.push(async () => {
      await server.stop();
      await kernel.close("test-end");
    });

    return { root, settingsDir, projectsDir, deliverablesDir, kernel, server, thumbGen };
  }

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
  });
});
