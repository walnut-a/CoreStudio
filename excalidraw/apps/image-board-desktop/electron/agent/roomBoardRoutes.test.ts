import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";

import { AGENT_HTTP_ROUTES } from "../../src/shared/agentBridgeTypes";
import { createLocalBridgeServer } from "./localBridgeServer";
import { createTaskGrantStore } from "./taskGrants";

const cleanupDirs: string[] = [];

afterEach(async () => {
  while (cleanupDirs.length > 0) {
    const dir = cleanupDirs.pop()!;
    await fs.rm(dir, { recursive: true, force: true });
  }
});

describe("room HTTP routes for Agent Board parity", () => {
  it("opens and serves HTML presentations with strict CSP sandbox headers and exposes linked directory routes", async () => {
    const projectDir = await fs.mkdtemp(path.join(os.tmpdir(), "cs-room-routes-"));
    cleanupDirs.push(projectDir);
    const assetName =
      "presentation-12345678-1234-4234-8234-123456789abc.html";
    await fs.mkdir(path.join(projectDir, "assets"), { recursive: true });
    await fs.writeFile(
      path.join(projectDir, "assets", assetName),
      "<!doctype html><html><body><h1>Demo</h1></body></html>",
      "utf8",
    );

    const validResumeToken = "room-resume-token-test";
    const sourceId = "11111111-2222-3333-4444-555555555555";
    const linkedSnapshot = {
      roots: [
        {
          id: "root-1",
          name: "Exports",
          linked: true,
          paused: false,
          status: "ready" as const,
          rules: {
            recursive: true,
            all: false,
            includeTypes: "",
            excludeTypes: "",
            includePaths: "",
            excludePaths: "",
          },
        },
      ],
      files: [],
      folders: [],
    };
    const collectSpy = vi.fn().mockResolvedValue({
      kind: "markdown",
      name: "notes.md",
      text: "# Hello",
    });

    const server = await createLocalBridgeServer({
      preferredPort: 0,
      allowDynamicPortFallback: true,
      enableMcpEndpoint: false,
      isAgentAccessEnabled: () => true,
      getCurrentProject: () => null,
      renderer: { request: vi.fn() },
      grants: createTaskGrantStore(),
      resolveProjectRoomPresentation: async ({ resumeToken, asset }) => {
        if (resumeToken !== validResumeToken) {
          throw Object.assign(new Error("Invalid resume token"), {
            code: "AUTH_REQUIRED",
          });
        }
        return { projectPath: projectDir, asset };
      },
      readProjectRoomLinkedDirectories: async (resumeToken) => {
        if (resumeToken !== validResumeToken) {
          throw Object.assign(new Error("Invalid resume token"), {
            code: "AUTH_REQUIRED",
          });
        }
        return linkedSnapshot;
      },
      collectProjectRoomLinkedFile: async ({ resumeToken, sourceId: id }) => {
        if (resumeToken !== validResumeToken) {
          throw Object.assign(new Error("Invalid resume token"), {
            code: "AUTH_REQUIRED",
          });
        }
        return collectSpy(id);
      },
    });

    try {
      const baseUrl = server.baseUrl;

      // 1. Open presentation requires auth & valid asset name
      const unauthOpen = await fetch(
        `${baseUrl}${AGENT_HTTP_ROUTES.roomPresentationOpen}`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ asset: assetName }),
        },
      );
      expect(unauthOpen.status).toBe(401);

      const badAsset = await fetch(
        `${baseUrl}${AGENT_HTTP_ROUTES.roomPresentationOpen}`,
        {
          method: "POST",
          headers: {
            Authorization: `Bearer ${validResumeToken}`,
            "Content-Type": "application/json",
          },
          body: JSON.stringify({ asset: "../secret.html" }),
        },
      );
      expect(badAsset.status).toBe(400);

      // 2. Valid open issues scoped ticket URL
      const openRes = await fetch(
        `${baseUrl}${AGENT_HTTP_ROUTES.roomPresentationOpen}`,
        {
          method: "POST",
          headers: {
            Authorization: `Bearer ${validResumeToken}`,
            "Content-Type": "application/json",
          },
          body: JSON.stringify({ asset: assetName }),
        },
      );
      expect(openRes.status).toBe(200);
      const openBody = (await openRes.json()) as {
        ok: boolean;
        data: { url: string };
      };
      expect(openBody.ok).toBe(true);
      expect(openBody.data.url).toContain(
        `${AGENT_HTTP_ROUTES.roomPresentationServe}?ticket=`,
      );
      expect(openBody.data.url).not.toContain(validResumeToken);

      // 3. Serve presentation HTML via O(1) stream with Content-Length & strict sandbox CSP
      const serveRes = await fetch(`${baseUrl}${openBody.data.url}`);
      expect(serveRes.status).toBe(200);
      expect(serveRes.headers.get("content-type")).toBe(
        "text/html; charset=utf-8",
      );
      expect(Number(serveRes.headers.get("content-length"))).toBeGreaterThan(0);
      expect(serveRes.headers.get("cache-control")).toBe("no-store");
      expect(serveRes.headers.get("x-content-type-options")).toBe("nosniff");
      expect(serveRes.headers.get("content-security-policy")).toContain(
        "sandbox allow-scripts",
      );
      expect(await serveRes.text()).toContain("<h1>Demo</h1>");

      // 3b. Revoking tickets on room close invalidates previously issued tickets immediately
      server.revokePresentationTickets(projectDir);
      const revokedRes = await fetch(`${baseUrl}${openBody.data.url}`);
      expect(revokedRes.status).toBe(403);

      // 4. Invalid ticket rejected
      const badTicket = await fetch(
        `${baseUrl}${AGENT_HTTP_ROUTES.roomPresentationServe}?ticket=invalid-ticket`,
      );
      expect(badTicket.status).toBe(403);

      // 5. Read linked directories
      const dirsRes = await fetch(
        `${baseUrl}${AGENT_HTTP_ROUTES.roomLinkedDirectories}`,
        {
          headers: { Authorization: `Bearer ${validResumeToken}` },
        },
      );
      expect(dirsRes.status).toBe(200);
      const dirsBody = (await dirsRes.json()) as {
        ok: boolean;
        data: typeof linkedSnapshot;
      };
      expect(dirsBody.ok).toBe(true);
      expect(dirsBody.data.roots[0]?.name).toBe("Exports");

      // 6. Collect linked file validates sourceId and succeeds on valid UUID
      const badCollect = await fetch(
        `${baseUrl}${AGENT_HTTP_ROUTES.roomLinkedFileCollect}`,
        {
          method: "POST",
          headers: {
            Authorization: `Bearer ${validResumeToken}`,
            "Content-Type": "application/json",
          },
          body: JSON.stringify({ sourceId: "not-a-uuid" }),
        },
      );
      expect(badCollect.status).toBe(400);

      const collectRes = await fetch(
        `${baseUrl}${AGENT_HTTP_ROUTES.roomLinkedFileCollect}`,
        {
          method: "POST",
          headers: {
            Authorization: `Bearer ${validResumeToken}`,
            "Content-Type": "application/json",
          },
          body: JSON.stringify({ sourceId }),
        },
      );
      expect(collectRes.status).toBe(200);
      expect(collectSpy).toHaveBeenCalledWith(sourceId);
      const collectBody = (await collectRes.json()) as {
        ok: boolean;
        data: { kind: string; name: string; text: string };
      };
      expect(collectBody.data).toEqual({
        kind: "markdown",
        name: "notes.md",
        text: "# Hello",
      });
    } finally {
      await server.close();
    }
  });
});
