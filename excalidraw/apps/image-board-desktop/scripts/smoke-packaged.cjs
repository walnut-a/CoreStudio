#!/usr/bin/env node

const childProcess = require("node:child_process");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");

const appRoot = path.resolve(__dirname, "..");
const packageJson = require(path.join(appRoot, "package.json"));
const productName = packageJson.build?.productName ?? "CoreStudio";
const SMOKE_READY_SIGNAL = "[corestudio:smoke-ready]";

const getFileMtime = (filePath, statSync = fs.statSync) =>
  statSync(filePath).mtimeMs;

const sortNewestFirst = (files, statSync = fs.statSync) =>
  [...files].sort(
    (left, right) =>
      getFileMtime(right, statSync) - getFileMtime(left, statSync),
  );

const findPackagedAppExecutable = ({
  appRoot: root = appRoot,
  platform = process.platform,
  productName: name = productName,
  existsSync = fs.existsSync,
  readdirSync = fs.readdirSync,
  statSync = fs.statSync,
} = {}) => {
  if (process.env.CORESTUDIO_APP_EXECUTABLE) {
    return path.resolve(process.env.CORESTUDIO_APP_EXECUTABLE);
  }

  if (platform !== "darwin") {
    throw new Error(
      "Packaged smoke test currently supports macOS app bundles.",
    );
  }

  const releaseDir = path.join(root, "release");
  const explicitAppPath = process.env.CORESTUDIO_APP_PATH
    ? path.resolve(process.env.CORESTUDIO_APP_PATH)
    : null;
  const candidates = explicitAppPath
    ? [explicitAppPath]
    : readdirSync(releaseDir, { withFileTypes: true })
        .filter((entry) => entry.isDirectory() && entry.name.startsWith("mac"))
        .map((entry) => path.join(releaseDir, entry.name, `${name}.app`));
  const appPath = sortNewestFirst(
    candidates.filter((candidate) => existsSync(candidate)),
    statSync,
  )[0];

  if (!appPath) {
    throw new Error(`No ${name}.app bundle found under ${releaseDir}`);
  }

  const executablePath = path.join(appPath, "Contents", "MacOS", name);
  if (!existsSync(executablePath)) {
    throw new Error(
      `Packaged app executable does not exist: ${executablePath}`,
    );
  }

  return executablePath;
};

const runPackagedSmoke = ({
  executablePath,
  runtimeMode = "qa",
  spawn = childProcess.spawn,
  setTimeout: setTimer = setTimeout,
  clearTimeout: clearTimer = clearTimeout,
  mkdtempSync = fs.mkdtempSync,
  rmSync = fs.rmSync,
  tmpdir = os.tmpdir,
  env = process.env,
  timeoutMs = 30_000,
  stdout = process.stdout,
  stderr: stderrWriter = process.stderr,
} = {}) =>
  new Promise((resolve, reject) => {
    if (!executablePath) {
      reject(new Error("Packaged app executable is required."));
      return;
    }

    const temporaryUserDataDir = mkdtempSync(
      path.join(tmpdir(), "corestudio-app-smoke-"),
    );
    let settled = false;
    let stderr = "";
    let sawReady = false;
    let stdoutTail = "";
    let child;
    try {
      const smokeEnv = {
        ...env,
        CORESTUDIO_SMOKE_TEST: "1",
        CORESTUDIO_AGENT_BRIDGE_PORT:
          runtimeMode === "production" ? "60912" : "60911",
        CORESTUDIO_AGENT_SESSION_FILE: path.join(
          temporaryUserDataDir,
          "agent-session.json",
        ),
        CORESTUDIO_SETTINGS_DIRECTORY: temporaryUserDataDir,
      };
      delete smokeEnv.CORESTUDIO_APP_NAME;
      if (runtimeMode === "qa") {
        smokeEnv.CORESTUDIO_RUNTIME_MODE = "qa";
      } else {
        delete smokeEnv.CORESTUDIO_RUNTIME_MODE;
      }
      child = spawn(
        executablePath,
        [`--user-data-dir=${temporaryUserDataDir}`],
        {
          env: smokeEnv,
          stdio: ["ignore", "pipe", "pipe"],
        },
      );
    } catch (error) {
      rmSync(temporaryUserDataDir, { recursive: true, force: true });
      reject(error);
      return;
    }
    const timeout = setTimer(() => {
      rejectOnce(
        new Error(
          `Packaged smoke timed out after ${timeoutMs}ms before renderer loaded.`,
        ),
      );
    }, timeoutMs);

    const cleanup = () => {
      clearTimer(timeout);
      rmSync(temporaryUserDataDir, { recursive: true, force: true });
    };
    const resolveOnce = () => {
      if (settled) {
        return;
      }
      settled = true;
      cleanup();
      resolve();
    };
    const rejectOnce = (error) => {
      if (settled) {
        return;
      }
      settled = true;
      child.kill();
      cleanup();
      reject(error);
    };

    child.stdout?.on("data", (chunk) => {
      const text = chunk.toString("utf8");
      stdout.write(text);
      stdoutTail += text;
      sawReady ||= stdoutTail.includes(SMOKE_READY_SIGNAL);
      stdoutTail = stdoutTail.slice(-SMOKE_READY_SIGNAL.length);
    });
    child.stderr?.on("data", (chunk) => {
      const text = chunk.toString("utf8");
      stderr += text;
      stderrWriter.write(text);
    });
    child.on("error", rejectOnce);
    child.on("close", (code, signal) => {
      if (sawReady && code === 0) {
        resolveOnce();
      } else if (!settled) {
        rejectOnce(
          new Error(
            `Packaged app failed: code=${code} signal=${signal}${
              stderr ? `\n${stderr}` : ""
            }`,
          ),
        );
      }
    });
  });

// Run the installed entry points with a temporary home, including a real stdio MCP handshake.
const runIntegrationSmoke = async ({ executablePath }) => {
  const assert = require("node:assert/strict");
  const { createHash } = require("node:crypto");
  const { Client } = require("@modelcontextprotocol/sdk/client/index.js");
  const {
    StdioClientTransport,
  } = require("@modelcontextprotocol/sdk/client/stdio.js");
  const home = fs.mkdtempSync(
    path.join(os.tmpdir(), "corestudio-integration-smoke-"),
  );
  const resources = path.resolve(path.dirname(executablePath), "../Resources");
  const env = { ...process.env, HOME: home };
  const setup = path.join(resources, "agent-integration/setup.sh");
  const cli = path.join(home, ".local/bin/corestudio");
  const skill = path.join(home, ".agents/skills/corestudio/SKILL.md");
  const contract = JSON.parse(
    fs.readFileSync(
      path.join(resources, "agent-integration/contract.json"),
      "utf8",
    ),
  );
  const run = (file, args) =>
    childProcess.execFileSync(file, args, {
      env,
      encoding: "utf8",
      timeout: 30000,
    });
  const install = () =>
    assert.equal(JSON.parse(run("/bin/bash", [setup])).ok, true);
  try {
    const legacy = (name) =>
      path.join(home, "." + name, "skills/corestudio/SKILL.md");
    const owned = "legacy managed content";
    const hosts = {};
    for (const name of ["codex", "cursor"]) {
      const file = legacy(name);
      fs.mkdirSync(path.dirname(file), { recursive: true });
      fs.writeFileSync(file, name === "codex" ? owned : "user edits");
      hosts[name] = {
        skillPath: file,
        managedSha256: createHash("sha256").update(owned).digest("hex"),
      };
    }
    const settings = path.join(
      home,
      "Library/Application Support/Excalidraw Image Board",
    );
    fs.mkdirSync(settings, { recursive: true });
    fs.writeFileSync(
      path.join(settings, "agent-integration.json"),
      JSON.stringify({ schemaVersion: 2, integrationVersion: "2.3.0", hosts }),
    );
    install();
    install();
    assert.equal(fs.readlinkSync(legacy("codex")), skill);
    assert.equal(fs.readFileSync(legacy("cursor"), "utf8"), "user edits");
    assert.equal(fs.existsSync(path.join(home, ".claude")), false);
    assert.equal(
      fs.readFileSync(skill, "utf8"),
      fs.readFileSync(
        path.join(resources, "agent-integration/SKILL.md"),
        "utf8",
      ),
    );
    assert.equal(
      JSON.parse(run(cli, ["--version", "--json"])).data.integrationVersion,
      contract.integrationVersion,
    );
    const client = new Client({ name: "local-smoke-client", version: "1" });
    try {
      await client.connect(
        new StdioClientTransport({
          command: cli,
          args: contract.mcp.args,
          env,
        }),
      );
      const { tools } = await client.listTools();
      for (const name of [
        "list_projects",
        "bind_project",
        "board_claim",
        "read_workspace",
        "deliver",
        "write_diagram",
        "write_markdown",
        "read_preview",
      ]) {
        assert.ok(
          tools.some((tool) => tool.name === name),
          name,
        );
      }
    } finally {
      await client.close();
    }
    fs.appendFileSync(skill, "\nuser change");
    const result = childProcess.spawnSync("/bin/bash", [setup], {
      encoding: "utf8",
      env,
    });
    assert.equal(result.status, 1);
    assert.ok(fs.readFileSync(skill, "utf8").endsWith("user change"));
    console.log("Packaged shared Skill migration, CLI and stdio MCP passed.");
  } finally {
    fs.rmSync(home, { recursive: true, force: true });
  }
};

const main = async () => {
  const executablePath = findPackagedAppExecutable();
  await runIntegrationSmoke({ executablePath });
  console.log(`Running packaged production smoke: ${executablePath}`);
  await runPackagedSmoke({ executablePath, runtimeMode: "production" });
  console.log("Packaged production smoke passed.");
  console.log(`Running packaged QA smoke: ${executablePath}`);
  await runPackagedSmoke({ executablePath, runtimeMode: "qa" });
  console.log("Packaged QA smoke passed.");
};

if (require.main === module) {
  main().catch((error) => {
    console.error(error instanceof Error ? error.message : String(error));
    process.exitCode = 1;
  });
}

module.exports = {
  SMOKE_READY_SIGNAL,
  findPackagedAppExecutable,
  runIntegrationSmoke,
  runPackagedSmoke,
};
