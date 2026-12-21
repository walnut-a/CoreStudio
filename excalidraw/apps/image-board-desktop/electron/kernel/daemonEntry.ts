import os from "node:os";
import path from "node:path";
import { startHeadlessKernelServer } from "./headlessKernelServer";

async function main() {
  const settingsDirectory =
    process.env.CORESTUDIO_SETTINGS_DIR ||
    path.join(os.homedir(), ".corestudio", "kernel");
  const sessionPath =
    process.env.CORESTUDIO_AGENT_SESSION_FILE ||
    path.join(settingsDirectory, "agent-session.json");
  const portValue = Number(process.env.CORESTUDIO_KERNEL_PORT ?? "0");
  const preferredPort =
    Number.isInteger(portValue) && portValue >= 0 ? portValue : 0;
  const projectPaths = (process.env.CORESTUDIO_KERNEL_PROJECTS || "")
    .split(path.delimiter)
    .map((item) => item.trim())
    .filter(Boolean);

  const server = await startHeadlessKernelServer({
    settingsDirectory,
    sessionPath,
    preferredPort,
    projectPaths,
  });

  const shutdown = () => {
    void server.stop().finally(() => process.exit(0));
  };
  process.once("SIGINT", shutdown);
  process.once("SIGTERM", shutdown);

  process.stdout.write(
    JSON.stringify({
      ok: true,
      mode: "headless-kernel",
      baseUrl: server.baseUrl,
      mcpUrl: server.mcpUrl,
      sessionPath: server.sessionPath,
      pid: process.pid,
    }) + "\n",
  );
}

main().catch((error) => {
  process.stderr.write(
    `[corestudio-kernel] ${error instanceof Error ? error.stack || error.message : String(error)}\n`,
  );
  process.exit(1);
});
