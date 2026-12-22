import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";

export interface KernelSessionFile {
  baseUrl: string;
  mcpUrl: string;
  token: string;
  pid: number;
  updatedAt: string;
}

export function defaultKernelSessionPath(): string {
  if (process.env.CORESTUDIO_KERNEL_SESSION_PATH) {
    return process.env.CORESTUDIO_KERNEL_SESSION_PATH;
  }
  const base =
    process.platform === "darwin"
      ? path.join(os.homedir(), "Library", "Application Support", "CoreStudio")
      : path.join(os.homedir(), ".config", "CoreStudio");
  return path.join(base, "kernel-session.json");
}

export async function readKernelSession(
  sessionPath = defaultKernelSessionPath(),
): Promise<KernelSessionFile> {
  const raw = await fs.readFile(sessionPath, "utf8");
  const parsed = JSON.parse(raw) as KernelSessionFile;
  if (!parsed?.mcpUrl || !parsed?.token) {
    throw new Error("Invalid CoreStudio kernel-session.json. Restart CoreStudio and retry.");
  }
  return parsed;
}

/**
 * Ultra-thin stdio <-> Streamable HTTP MCP proxy (`corestudio mcp`).
 * Zero duplicated tool logic: every JSON-RPC message forwards straight to the live Kernel `/mcp`.
 */
export async function runMcpStdioProxy(
  sessionPath = defaultKernelSessionPath(),
): Promise<void> {
  const session = await readKernelSession(sessionPath);
  const stdio = new StdioServerTransport();
  const http = new StreamableHTTPClientTransport(new URL(session.mcpUrl), {
    requestInit: {
      headers: {
        Authorization: `Bearer ${session.token}`,
      },
    },
  });

  stdio.onmessage = (msg) => {
    void http.send(msg).catch((error) => {
      process.stderr.write(
        `[corestudio-mcp] forward failed: ${error instanceof Error ? error.message : String(error)}\n`,
      );
    });
  };
  http.onmessage = (msg) => {
    void stdio.send(msg).catch(() => {});
  };
  stdio.onclose = () => {
    void http.close().catch(() => {});
  };
  http.onclose = () => {
    void stdio.close().catch(() => {});
  };

  await http.start();
  await stdio.start();
}

if (require.main === module) {
  void runMcpStdioProxy().catch((error) => {
    process.stderr.write(
      `${error instanceof Error ? error.message : String(error)}\n`,
    );
    process.exit(1);
  });
}
