import { createHash } from "node:crypto";
import fs from "node:fs/promises";
import path from "node:path";

interface IntegrationRecord {
  schemaVersion: 3;
  integrationVersion: string;
  skillPath?: string;
  managedSha256?: string;
  cliPath?: string;
  hosts?: Record<string, { skillPath: string; managedSha256: string }>;
}

const sha256 = (content: string) =>
  createHash("sha256").update(content, "utf8").digest("hex");

async function readTextIfExists(filePath: string): Promise<string | null> {
  try {
    return await fs.readFile(filePath, "utf8");
  } catch {
    return null;
  }
}

async function isSymlinkTo(linkPath: string, targetPath: string): Promise<boolean> {
  try {
    const stat = await fs.lstat(linkPath);
    if (!stat.isSymbolicLink()) return false;
    return (await fs.readlink(linkPath)) === targetPath;
  } catch {
    return false;
  }
}

export async function runIntegrationSetup(
  args: string[],
  context: { homeDir: string; resourcesPath: string; appVersion: string },
): Promise<{ ok: boolean; error?: string; data?: Record<string, unknown> }> {
  if (args.some((arg) => !/^[a-z][a-z0-9-]*$/.test(arg))) {
    return { ok: false, error: "用法：setup.sh" };
  }

  const integrationDir = path.join(context.resourcesPath, "agent-integration");
  const contract = JSON.parse(
    await fs.readFile(path.join(integrationDir, "contract.json"), "utf8"),
  ) as { integrationVersion: string; skillDirectory?: string };
  const bundledSkill = await fs.readFile(
    path.join(integrationDir, "SKILL.md"),
    "utf8",
  );
  const bundledGuide = await readTextIfExists(
    path.join(integrationDir, "USER_GUIDE.md"),
  );

  const settingsDir = path.join(
    context.homeDir,
    "Library",
    "Application Support",
    "Excalidraw Image Board",
  );
  const statePath = path.join(settingsDir, "agent-integration.json");
  let prevState: Partial<IntegrationRecord> = {};
  try {
    prevState = JSON.parse(await fs.readFile(statePath, "utf8"));
  } catch {
    prevState = {};
  }

  const sharedSkillDir = path.join(
    context.homeDir,
    contract.skillDirectory || ".agents/skills/corestudio",
  );
  const sharedSkillPath = path.join(sharedSkillDir, "SKILL.md");

  // Protect user edits to shared SKILL.md
  const existingSkill = await readTextIfExists(sharedSkillPath);
  if (existingSkill !== null && existingSkill !== bundledSkill) {
    const existingHash = sha256(existingSkill);
    if (prevState.managedSha256 && prevState.managedSha256 !== existingHash) {
      return {
        ok: false,
        error: `检测到 ${sharedSkillPath} 存在手动修改，已跳过覆盖。`,
      };
    }
    if (!prevState.managedSha256) {
      return {
        ok: false,
        error: `检测到已有未托管的 ${sharedSkillPath}，已跳过覆盖。`,
      };
    }
  }

  await fs.mkdir(sharedSkillDir, { recursive: true });
  await fs.writeFile(sharedSkillPath, bundledSkill, "utf8");
  if (bundledGuide !== null) {
    await fs.writeFile(path.join(sharedSkillDir, "USER_GUIDE.md"), bundledGuide, "utf8");
  }

  // Migrate legacy managed host SKILL.md files to symlink -> sharedSkillPath; preserve user-edited files
  const prevHosts = prevState.hosts ?? {};
  for (const [, hostInfo] of Object.entries(prevHosts)) {
    if (!hostInfo?.skillPath || !hostInfo?.managedSha256) continue;
    if (await isSymlinkTo(hostInfo.skillPath, sharedSkillPath)) continue;
    const legacyContent = await readTextIfExists(hostInfo.skillPath);
    if (legacyContent === null) continue;
    if (sha256(legacyContent) === hostInfo.managedSha256) {
      await fs.unlink(hostInfo.skillPath);
      await fs.symlink(sharedSkillPath, hostInfo.skillPath);
    }
  }

  // Install ~/.local/bin/corestudio CLI/MCP wrapper pointing to bundled app executable
  const contentsDir = path.resolve(context.resourcesPath, "..");
  const macOsDir = path.join(contentsDir, "MacOS");
  const executables = await fs.readdir(macOsDir);
  const executableName =
    executables.find((name) => name === "CoreStudio") ||
    executables.find((name) => name.startsWith("CoreStudio")) ||
    executables[0];
  if (!executableName) {
    return { ok: false, error: "未找到 CoreStudio 可执行文件。" };
  }

  const cliDir = path.join(context.homeDir, ".local", "bin");
  const cliPath = path.join(cliDir, "corestudio");
  const wrapper = [
    "#!/bin/bash",
    "set -euo pipefail",
    `APP_EXEC=${JSON.stringify(path.join(macOsDir, executableName))}`,
    `CLI_ENTRY=${JSON.stringify(path.join(context.resourcesPath, "app.asar", "bin", "corestudio.cjs"))}`,
    'exec env ELECTRON_RUN_AS_NODE=1 "$APP_EXEC" "$CLI_ENTRY" "$@"',
    "",
  ].join("\n");
  await fs.mkdir(cliDir, { recursive: true });
  await fs.writeFile(cliPath, wrapper, { mode: 0o755 });
  await fs.chmod(cliPath, 0o755);

  const nextState: IntegrationRecord = {
    schemaVersion: 3,
    integrationVersion: contract.integrationVersion,
    skillPath: sharedSkillPath,
    managedSha256: sha256(bundledSkill),
    cliPath,
  };
  await fs.mkdir(settingsDir, { recursive: true });
  await fs.writeFile(statePath, JSON.stringify(nextState, null, 2), "utf8");

  return {
    ok: true,
    data: {
      integrationVersion: contract.integrationVersion,
      appVersion: context.appVersion,
      skillPath: sharedSkillPath,
      cliPath,
    },
  };
}
