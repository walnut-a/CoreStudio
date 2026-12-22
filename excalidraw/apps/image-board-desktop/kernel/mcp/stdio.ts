import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import { CoreStudioKernel } from "../kernel";
import { createCoreStudioMcpServer } from "./server";

export interface KernelSessionFile {
  baseUrl: string;
  mcpUrl: string;
  token: string;
  pid: number;
  updatedAt: string;
}

export function defaultSettingsDir(): string {
  if (process.env.CORESTUDIO_SETTINGS_DIRECTORY) {
    return process.env.CORESTUDIO_SETTINGS_DIRECTORY;
  }
  return process.platform === "darwin"
    ? path.join(os.homedir(), "Library", "Application Support", "Excalidraw Image Board")
    : path.join(os.homedir(), ".config", "CoreStudio");
}

export function defaultKernelSessionPath(): string {
  if (process.env.CORESTUDIO_KERNEL_SESSION_PATH) {
    return process.env.CORESTUDIO_KERNEL_SESSION_PATH;
  }
  if (process.env.CORESTUDIO_AGENT_SESSION_FILE) {
    return process.env.CORESTUDIO_AGENT_SESSION_FILE;
  }
  return path.join(defaultSettingsDir(), "agent-session.json");
}

export async function readLiveKernelSession(
  sessionPath = defaultKernelSessionPath(),
): Promise<KernelSessionFile | null> {
  try {
    const raw = await fs.readFile(sessionPath, "utf8");
    const parsed = JSON.parse(raw) as Partial<KernelSessionFile>;
    if (!parsed?.baseUrl || !parsed?.mcpUrl || !parsed?.token) return null;
    const res = await fetch(`${parsed.baseUrl}/api/health`, {
      signal: AbortSignal.timeout(1200),
    });
    if (!res.ok) return null;
    return parsed as KernelSessionFile;
  } catch {
    return null;
  }
}

/**
 * Stdio <-> Streamable HTTP MCP proxy (`corestudio mcp`).
 * - When CoreStudio Desktop Kernel is running, forwards transparently to live `/mcp`.
 * - When Desktop is closed, boots an in-process pure-Node Kernel MCP server directly
 *   over stdio so MCP hosts can always connect, list all 11 tools, and inspect/deliver offline!
 */
export async function runMcpStdioProxy(
  sessionPath = defaultKernelSessionPath(),
): Promise<void> {
  const session = await readLiveKernelSession(sessionPath);
  const stdio = new StdioServerTransport();

  if (session) {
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
    return;
  }

  // Standalone pure-Node Kernel fallback (Desktop closed)
  const kernel = new CoreStudioKernel({ settingsDir: defaultSettingsDir() });
  const mcpServer = createCoreStudioMcpServer(kernel, {
    getBoardUrl: (projectId: string) =>
      `http://127.0.0.1:60909/board/${encodeURIComponent(projectId)}`,
  });
  stdio.onclose = () => {
    void kernel.close("mcp-stdio-closed");
  };
  await mcpServer.connect(stdio);
}

if (require.main === module) {
  void runMcpStdioProxy().catch((error) => {
    process.stderr.write(
      `${error instanceof Error ? error.message : String(error)}\n`,
    );
    process.exit(1);
  });
}
