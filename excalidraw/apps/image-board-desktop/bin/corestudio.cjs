#!/usr/bin/env node
"use strict";

const { runCli } = require("../dist-electron/agent/cliRuntime.js");

const args = process.argv.slice(2);
const command =
  args.length === 1 && args[0] === "mcp"
    ? require("../dist-electron/agent/mcpServer.js").runAgentMcpServer()
    : runCli(args, {
        stdout: process.stdout,
        stderr: process.stderr,
        env: process.env,
        executablePath: process.argv[1],
      });
command
  .then((exitCode) => {
    process.exitCode = exitCode ?? 0;
  })
  .catch((error) => {
    process.stderr.write(
      `${error instanceof Error ? error.message : String(error)}\n`,
    );
    process.exitCode = 1;
  });
