import { randomUUID } from "node:crypto";
import type http from "node:http";
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/streamableHttp.js";
import { createAgentMcpServer } from "../agent/mcpServer";
import type { KernelBridgeConnection } from "./kernelClient";

const MAX_MCP_HTTP_SESSIONS = 64;
const MAX_PENDING_MCP_INITS = 16;

const isLoopbackHost = (
  hostHeader: string | undefined,
  localPort?: number,
) => {
  if (typeof hostHeader !== "string" || !hostHeader.trim()) return false;
  const host = hostHeader.trim().toLowerCase();
  if (localPort) {
    return (
      host === `127.0.0.1:${localPort}` ||
      host === `localhost:${localPort}` ||
      host === `[::1]:${localPort}`
    );
  }
  return (
    host === "127.0.0.1" ||
    host.startsWith("127.0.0.1:") ||
    host === "localhost" ||
    host.startsWith("localhost:") ||
    host === "[::1]" ||
    host.startsWith("[::1]:")
  );
};

export interface McpHttpEndpointHandle {
  handleRequest: (
    request: http.IncomingMessage,
    response: http.ServerResponse,
  ) => Promise<void>;
  close: () => Promise<void>;
}

// Mounts an in-process MCP Streamable HTTP endpoint (`/mcp`) directly on
// SyncKernel's localhost HTTP server so modern MCP clients can connect with a
// single local URL without spawning a stdio wrapper process.
export function createMcpHttpEndpoint(
  getConnection: () => KernelBridgeConnection,
): McpHttpEndpointHandle {
  const sessions = new Map<
    string,
    { server: McpServer; transport: StreamableHTTPServerTransport }
  >();
  let pendingInitializations = 0;

  const evictOldestSessionIfFull = () => {
    while (sessions.size >= MAX_MCP_HTTP_SESSIONS) {
      const oldestKey = sessions.keys().next().value;
      if (!oldestKey) break;
      const oldest = sessions.get(oldestKey);
      sessions.delete(oldestKey);
      void oldest?.transport.close().catch(() => {});
      void oldest?.server.close().catch(() => {});
    }
  };

  const handleRequest = async (
    request: http.IncomingMessage,
    response: http.ServerResponse,
  ) => {
    if (!isLoopbackHost(request.headers.host, request.socket?.localPort)) {
      response.statusCode = 403;
      response.setHeader("Content-Type", "application/json; charset=utf-8");
      response.end(
        JSON.stringify({
          jsonrpc: "2.0",
          error: { code: -32000, message: "Forbidden host header" },
          id: null,
        }),
      );
      return;
    }

    const sessionIdHeader = request.headers["mcp-session-id"];
    const sessionId = Array.isArray(sessionIdHeader)
      ? sessionIdHeader[0]
      : sessionIdHeader;

    if (sessionId) {
      const existing = sessions.get(sessionId);
      if (!existing) {
        response.statusCode = 404;
        response.setHeader("Content-Type", "application/json; charset=utf-8");
        response.end(
          JSON.stringify({
            jsonrpc: "2.0",
            error: {
              code: -32001,
              message:
                "MCP session not found or expired (CoreStudio may have restarted). Send a fresh initialize request to reconnect.",
            },
            id: null,
          }),
        );
        return;
      }
      // Refresh LRU recency on active traffic.
      sessions.delete(sessionId);
      sessions.set(sessionId, existing);
      await existing.transport.handleRequest(request, response);
      return;
    }

    if (request.method !== "POST") {
      response.statusCode = 400;
      response.setHeader("Content-Type", "application/json; charset=utf-8");
      response.end(
        JSON.stringify({
          jsonrpc: "2.0",
          error: {
            code: -32000,
            message: "Missing mcp-session-id header for non-initialization request.",
          },
          id: null,
        }),
      );
      return;
    }

    if (pendingInitializations >= MAX_PENDING_MCP_INITS) {
      response.statusCode = 429;
      response.setHeader("Content-Type", "application/json; charset=utf-8");
      response.end(
        JSON.stringify({
          jsonrpc: "2.0",
          error: {
            code: -32000,
            message: "Too many concurrent MCP session initializations.",
          },
          id: null,
        }),
      );
      return;
    }

    pendingInitializations += 1;
    let initialized = false;
    const mcpServer = createAgentMcpServer({
      connection: getConnection(),
    });
    const transport = new StreamableHTTPServerTransport({
      sessionIdGenerator: () => randomUUID(),
      onsessioninitialized: (sid) => {
        // Evict oldest idle session only AFTER initialize succeeds.
        evictOldestSessionIfFull();
        initialized = true;
        sessions.set(sid, { server: mcpServer, transport });
      },
    });
    transport.onclose = () => {
      if (transport.sessionId) {
        sessions.delete(transport.sessionId);
      }
    };
    try {
      await mcpServer.connect(transport);
      await transport.handleRequest(request, response);
    } finally {
      pendingInitializations -= 1;
      if (!initialized) {
        await transport.close().catch(() => {});
        await mcpServer.close().catch(() => {});
      }
    }
  };

  const close = async () => {
    const entries = [...sessions.values()];
    sessions.clear();
    await Promise.all(
      entries.map(async ({ server, transport }) => {
        await transport.close().catch(() => {});
        await server.close().catch(() => {});
      }),
    );
  };

  return { handleRequest, close };
}
