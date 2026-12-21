import { execFile } from "node:child_process";
import { createHash, randomUUID } from "node:crypto";
import { constants } from "node:fs";
import {
  access,
  lstat,
  mkdir,
  readFile,
  readlink,
  rename,
  rm,
  symlink,
  writeFile,
} from "node:fs/promises";
import { dirname, join } from "node:path";
import { promisify } from "node:util";
import lockfile from "proper-lockfile";
import contract from "../resources/agent-integration/contract.json";
import type {
  AgentIntegrationInstallResult,
  AgentIntegrationStatus,
} from "../src/shared/desktopBridgeTypes";

type Context = {
  homeDir: string;
  resourcesPath: string;
  settingsDirectory: string;
  appVersion: string;
};
type Receipt = {
  integrationVersion?: string;
  skillSha256?: string;
  cliSha256?: string;
  hosts?: Record<string, { skillPath: string; managedSha256: string }>;
};
const digest = (text: string) =>
  createHash("sha256").update(text).digest("hex");
const pathsFor = ({ homeDir, settingsDirectory, resourcesPath }: Context) => ({
  skill: join(homeDir, contract.skillDirectory, "SKILL.md"),
  cli: join(homeDir, ".local/bin/corestudio"),
  receipt: join(settingsDirectory, "agent-integration.json"),
  source: join(resourcesPath, "agent-integration", "SKILL.md"),
});
async function optional<T>(operation: Promise<T>): Promise<T | null> {
  try {
    return await operation;
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return null;
    throw error;
  }
}
async function receiptAt(path: string): Promise<Receipt> {
  const data = await optional(readFile(path, "utf8"));
  return data ? JSON.parse(data) : {};
}
async function atomic(
  path: string,
  action: (temporary: string) => Promise<void>,
) {
  await mkdir(dirname(path), { recursive: true });
  const temporary = path + ".tmp-" + randomUUID();
  try {
    await action(temporary);
    await rename(temporary, path);
  } finally {
    await rm(temporary, { force: true });
  }
}
// Only previously managed installations get aliases. New installs use one path.
const oldDirectories = [
  ".codex/skills",
  ".cursor/skills",
  ".claude/skills",
  ".workbuddy-ai/skills",
  ".qwenworkcn/skills",
  "Library/Application Support/DoubaoWork/Default/.doubaowork/agent_mode/workspace/.user_skills",
];
async function migrateAliases(
  context: Context,
  receipt: Receipt,
  remove: boolean,
) {
  const { skill } = pathsFor(context);
  const warnings: string[] = [];
  for (const directory of oldDirectories) {
    const path = join(context.homeDir, directory, "corestudio/SKILL.md");
    const stat = await optional(lstat(path));
    if (!stat) continue;
    if (stat.isSymbolicLink()) {
      if (remove && (await readlink(path)) === skill) await rm(path);
      continue;
    }
    if (remove || !stat.isFile()) continue;
    const entry = Object.values(receipt.hosts ?? {}).find(
      (record) => record.skillPath === path,
    );
    let expected = entry?.managedSha256;
    if (!expected && directory === ".codex/skills") {
      const legacy = await optional(
        readFile(
          join(context.homeDir, ".codex/corestudio-integration.json"),
          "utf8",
        ),
      );
      if (legacy) {
        const info = JSON.parse(legacy);
        if (info.skillPath === path && info.cliPath === pathsFor(context).cli) {
          // Known managed 1.x Skill, before per-file hashes were recorded.
          expected =
            "ce8dd9be2df519030c57651f9105e06e7295c3e5467118bc4e9feb0ab1c4f45a";
        }
      }
    }
    if (!expected) continue;
    if (expected !== digest(await readFile(path, "utf8"))) {
      warnings.push(path);
      continue;
    }
    await atomic(path, (temp) => symlink(skill, temp));
  }
  return warnings;
}
export const buildMcpClientConfig = (
  cliPath: string,
  options: { mcpUrl?: string } = {},
) => ({
  mcpServers: {
    corestudio: options.mcpUrl
      ? { url: options.mcpUrl }
      : { command: cliPath, args: [...contract.mcp.args] },
  },
});

export async function inspectAgentIntegration(
  context: Context,
): Promise<AgentIntegrationStatus> {
  const { skill, cli, receipt } = pathsFor(context);
  const installed = await receiptAt(receipt);
  const [skillText, cliText, executable] = await Promise.all([
    optional(readFile(skill, "utf8")),
    optional(readFile(cli, "utf8")),
    access(cli, constants.X_OK).then(
      () => true,
      () => false,
    ),
  ]);
  const matches = !!skillText && digest(skillText) === installed.skillSha256;
  const cliReady =
    !!cliText && executable && digest(cliText) === installed.cliSha256;
  const current = installed.integrationVersion === contract.integrationVersion;
  const ready = matches && cliReady && current;
  return {
    state: ready
      ? "ready"
      : !current && installed.integrationVersion
      ? "update"
      : !installed.skillSha256 && !skillText
      ? "install"
      : "repair",
    skillPath: skill,
    canRemove: matches,
    appVersion: context.appVersion,
    integrationVersion: contract.integrationVersion,
    guideUrl: "https://getcorestudio.com/zh/integrations/",
    detectedAt: new Date().toISOString(),
    checks: [
      {
        id: "cli",
        executablePath: cli,
        status: cliReady ? "ready" : cliText ? "outdated" : "missing",
      },
      {
        id: "skill",
        status: matches ? "ready" : skillText ? "broken" : "missing",
      },
      {
        id: "compatibility",
        status: ready
          ? "ready"
          : installed.integrationVersion
          ? "outdated"
          : "missing",
        installedIntegrationVersion: installed.integrationVersion ?? null,
      },
    ],
  };
}
async function change(
  context: Context,
  remove: boolean,
): Promise<AgentIntegrationInstallResult> {
  const { skill, cli, source, receipt } = pathsFor(context);
  try {
    const dir = dirname(skill);
    await mkdir(dir, { recursive: true });
    const release = await lockfile.lock(dir, {
      retries: { retries: 5, minTimeout: 100 },
    });
    try {
      const installed = await receiptAt(receipt);
      const bundled = await readFile(source, "utf8");
      const previous = await optional(readFile(skill, "utf8"));
      if (
        previous !== null &&
        digest(previous) !== installed.skillSha256 &&
        previous !== bundled
      ) {
        throw new Error(`检测到自定义 Skill，已保留：${skill}`);
      }
      if (remove) {
        if (!installed.skillSha256)
          throw new Error("未找到通用 Skill 安装记录。");
        await migrateAliases(context, installed, true);
        await rm(skill, { force: true });
        await atomic(receipt, (tmp) =>
          writeFile(tmp, JSON.stringify({ cliSha256: installed.cliSha256 }), {
            mode: 0o600,
          }),
        );
        return { ok: true, output: "已移除通用 Skill。", warning: null };
      }
      const contents = dirname(context.resourcesPath);
      const { stdout } = await promisify(execFile)("/usr/libexec/PlistBuddy", [
        "-c",
        "Print :CFBundleExecutable",
        join(contents, "Info.plist"),
      ]);
      const executable = join(contents, "MacOS", stdout.trim());
      const entry = join(
        context.resourcesPath,
        "app.asar",
        "bin",
        "corestudio.cjs",
      );
      await access(executable, constants.X_OK);
      const quote = (value: string) =>
        "'" + value.replaceAll("'", "'\\''") + "'";
      const wrapper = `#!/bin/sh\nELECTRON_RUN_AS_NODE=1 exec ${quote(
        executable,
      )} ${quote(entry)} "$@"\n`;
      const existingCli = await optional(readFile(cli, "utf8"));
      if (
        existingCli !== null &&
        existingCli !== wrapper &&
        digest(existingCli) !== installed.cliSha256 &&
        !/^#!\/bin\/sh\nELECTRON_RUN_AS_NODE=1 exec "[^"\n]+\/Contents\/MacOS\/[^"\n]+" "[^"\n]+\/Contents\/Resources\/app\.asar\/bin\/corestudio\.cjs" "\$@"\n$/.test(
          existingCli,
        )
      ) {
        throw new Error(`检测到自定义 CLI，已保留：${cli}`);
      }
      await promisify(execFile)(executable, [entry, "--version", "--json"], {
        env: { ...process.env, ELECTRON_RUN_AS_NODE: "1" },
        timeout: 15000,
      });
      await atomic(cli, (tmp) => writeFile(tmp, wrapper, { mode: 0o755 }));
      await atomic(skill, (tmp) => writeFile(tmp, bundled, { mode: 0o644 }));
      const warnings = await migrateAliases(context, installed, false);
      const result = {
        schemaVersion: contract.schemaVersion,
        integrationVersion: contract.integrationVersion,
        skillSha256: digest(bundled),
        cliSha256: digest(wrapper),
      };
      await atomic(receipt, (tmp) =>
        writeFile(tmp, JSON.stringify(result, null, 2) + "\n", { mode: 0o600 }),
      );
      return {
        ok: true,
        output: `Skill：${skill}\nCLI：${cli}\nMCP：${cli} mcp`,
        warning: warnings.length
          ? "已保留自定义文件：" + warnings.join("、")
          : null,
      };
    } finally {
      await release();
    }
  } catch (error) {
    return {
      ok: false,
      error: "Agent 集成操作失败。",
      details: error instanceof Error ? error.message : String(error),
    };
  }
}
export const installAgentIntegration = (context: Context) =>
  change(context, false);
export const removeAgentIntegration = (context: Context) =>
  change(context, true);
