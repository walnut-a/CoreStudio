import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, expect, it } from "vitest";
import { autoLinkDeliveryDirectory } from "./autoLinkDeliveryDirectory";
import { LinkedDirectoryStore } from "../project/linkedDirectories";
import { LinkedDirectoryRuntime } from "../project/linkedDirectoryRuntime";
import { createProjectStructure } from "../projectFs";

let root: string;
let projectPath: string;
let profileDir: string;

beforeEach(async () => {
  root = await fs.realpath(
    await fs.mkdtemp(path.join(os.tmpdir(), "auto-link-delivery-")),
  );
  profileDir = path.join(root, "profile");
  const created = await createProjectStructure(root, "Delivery Project");
  projectPath = created.projectPath;
});

afterEach(async () => {
  await fs.rm(root, { recursive: true, force: true });
});

it("links external artifact directory and skips already-covered or recursive child dirs", async () => {
  const outputDir = path.join(root, "agent-outputs");
  const nestedDir = path.join(outputDir, "v2");
  await fs.mkdir(nestedDir, { recursive: true });
  const firstFile = path.join(outputDir, "demo.html");
  const secondFile = path.join(outputDir, "notes.md");
  const nestedFile = path.join(nestedDir, "draft.html");
  await fs.writeFile(firstFile, "<html><body>v1</body></html>");
  await fs.writeFile(secondFile, "# Notes");
  await fs.writeFile(nestedFile, "<html><body>v2</body></html>");

  const first = await autoLinkDeliveryDirectory({
    projectPath,
    profileDirectory: profileDir,
    sourcePath: firstFile,
  });
  expect(first).toEqual({ linked: true, directory: outputDir });

  const sameDir = await autoLinkDeliveryDirectory({
    projectPath,
    profileDirectory: profileDir,
    sourcePath: secondFile,
  });
  expect(sameDir).toEqual({
    linked: false,
    directory: outputDir,
    reason: "already-covered",
  });

  // Default link rules are recursive: true, so a subdirectory is already covered.
  const nested = await autoLinkDeliveryDirectory({
    projectPath,
    profileDirectory: profileDir,
    sourcePath: nestedFile,
  });
  expect(nested).toEqual({
    linked: false,
    directory: outputDir,
    reason: "already-covered",
  });

  const store = await LinkedDirectoryStore.open(projectPath, profileDir);
  expect(store.snapshot().roots.map((r) => r.path)).toEqual([outputDir]);
});

it("skips files inside the project directory or directly inside system temp root", async () => {
  const insideFile = path.join(projectPath, "inside.html");
  await fs.writeFile(insideFile, "<html></html>");

  const inside = await autoLinkDeliveryDirectory({
    projectPath,
    profileDirectory: profileDir,
    sourcePath: insideFile,
  });
  expect(inside.linked).toBe(false);
  expect(inside.reason).toBe("inside-project");

  const tmpFile = path.join(
    os.tmpdir(),
    `corestudio-blocked-${Date.now()}-${Math.random().toString(16).slice(2)}.html`,
  );
  await fs.writeFile(tmpFile, "<html></html>");
  try {
    const blocked = await autoLinkDeliveryDirectory({
      projectPath,
      profileDirectory: profileDir,
      sourcePath: tmpFile,
    });
    expect(blocked.linked).toBe(false);
    expect(blocked.reason).toBe("blocked-directory");
  } finally {
    await fs.rm(tmpFile, { force: true });
  }

  const store = await LinkedDirectoryStore.open(projectPath, profileDir);
  expect(store.snapshot().roots).toHaveLength(0);
});

it("updates an active LinkedDirectoryRuntime immediately when the project is open", async () => {
  const outputDir = path.join(root, "live-outputs");
  await fs.mkdir(outputDir, { recursive: true });
  const artifactFile = path.join(outputDir, "render.html");
  await fs.writeFile(artifactFile, "<html><body>live</body></html>");

  let notifiedRoots: Array<string | undefined> = [];
  const runtime = await LinkedDirectoryRuntime.open(
    projectPath,
    profileDir,
    (snapshot) => {
      notifiedRoots = snapshot.roots.map((r) => r.path);
    },
  );
  try {
    const result = await autoLinkDeliveryDirectory({
      projectPath,
      profileDirectory: profileDir,
      sourcePath: artifactFile,
    });
    expect(result).toEqual({ linked: true, directory: outputDir });
    expect(runtime.store.snapshot().roots.map((r) => r.path)).toEqual([
      outputDir,
    ]);
    expect(notifiedRoots).toEqual([outputDir]);
  } finally {
    runtime.close();
  }
});
