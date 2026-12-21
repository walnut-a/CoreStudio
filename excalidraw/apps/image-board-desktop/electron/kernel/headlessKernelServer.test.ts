import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, expect, it } from "vitest";
import { startHeadlessKernelServer } from "./headlessKernelServer";
import { runCli } from "../agent/cliRuntime";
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
