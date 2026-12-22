#!/usr/bin/env node
"use strict";

const fs = require("node:fs");
const path = require("node:path");
const pkg = require("../package.json");
const args = process.argv.slice(2);

function readIntegrationVersion() {
  const candidates = [
    path.resolve(__dirname, "../../agent-integration/contract.json"),
    path.resolve(__dirname, "../resources/agent-integration/contract.json"),
  ];
  for (const file of candidates) {
    try {
      const parsed = JSON.parse(fs.readFileSync(file, "utf8"));
      if (parsed && typeof parsed.integrationVersion === "string") {
        return parsed.integrationVersion;
      }
    } catch {
      // Try next candidate
    }
  }
  return pkg.version;
}

if (args.includes("--version") || args.includes("-v")) {
  const data = {
    name: "corestudio",
    version: pkg.version,
    integrationVersion: readIntegrationVersion(),
    protocol: "mcp",
    transport: ["stdio", "streamable-http"],
  };
  process.stdout.write(
    args.includes("--json")
      ? `${JSON.stringify({ ok: true, data })}\n`
      : `corestudio ${pkg.version}\n`,
  );
  process.exit(0);
}

if (args.length === 1 && args[0] === "mcp") {
  require("../dist-electron/kernel/mcp/stdio.js")
    .runMcpStdioProxy()
    .catch((error) => {
      process.stderr.write(`${error instanceof Error ? error.message : String(error)}\n`);
      process.exit(1);
    });
} else {
  process.stderr.write("Usage: corestudio mcp | corestudio --version [--json]\n");
  process.exit(1);
}
