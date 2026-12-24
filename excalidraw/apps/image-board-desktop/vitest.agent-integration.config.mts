import path from "node:path";
import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";
import upstreamWorkspaceConfig from "../../vitest.config.mts";

// Pure-Node Kernel + Generation + MCP integration suites (no DOM/canvas mock overhead).
export default defineConfig({
  ...upstreamWorkspaceConfig,
  root: path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../.."),
  test: {
    name: "agent-node-integration",
    environment: "node",
    include: [
      "apps/image-board-desktop/kernel/kernel.test.ts",
      "apps/image-board-desktop/kernel/workspace.test.ts",
      "apps/image-board-desktop/kernel/workspaceFlow.test.ts",
      "apps/image-board-desktop/kernel/mcp/stdio.integration.ts",
      "apps/image-board-desktop/kernel/generation/engine.test.ts",
    ],
    maxWorkers: 1,
    testTimeout: 15_000,
  },
});
