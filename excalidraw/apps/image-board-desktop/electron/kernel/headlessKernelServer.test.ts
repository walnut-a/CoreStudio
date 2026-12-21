import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, expect, it } from "vitest";
import { startHeadlessKernelServer } from "./headlessKernelServer";
import { runCli } from "../agent/cliRuntime";
import { LinkedDirectoryStore } from "../project/linkedDirectories";
import { createProjectStructure, readProjectBundle } from "../projectFs";

let root: string;
let projectPath: string;
let stopServer: (() => Promise<void>) | null = null;

beforeEach(async () => {
  root = await fs.realpath(
    await fs.mkdtemp(path.join(os.tmpdir(), "headless-kernel-")),
  );
  const created = await createProjectStructure(root, "Headless Project");
  projectPath = created.projectPath;
});

afterEach(async () => {
  if (stopServer) {
    await stopServer();
    stopServer = null;
  }
  await fs.rm(root, { recursive: true, force: true });
});

it("serves CLI connect, claim and markdown write completely without Electron GUI", async () => {
  const sessionPath = path.join(root, "agent-session.json");
  const server = await startHeadlessKernelServer({
    settingsDirectory: path.join(root, "settings"),
    sessionPath,
    projectPaths: [projectPath],
  });
  stopServer = server.stop;

  const projectRecord = await server.registerProject(projectPath);
  const cli = async (args: string[], sessionRef?: string) => {
    let stdout = "";
    const code = await runCli(
      [...args, ...(sessionRef ? ["--agent-session", sessionRef] : []), "--json"],
      {
        env: { CORESTUDIO_AGENT_SESSION_FILE: sessionPath },
        stdout: {
          write: (chunk) => {
            stdout += chunk;
          },
        },
        stderr: { write: () => {} },
      },
    );
    return { code, ...JSON.parse(stdout) };
  };

  const connected = await cli(["agent", "connect", "--label", "Headless CLI"]);
  expect(connected.ok).toBe(true);
  const sessionRef = connected.data.sessionRef as string;

  const claimed = await cli(
    [
      "board",
      "claim",
      "--stable-board-id",
      projectRecord.agentAccess.stableBoardId,
      "--page-nonce",
      "00000000-0000-4000-8000-000000000099",
    ],
    sessionRef,
  );
  expect(claimed.ok).toBe(true);

  const notePath = path.join(root, "summary.md");
  await fs.writeFile(notePath, "# 无头内核验收\n\n脱离 GUI 独立落盘成功。");
  const written = await cli(
    [
      "write",
      "markdown",
      "--file",
      notePath,
      "--request-id",
      "headless-note-1",
    ],
    sessionRef,
  );
  expect(written.ok).toBe(true);

  await server.stop();
  stopServer = null;

  const bundle = await readProjectBundle(projectPath);
  const scene = JSON.parse(bundle.sceneJson) as {
    elements: Array<{
      isDeleted?: boolean;
      customData?: { markdown?: string };
    }>;
  };
  expect(
    scene.elements.some(
      (el) =>
        !el.isDeleted &&
        el.customData?.markdown?.includes("脱离 GUI 独立落盘成功"),
    ),
  ).toBe(true);
});

const TINY_PNG = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==",
  "base64",
);

it("delivers large HTML (>2 MiB) and image via local sourcePath fast-path without GUI and auto-links source directory", async () => {
  const sessionPath = path.join(root, "agent-session-delivery.json");
  const settingsDir = path.join(root, "settings-delivery");
  const server = await startHeadlessKernelServer({
    settingsDirectory: settingsDir,
    sessionPath,
    projectPaths: [projectPath],
  });
  stopServer = server.stop;

  const projectRecord = await server.registerProject(projectPath);
  const postedBodies: Array<{ url: string; rawLength: number; parsed?: Record<string, unknown> }> = [];
  const wrappedFetch: typeof fetch = async (input, init) => {
    const url = typeof input === "string" ? input : input.toString();
    if (init?.method === "POST" && typeof init.body === "string") {
      postedBodies.push({
        url,
        rawLength: init.body.length,
        parsed: JSON.parse(init.body) as Record<string, unknown>,
      });
    }
    return fetch(input, init);
  };

  const cli = async (args: string[], sessionRef?: string) => {
    let stdout = "";
    const code = await runCli(
      [...args, ...(sessionRef ? ["--agent-session", sessionRef] : []), "--json"],
      {
        env: { CORESTUDIO_AGENT_SESSION_FILE: sessionPath },
        fetch: wrappedFetch,
        stdout: {
          write: (chunk) => {
            stdout += chunk;
          },
        },
        stderr: { write: () => {} },
      },
    );
    return { code, ...JSON.parse(stdout) };
  };

  const connected = await cli(["agent", "connect", "--label", "Delivery CLI"]);
  expect(connected.ok).toBe(true);
  const sessionRef = connected.data.sessionRef as string;

  const claimed = await cli(
    [
      "board",
      "claim",
      "--stable-board-id",
      projectRecord.agentAccess.stableBoardId,
      "--page-nonce",
      "00000000-0000-4000-8000-000000000101",
    ],
    sessionRef,
  );
  expect(claimed.ok).toBe(true);

  const outputDir = path.join(root, "design-deliverables");
  await fs.mkdir(outputDir, { recursive: true });
  const largeHtmlPath = path.join(outputDir, "interactive-deck.html");
  // > 2.5 MiB HTML (exceeds legacy 2 MiB limit, exercises local fast-path)
  const filler = "<!-- design-data -->".repeat(140_000);
  await fs.writeFile(
    largeHtmlPath,
    `<!doctype html><html><body><h1>Interactive Deck</h1>${filler}</body></html>`,
  );

  const htmlDelivered = await cli(
    [
      "write",
      "artifact",
      "--file",
      largeHtmlPath,
      "--task",
      "交互方案演示",
      "--request-id",
      "headless-html-1",
    ],
    sessionRef,
  );
  expect(htmlDelivered.ok).toBe(true);
  expect(htmlDelivered.data.linkedDirectory).toBe(outputDir);
  expect(htmlDelivered.data.directoryLinked).toBe(true);

  // Confirm CLI sent only lightweight metadata + sourcePath (no >2 MiB HTTP JSON inflation)
  const htmlPost = postedBodies.find((entry) =>
    entry.url.endsWith("/v1/scene/deliver-artifact"),
  );
  expect(htmlPost).toBeDefined();
  expect(htmlPost!.rawLength).toBeLessThan(2048);
  expect(htmlPost!.parsed?.sourcePath).toBe(largeHtmlPath);
  expect(htmlPost!.parsed?.text).toBeUndefined();

  // Also deliver an image from the same folder via local fast-path
  const pngPath = path.join(outputDir, "render-01.png");
  await fs.writeFile(pngPath, TINY_PNG);
  const imageDelivered = await cli(
    [
      "write",
      "artifact",
      "--file",
      pngPath,
      "--task",
      "交互方案演示",
      "--request-id",
      "headless-png-1",
    ],
    sessionRef,
  );
  expect(imageDelivered.ok).toBe(true);
  expect(imageDelivered.data.linkedDirectory).toBe(outputDir);
  expect(imageDelivered.data.directoryLinked).toBe(false);

  const imagePosts = postedBodies.filter((entry) =>
    entry.url.endsWith("/v1/scene/deliver-artifact"),
  );
  expect(imagePosts[1].parsed?.sourcePath).toBe(pngPath);
  expect(imagePosts[1].parsed?.dataBase64).toBeUndefined();

  await server.stop();
  stopServer = null;

  // Verify persisted project bundle contains both HTML embeddable and image
  const bundle = await readProjectBundle(projectPath);
  const scene = JSON.parse(bundle.sceneJson) as {
    elements: Array<{ type: string; isDeleted?: boolean }>;
  };
  expect(scene.elements.some((el) => !el.isDeleted && el.type === "embeddable")).toBe(true);
  expect(scene.elements.some((el) => !el.isDeleted && el.type === "image")).toBe(true);
  expect(Object.keys(bundle.imageRecords)).toHaveLength(1);

  // Verify the output directory was automatically linked to the project
  const store = await LinkedDirectoryStore.open(projectPath, settingsDir);
  expect(store.snapshot().roots.map((r) => r.path)).toEqual([outputDir]);
});
