import { FavoriteDirectories } from "./favoriteDirectories";
import { createHash, createHmac, randomBytes, randomUUID, timingSafeEqual } from "node:crypto";
import fsSync from "node:fs";
import fs from "node:fs/promises";
import http, { type IncomingMessage, type ServerResponse } from "node:http";
import path from "node:path";
import { pipeline } from "node:stream/promises";
import { StreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/streamableHttp.js";
import { WebSocketServer, type WebSocket } from "ws";
import {
  MAX_HTML_BYTES,
  MAX_IMAGE_BYTES,
  MAX_MARKDOWN_BYTES,
  openRegularFileNoFollow,
  readHandleBounded,
  resolveInsideRoot,
  writeJsonAtomic,
} from "./fsSafe";
import { workspaceRequest } from "./workspaceRoutes";
import { readLinkedMetadata } from "./linkedMetadata";
import { BoardRoom } from "./workspace";
import { cardOf } from "./cards";
import { presentationOrigin, previewOrigin } from "./presentationOrigin";
import { PREVIEW_PREFIX_BYTES, withPreviewStorage, presentationHeaders, embeddedScript, exitScript } from "@corestudio/artifact-engine/server";
import type { StartGenerationInput } from "./generation/engine";
import { PROVIDER_IDS } from "./generation/providerCatalog";
import type { CustomProviderModel, ProviderId } from "./generation/providerTypes";
import type { ProjectRoom } from "./roomHub";
import { DOCUMENT_PATCH, MAX_PATCH_JSON_BYTES, MAX_PATCH_TEXT_BYTES } from "../sceneDocuments";
import { decodeDocumentPatch } from "./sceneDocuments";
import { sendThumbnails } from "./thumbnailBatch";
import { localResourcePath, mapHtmlResources, mapStyleUrls, MAX_DOCUMENT_REWRITE, MAX_STYLE_BYTES, MAX_FONT_BYTES, STYLE_MIME_BY_EXT } from "./documentResources";
import { BundleClipboard, resolveBundleResource } from "./documentBundle";
import { type ScenePatch, validElements } from "./scenePatch";
import type { CoreStudioKernel } from "./kernel";
import { createCoreStudioMcpServer } from "./mcp/server";
import {
  kernelError,
  type AssetRendition,
  type ClientViewportState,
  type KernelError,
  type RoomEvent,
} from "./types";

const MAX_JSON_BODY_BYTES = 16 * 1024 * 1024;
const MAX_MCP_SESSIONS = 32;

const STATIC_MIME: Record<string, string> = {
  ".html": "text/html; charset=utf-8",
  ".js": "application/javascript; charset=utf-8",
  ".mjs": "application/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".webp": "image/webp",
  ".woff2": "font/woff2",
  ".json": "application/json; charset=utf-8",
};

export interface KernelServerOptions {
  kernel: CoreStudioKernel;
  port?: number;
  kernelToken?: string;
  sessionFilePath?: string;
  /** Optional built SPA directory so Embedded Agent Board loads directly from `/board/:projectId`. */
  webDistDir?: string;
}

export interface RunningKernelServer {
  port: number;
  baseUrl: string;
  mcpUrl: string;
  kernelToken: string;
  getBoardUrl: (projectId: string) => string;
  getBoardToken: (projectId: string) => string;
  stop: () => Promise<void>;
}

function safeTokenEqual(provided: string, expected: string): boolean {
  const a = Buffer.from(provided, "utf8");
  const b = Buffer.from(expected, "utf8");
  if (a.length !== b.length) return false;
  return timingSafeEqual(a, b);
}

function applyApiCors(req: IncomingMessage, res: ServerResponse, pathname: string): void {
  const origin = req.headers.origin;
  if (!origin) return;
  const allowed =
    origin === "null" ||
    /^http:\/\/(127\.0\.0\.1|localhost)(:\d+)?$/.test(origin);
  if (!allowed) return;
  res.setHeader("Access-Control-Allow-Origin", origin);
  res.setHeader("Vary", "Origin");
  res.setHeader(
    "Access-Control-Allow-Headers",
    "Authorization, Content-Type, If-None-Match, X-File-Name",
  );
  // Cache only the browser's permission to send a cross-origin asset GET.
  // The asset handler still authenticates each request against the live room.
  const assetRead = req.method === "OPTIONS" && req.headers["access-control-request-method"] === "GET" &&
    /^\/api\/projects\/[^/]+\/(?:assets\/[^/]+|thumbnails)$/.test(pathname);
  if (assetRead) res.setHeader("Access-Control-Max-Age", "600");
  res.setHeader("Access-Control-Allow-Methods", assetRead ? "GET" : "GET, POST, PUT, DELETE, OPTIONS");
  res.setHeader(
    "Access-Control-Expose-Headers",
    "ETag, X-CoreStudio-Rendition, X-CoreStudio-Width, X-CoreStudio-Height",
  );
}

function sendJson(res: ServerResponse, status: number, payload: unknown): void {
  const body = JSON.stringify(payload);
  res.writeHead(status, {
    "Content-Type": "application/json; charset=utf-8",
    "Content-Length": Buffer.byteLength(body),
    "Cache-Control": "no-store",
  });
  res.end(body);
}

function sendError(res: ServerResponse, error: unknown): void {
  const err = error as Partial<KernelError>;
  const status = typeof err?.statusCode === "number" ? err.statusCode : 500;
  const code = typeof err?.code === "string" ? err.code : "INTERNAL_ERROR";
  const message = error instanceof Error ? error.message : String(error);
  sendJson(res, status, {
    ok: false,
    error: { code, message, ...(err?.details ? { details: err.details } : {}) },
  });
}

async function readBodyBuffer(req: IncomingMessage, maxBytes: number): Promise<Buffer> {
  const chunks: Buffer[] = [];
  let total = 0;
  for await (const chunk of req) {
    const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
    total += buf.length;
    if (total > maxBytes) {
      throw kernelError("PAYLOAD_TOO_LARGE", `Request body exceeds ${maxBytes} bytes.`);
    }
    chunks.push(buf);
  }
  return chunks.length === 1 ? chunks[0] : Buffer.concat(chunks, total);
}

async function readJsonBody<T = Record<string, unknown>>(req: IncomingMessage, limit = MAX_JSON_BODY_BYTES): Promise<T> {
  const buf = await readBodyBuffer(req, limit);
  if (buf.length === 0) return {} as T;
  try {
    return JSON.parse(buf.toString("utf8")) as T;
  } catch {
    throw kernelError("BAD_REQUEST", "Invalid JSON body.");
  }
}

// Sandboxed frames cannot bubble key events to their host. Append the exit
// gesture to the preview stream only, leaving the original HTML untouched.
async function serveHtml(res: ServerResponse, handle: fs.FileHandle, preview: boolean, resourceUrl?: (src: string) => string, canvas = false, isolated = false) {
  const useStorageShim = preview && !isolated;
  res.writeHead(200, {
    "Content-Type": "text/html; charset=utf-8",
    ...(isolated ? presentationHeaders : { "Content-Security-Policy": "sandbox allow-scripts allow-forms allow-popups" }),
    "Referrer-Policy": "no-referrer",
    "X-Content-Type-Options": "nosniff",
    "Cache-Control": "no-store",
  });
  try {
    if (resourceUrl) {
      // Only small illustrated previews need HTML parsing. Keep large presentations streaming.
      const bytes = await readHandleBounded(handle, MAX_DOCUMENT_REWRITE, "HTML preview");
      let output = bytes;
      try {
        output = Buffer.from(mapHtmlResources(new TextDecoder("utf-8", { fatal: true }).decode(bytes), resourceUrl));
      } catch { /* Preserve the original bytes on unsupported input. */ }
      res.write(useStorageShim ? withPreviewStorage(output) : output);
    } else {
      if (useStorageShim) {
        // Reading without an explicit position advances the same open file
        // descriptor. Stream the remainder from there, even for large demos.
        const first = Buffer.allocUnsafe(PREVIEW_PREFIX_BYTES);
        const { bytesRead } = await handle.read(first, 0, first.length, null);
        res.write(withPreviewStorage(first.subarray(0, bytesRead)));
      }
      await pipeline(handle.createReadStream(), res, { end: false });
    }
    res.end(preview && canvas ? embeddedScript : preview ? exitScript : "");
  } finally {
    await handle.close().catch(() => {});
  }
}

export async function startKernelServer(
  options: KernelServerOptions,
): Promise<RunningKernelServer> {
  const { kernel } = options;
  const favorites = new FavoriteDirectories(kernel.settingsDir);
  const clipboard = new BundleClipboard();
  const kernelToken = options.kernelToken ?? randomBytes(32).toString("hex");
  const boardTokenSalt = randomBytes(16).toString("hex");
  const getBoardToken = (projectId: string) =>
    createHash("sha256")
      .update(`${boardTokenSalt}\0${projectId}\0${kernel.room(projectId)?.roomId}`)
      .digest("hex");

  let boundPort = options.port ?? 0;
  const getBaseUrl = () => `http://127.0.0.1:${boundPort}`;
  const uploads = new WeakMap<ProjectRoom, Set<string>>();
  const previewTicket = (projectId: string, pathname: string, shared = false, origin = "") =>
    origin ? createHmac("sha256", boardTokenSalt)
      .update(JSON.stringify(["view", getBoardToken(projectId), pathname, shared, origin])).digest("hex")
    : createHmac("sha256", shared ? kernelToken : getBoardToken(projectId))
      .update(shared ? getBoardToken(projectId) + "/" + pathname : pathname).digest("hex");
  const documentResourceUrl = (projectId: string, base: string, shared = false, origin = "") => (relative: string) => {
    const route = STYLE_MIME_BY_EXT[path.extname(relative).toLowerCase()] ? "resources" : "images";
    const resourcePath = `${base}/${route}/${encodeURIComponent(relative)}`;
    return `${origin || getBaseUrl()}${resourcePath}?view=${previewTicket(projectId, resourcePath, shared, origin)}`;
  };
  const getBoardUrl = (projectId: string) =>
    `${getBaseUrl()}/board/${encodeURIComponent(projectId)}?token=${getBoardToken(projectId)}`;

  function notifyLinked(room: ProjectRoom) {
    if (room instanceof BoardRoom) kernel.workspaces.get(room.workspaceId).notifyLinked();
    else room.emit({ type: "linked.updated", projectId: room.projectId });
  }

  function snapshot(room: ProjectRoom, desktop: boolean) {
    const { imageRecords: _, layout, intake, agentAccess, ...meta } = room.data.meta;
    return {
      projectId: room.projectId, roomId: room.roomId,
      ...(desktop && { activity: room.activity.snapshot }),
      ...(desktop && (room.library
        ? { projectPath: path.join(room.projectPath, "boards", room.projectId), workspacePath: room.projectPath,
            workspaceName: kernel.workspaces.get(String(meta.workspaceId)).name }
        : { projectPath: room.projectPath })),
      readOnlyReason: room.data.readOnlyReason,
      meta: { ...meta, agentAccess: { enabled: agentAccess?.enabled !== false } }, scene: room.data.scene, imageRecords: room.data.imageRecords, seq: room.seq,
      boardUrl: desktop ? getBoardUrl(room.projectId) : undefined,
    };
  }

  // Active Streamable HTTP MCP sessions (LRU bounded)
  const mcpSessions = new Map<
    string,
    {
      transport: StreamableHTTPServerTransport;
      close: () => Promise<void>;
    }
  >();

  const isValidLoopbackHost = (req: IncomingMessage): boolean => {
    const host = req.headers.host;
    if (!host) return false;
    return host === `127.0.0.1:${boundPort}` || host === `localhost:${boundPort}`;
  };

  const extractToken = (req: IncomingMessage, url: URL): string => {
    const auth = req.headers.authorization;
    if (auth && auth.startsWith("Bearer ")) {
      return auth.slice("Bearer ".length).trim();
    }
    return url.searchParams.get("token") ?? "";
  };

  const authorize = (
    req: IncomingMessage,
    url: URL,
    scopedProjectId?: string,
  ): { isDesktop: boolean } => {
    const token = extractToken(req, url);
    if (!token) {
      throw kernelError("UNAUTHORIZED", "Missing Bearer authentication token.");
    }
    if (safeTokenEqual(token, kernelToken)) {
      return { isDesktop: true };
    }
    if (scopedProjectId && (safeTokenEqual(token, getBoardToken(scopedProjectId)) || kernel.sessions.find(token,scopedProjectId))) {
      return { isDesktop: false };
    }
    throw kernelError("UNAUTHORIZED", "Invalid authentication token.");
  };

  const handleMcpRequest = async (req: IncomingMessage, res: ServerResponse) => {
    if (req.headers.origin) {
      throw kernelError("FORBIDDEN", "Browser Origin requests are not allowed on /mcp.");
    }
    const auth = req.headers.authorization ?? "";
    if (!auth.startsWith("Bearer ") || !safeTokenEqual(auth.slice(7).trim(), kernelToken)) {
      throw kernelError("UNAUTHORIZED", "MCP endpoint requires Bearer kernel token.");
    }

    const sessionId =
      typeof req.headers["mcp-session-id"] === "string"
        ? req.headers["mcp-session-id"]
        : undefined;

    if (sessionId) {
      const existing = mcpSessions.get(sessionId);
      if (!existing) {
        sendJson(res, 404, {
          jsonrpc: "2.0",
          error: {
            code: -32001,
            message: "Unknown or expired MCP session. Re-initialize to connect.",
          },
          id: null,
        });
        return;
      }
      // Refresh LRU recency
      mcpSessions.delete(sessionId);
      mcpSessions.set(sessionId, existing);
      const parsedBody =
        req.method === "POST" ? await readJsonBody(req) : undefined;
      await existing.transport.handleRequest(req, res, parsedBody);
      if (req.method === "DELETE") {
        mcpSessions.delete(sessionId);
      }
      return;
    }

    if (req.method !== "POST") {
      throw kernelError("BAD_REQUEST", "New MCP session must start with POST initialize.");
    }
    const parsedBody = await readJsonBody(req);

    // Evict oldest session only after validating request
    if (mcpSessions.size >= MAX_MCP_SESSIONS) {
      const oldestKey = mcpSessions.keys().next().value;
      if (oldestKey) {
        const oldest = mcpSessions.get(oldestKey);
        mcpSessions.delete(oldestKey);
        await oldest?.close().catch(() => {});
      }
    }

    const mcpServer = createCoreStudioMcpServer(kernel, { getBoardUrl });
    const transport = new StreamableHTTPServerTransport({
      sessionIdGenerator: () => randomUUID(),
      onsessioninitialized: (sid) => {
        mcpSessions.set(sid, {
          transport,
          close: async () => {
            await transport.close().catch(() => {});
            await mcpServer.close().catch(() => {});
          },
        });
      },
    });
    transport.onclose = () => {
      if (transport.sessionId) {
        mcpSessions.delete(transport.sessionId);
      }
    };
    await mcpServer.connect(transport);
    await transport.handleRequest(req, res, parsedBody);
  };

  const server = http.createServer((req, res) => {
    void (async () => {
      try {
        const origin = previewOrigin(req.headers.host, boundPort);
        if (!origin && !isValidLoopbackHost(req)) {
          throw kernelError("FORBIDDEN", "Invalid Host header.");
        }
        const url = new URL(req.url ?? "/", getBaseUrl());
        const pathname = url.pathname;
        const method = req.method ?? "GET";

        const projectMatch = pathname.match(/^\/api\/projects\/([^/]+)(\/.*)?$/);
        const sub = projectMatch?.[2] ?? "";
        const canPreview = method === "GET" && /^\/(presentations\/[^/]+|linked\/[^/]+\/raw)$/.test(sub);
        const resource = method === "GET" && sub.match(/^\/(linked|bundles)\/([^/]+)\/(images|resources)\/([^/]+)$/);
        // Dedicated HTML hosts never inherit API, SPA, CORS or MCP access.
        // The scoped handler below additionally requires a matching signed view.
        if (origin && !canPreview && !resource) {
          throw kernelError("FORBIDDEN", "Invalid HTML preview route.");
        }

        // ── MCP Endpoint ────────────────────────────────────────────────────
        if (pathname === "/mcp") {
          await handleMcpRequest(req, res);
          return;
        }

        // Loopback/file:// CORS for /api/* (Desktop SPA & Vite dev server); /mcp remains strictly Origin-free.
        if (!origin && pathname.startsWith("/api/")) {
          applyApiCors(req, res, pathname);
          if (method === "OPTIONS") {
            res.writeHead(204);
            res.end();
            return;
          }
        }

        // ── Health ──────────────────────────────────────────────────────────
        if (method === "GET" && pathname === "/api/health") {
          sendJson(res, 200, { ok: true, data: { version: "2.0.0", pid: process.pid } });
          return;
        }

        // Local bookmarks never grant a project access to their contents.
        if (pathname === "/api/favorite-directories" && (method === "GET" || method === "POST")) {
          authorize(req, url);
          const data = method === "GET" ? await favorites.list() : await favorites.change(await readJsonBody(req));
          sendJson(res, 200, { ok: true, data });
          return;
        }

        // Provider configuration belongs to the desktop.
        if (method === "GET" && pathname === "/api/generation/providers") {
          authorize(req, url);
          const snapshot = await kernel.generation.settings.getPublicSnapshot();
          sendJson(res, 200, { ok: true, data: snapshot });
          return;
        }

        const providerTestMatch = pathname.match(/^\/api\/generation\/providers\/([^/]+)\/test$/);
        if (method === "POST" && providerTestMatch) {
          authorize(req, url); // Strictly Desktop kernelToken only!
          const providerId = decodeURIComponent(providerTestMatch[1]) as ProviderId;
          if (!PROVIDER_IDS.includes(providerId)) {
            throw kernelError("BAD_REQUEST", `Unknown provider: ${providerId}`);
          }
          const body = await readJsonBody<{
            apiKey?: string;
            baseUrl?: string;
          }>(req);
          const resolved = await kernel.generation.settings.getRuntimeCredentials(providerId);
          const apiKey = body.apiKey?.trim() || resolved.apiKey;
          const baseUrl = (body.baseUrl?.trim() || resolved.baseUrl || "").replace(/\/+$/, "");
          if (!apiKey) {
            throw kernelError("BAD_REQUEST", "请先填写 API Key 再测试连接。");
          }
          if (providerId === "openai-compatible" && !baseUrl) {
            throw kernelError("BAD_REQUEST", "请先填写 Base URL 再测试连接。");
          }
          const targetUrl =
            providerId === "gemini"
              ? `https://generativelanguage.googleapis.com/v1beta/models?key=${encodeURIComponent(apiKey)}`
              : providerId === "openai"
              ? "https://api.openai.com/v1/models"
              : providerId === "openrouter"
              ? "https://openrouter.ai/api/v1/models"
              : providerId === "openai-compatible"
              ? `${baseUrl}/models`
              : null;
          if (!targetUrl) {
            sendJson(res, 200, {
              ok: true,
              data: {
                reachable: true,
                message: `${providerId} 凭据格式校验通过（实际出图时由服务端验证权限）。`,
              },
            });
            return;
          }
          const headers: Record<string, string> = {};
          if (providerId !== "gemini") {
            headers.Authorization = `Bearer ${apiKey}`;
          }
          const controller = new AbortController();
          const timer = setTimeout(() => controller.abort(), 8000);
          try {
            const probe = await fetch(targetUrl, {
              method: "GET",
              headers,
              signal: controller.signal,
            });
            if (probe.ok) {
              sendJson(res, 200, {
                ok: true,
                data: {
                  reachable: true,
                  status: probe.status,
                  message: `连接成功 (HTTP ${probe.status})`,
                },
              });
            } else {
              const snippet = (await probe.text().catch(() => "")).slice(0, 160);
              sendJson(res, 200, {
                ok: true,
                data: {
                  reachable: false,
                  status: probe.status,
                  message: `连接失败 (HTTP ${probe.status})${snippet ? `: ${snippet}` : ""}`,
                },
              });
            }
          } catch (probeErr) {
            sendJson(res, 200, {
              ok: true,
              data: {
                reachable: false,
                message: `网络请求失败：${probeErr instanceof Error ? probeErr.message : String(probeErr)}`,
              },
            });
          } finally {
            clearTimeout(timer);
          }
          return;
        }

        const providerMatch = pathname.match(/^\/api\/generation\/providers\/([^/]+)$/);
        if (providerMatch) {
          authorize(req, url); // Strictly Desktop kernelToken only!
          const providerId = decodeURIComponent(providerMatch[1]) as ProviderId;
          if (!PROVIDER_IDS.includes(providerId)) {
            throw kernelError("BAD_REQUEST", `Unknown provider: ${providerId}`);
          }
          if (method === "PUT") {
            const body = await readJsonBody<{
              apiKey?: string;
              displayName?: string;
              baseUrl?: string;
              model?: string;
              customModels?: CustomProviderModel[];
              setAsDefault?: boolean;
            }>(req);
            const updated = await kernel.generation.settings.saveProvider(providerId, body);
            sendJson(res, 200, { ok: true, data: updated });
            return;
          }
          if (method === "DELETE") {
            const updated = await kernel.generation.settings.deleteProvider(providerId);
            sendJson(res, 200, { ok: true, data: updated });
            return;
          }
        }

        if(method==="POST"&&pathname==="/api/workspaces"){
          authorize(req,url);
          sendJson(res,200,{ok:true,data:await workspaceRequest(kernel,await readJsonBody(req),snapshot)});
          return;
        }
        // ── Project Collection Routes (Desktop / Kernel Token) ──────────────
        if (method === "GET" && pathname === "/api/projects") {
          authorize(req, url);
          const projects = await kernel.rooms.listAvailableProjects();
          let recent;
          if (url.searchParams.has("recent")) {
            const spaces = await kernel.workspaces.recentProjects();
            const roots = new Set(spaces.map(entry => entry.projectPath));
            const legacy = await kernel.store.listRecent();
            recent = [...spaces, ...legacy.filter(entry => !roots.has(entry.projectPath))];
          }
          sendJson(res, 200, { ok: true, data: { projects, recent } });
          return;
        }

        if (method === "POST" && pathname === "/api/projects/forget") {
          authorize(req, url);
          const { projectPath } = await readJsonBody<{ projectPath?: string }>(req);
          if (!projectPath || typeof projectPath !== "string") throw kernelError("BAD_REQUEST", "projectPath is required.");
          const entry = (await kernel.workspaces.recentProjects()).find(item => item.projectPath === projectPath);
          if (entry) await kernel.workspaces.forget(entry.workspaceId);
          await kernel.store.removeRecent(projectPath);
          sendJson(res, 200, { ok: true, data: {} });
          return;
        }

        if (method === "POST" && pathname === "/api/projects/open") {
          authorize(req, url);
          const body = await readJsonBody<{ projectPath?: string; attempt?: string }>(req);
          if (!body.projectPath) {
            throw kernelError("BAD_REQUEST", "projectPath is required.");
          }
          const root = body.projectPath;
          if (await fs.lstat(path.join(root, "workspace.json")).catch(() => false)) {
            const board = await kernel.workspaces.openLastBoard(root, body.attempt);
            sendJson(res, 200, { ok: true, data: snapshot(board, true) });
            return;
          }
          if (
            path.basename(path.dirname(root)) === "boards" &&
            (await fs.lstat(path.join(root, "board.json")).catch(() => false))
          ) {
            const board = await kernel.workspaces.openLastBoard(path.dirname(path.dirname(root)), body.attempt, path.basename(root));
            sendJson(res, 200, { ok: true, data: snapshot(board, true) });
            return;
          }
          const room = await kernel.rooms.open(body.projectPath, true, body.attempt);
          sendJson(res, 200, {
            ok: true,
            data: snapshot(room, true),
          });
          return;
        }

        if (method === "POST" && pathname === "/api/projects/create") {
          authorize(req, url);
          const body = await readJsonBody<{ projectPath?: string; name?: string; attempt?: string }>(req);
          if (!body.projectPath) {
            throw kernelError("BAD_REQUEST", "projectPath is required.");
          }
          const room = await kernel.rooms.createAndOpen(body.projectPath, body.name, body.attempt);
          sendJson(res, 200, {
            ok: true,
            data: snapshot(room, true),
          });
          return;
        }

        // ── Scoped Project Routes (`/api/projects/:projectId/...`) ──────────
        if (projectMatch) {
          const projectId = decodeURIComponent(projectMatch[1]);
          // Never place the desktop or board token inside untrusted HTML.
          const ticket = canPreview || resource ? previewTicket(projectId, pathname, false, origin) : "";
          const view = url.searchParams.get("view") ?? "";
          const sharedPreview = !!ticket && safeTokenEqual(view, previewTicket(projectId, pathname, true, origin));
          const preview = sharedPreview || (!!ticket && safeTokenEqual(view, ticket));
          if (origin && !preview) throw kernelError("FORBIDDEN", "Invalid HTML preview ticket.");
          const { isDesktop } = preview ? { isDesktop: false } : authorize(req, url, projectId);
          const room = kernel.room(projectId);
          if (!room || room.closed) {
            throw kernelError("NOT_FOUND", `Project room is not open: ${projectId}`);
          }

          if (room.library && !isDesktop && !sharedPreview) {
            if (sub.startsWith("/linked")) {
              if (sub === "/linked" && method === "GET") {
                sendJson(res, 200, { ok: true, data: { roots: [], files: [] } });
                return;
              }
              throw kernelError("FORBIDDEN", "会话无权访问素材目录。");
            }
            const allowed = room.data.scene.elements.filter((el) => !el.isDeleted).map(cardOf);
            if (
              sub.startsWith("/presentations/") &&
              method === "GET" &&
              !allowed.some((c) => c?.assetRef === decodeURIComponent(sub.slice(15)))
            )
              throw kernelError("FORBIDDEN", "此网页不在当前画布。");
            if (
              resource &&
              resource[1] === "bundles" &&
              !allowed.some(
                (c) => c?.documentBundle === resource[2] || c?.assetRef?.startsWith("bundle-" + resource[2] + "-")
              )
            )
              throw kernelError("FORBIDDEN", "文档不属于当前画布。");
          }
          if (canPreview && !preview && url.searchParams.has("frame")) {
            const shared = !!room.library && isDesktop;
            const target = url.searchParams.get("frame") === "isolated"
              ? presentationOrigin(boardTokenSalt, getBoardToken(projectId), pathname, url.searchParams.get("instance") ?? "", shared, boundPort)
              : "";
            const signed = previewTicket(projectId, pathname, shared, target);
            sendJson(res, 200, { ok: true, data: { url: `${target || getBaseUrl()}${pathname}?view=${signed}` } });
            return;
          }
          if (method === "POST" && sub === "/agent-access") {
            if (!isDesktop) throw kernelError("FORBIDDEN", "只能在桌面端设置 Agent 接收权限。");
            const { enabled, roomId } = await readJsonBody(req);
            if (typeof enabled !== "boolean" || roomId !== room.roomId) throw kernelError("CONFLICT", "请确认当前项目。");
            await room.setAgentAccess(enabled);
            sendJson(res, 200, { ok: true, data: { enabled } });
            return;
          }

          if (method === "POST" && sub === "/close") {
            if (!isDesktop) throw kernelError("FORBIDDEN", "Only Desktop host may close rooms.");
            const clientId = url.searchParams.get("clientId");
            const attempt = url.searchParams.get("attempt");
            let closed = false;
            if (!clientId || (url.searchParams.get("roomId") === room.roomId && (!attempt || room.abandon(attempt)))) {
              if (room instanceof BoardRoom) {
                closed = await kernel.closeTab(room, clientId ?? "", !url.searchParams.has("reload"));
              } else if (!clientId || (!room.hasOtherViews(clientId) &&
                !kernel.generation.listJobs(projectId).some(job => job.status === "running"))) {
                await kernel.rooms.close(projectId, "closed");
                closed = true;
              }
            }
            sendJson(res, 200, { ok: true, data: { closed } });
            return;
          }

          if (method === "GET" && sub === "/snapshot") {
            sendJson(res, 200, {
              ok: true,
              data: snapshot(room, isDesktop),
            });
            return;
          }

          if (method === "PUT" && sub === "/scene") {
            const body: ScenePatch & { roomId: string; baseSeq: number; origin?: string } =
              req.headers["content-type"] === DOCUMENT_PATCH
                ? decodeDocumentPatch(await readBodyBuffer(req, 4 + MAX_PATCH_JSON_BYTES + MAX_PATCH_TEXT_BYTES))
                : await readJsonBody(req, MAX_PATCH_JSON_BYTES);
            if (!Number.isSafeInteger(body?.baseSeq) || !validElements(body.upsert) ||
                !Array.isArray(body.remove) || body.remove.some(id => typeof id !== "string") ||
                (body.order !== undefined && !Array.isArray(body.order)) ||
                (body.appState !== undefined && (!body.appState || typeof body.appState !== "object" || Array.isArray(body.appState)))) {
              throw kernelError("BAD_REQUEST", "需要画布版本和有效的元素变更。");
            }
            if (body.roomId !== room.roomId) throw kernelError("CONFLICT", "项目已重新打开，旧窗口无法继续保存。");
            const { upsert, remove, order, appState, baseSeq, origin } = body;
            await room.assertWritable();
            if (room.library && !isDesktop) {
              const cards = room.data.scene.elements.map(cardOf);
              for (const el of upsert) {
                const card = cardOf(el);
                if (card?.assetRef && !uploads.get(room)?.has(card.assetRef) &&
                    !cards.some(c => c?.assetRef === card.assetRef))
                  throw kernelError("FORBIDDEN", "网页不属于当前画布。");
                if (card?.documentBundle && !cards.some(c => c?.documentBundle === card.documentBundle))
                  throw kernelError("FORBIDDEN", "文档不属于当前画布。");
              }
            }
            const seq = room.updateScene({ upsert, remove, order, appState },
              origin ?? (isDesktop ? "desktop" : "embedded"), baseSeq);
            await room.flush();
            sendJson(res, 200, { ok: true, data: { seq } });
            return;
          }

          if (method === "POST" && sub === "/viewport") {
            const body = await readJsonBody<ClientViewportState & { clientId?: string }>(req);
            const viewer = kernel.sessions.find(extractToken(req,url),projectId);
            room.setClientViewport(viewer?.clientId ?? body.clientId ?? (isDesktop ? "desktop" : "embedded"), {
              scrollX: Number(body.scrollX) || 0,
              scrollY: Number(body.scrollY) || 0,
              zoom: Number(body.zoom) || 1,
              width: Number(body.width) || 1280,
              height: Number(body.height) || 800,
              selectedElementIds: Array.isArray(body.selectedElementIds)
                ? body.selectedElementIds.filter((x): x is string => typeof x === "string")
                : [],
            });
            sendJson(res, 200, { ok: true, data: { ok: true } });
            return;
          }

          if (method === "POST" && sub === "/locate") {
            const body = await readJsonBody<{ elementId?: string; fileId?: string }>(req);
            room.emit({
              type: "viewport.locate",
              projectId,
              ...(body.elementId ? { elementId: body.elementId } : {}),
              ...(body.fileId ? { fileId: body.fileId } : {}),
            });
            sendJson(res, 200, { ok: true, data: { located: true } });
            return;
          }

          if (method === "GET" && sub === "/thumbnails") {
            await sendThumbnails(room, kernel.assets, url, res);
            return;
          }

          // Binary Image Asset Streaming (`GET /api/projects/:id/assets/:fileId?r=thumb|preview|original`)
          const assetMatch = sub.match(/^\/assets\/([^/]+)$/);
          if (method === "GET" && assetMatch) {
            const fileId = decodeURIComponent(assetMatch[1]);
            const rawR = url.searchParams.get("r");
            const rendition: AssetRendition =
              rawR === "thumb" || rawR === "preview" || rawR === "original"
                ? rawR
                : "original";
            const shared=isDesktop&&room.library&&!room.data.imageRecords[fileId]?room.library.get(fileId).record:undefined;
            const resolved = await kernel.assets.resolveAsset(room, fileId, rendition,shared);
            if (req.headers["if-none-match"] === resolved.etag) {
              res.writeHead(304, {
                ETag: resolved.etag,
                "Cache-Control": "private, max-age=31536000, immutable",
              });
              res.end();
              return;
            }
            res.writeHead(200, {
              "Content-Type": resolved.mimeType,
              "Content-Length": resolved.size,
              ETag: resolved.etag,
              "Cache-Control": "private, max-age=31536000, immutable",
              "X-CoreStudio-Rendition": resolved.actualRendition,
              "X-CoreStudio-Width": String(resolved.width),
              "X-CoreStudio-Height": String(resolved.height),
            });
            await pipeline(fsSync.createReadStream(resolved.filePath), res).catch(() => {});
            return;
          }

          // Binary Image Upload (`POST /api/projects/:id/assets/upload`)
          if (method === "POST" && sub === "/assets/upload") {
            const ct = (req.headers["content-type"] ?? "").split(";")[0].trim().toLowerCase();
            if (ct === "application/json") {
              if (!isDesktop) {
                throw kernelError("FORBIDDEN", "Local file path ingest requires Desktop host token.");
              }
              const body = await readJsonBody<{ sourcePath?: string }>(req);
              if (!body.sourcePath) throw kernelError("BAD_REQUEST", "sourcePath is required.");
              const record = await kernel.assets.ingestImageFromFile(room, body.sourcePath);
              sendJson(res, 200, { ok: true, data: { record } });
              return;
            }
            const buffer = await readBodyBuffer(req, MAX_IMAGE_BYTES);
            const fileName =
              typeof req.headers["x-file-name"] === "string"
                ? decodeURIComponent(req.headers["x-file-name"])
                : undefined;
            const record = await kernel.assets.ingestImageFromBuffer(room, {
              buffer,
              mimeType: ct.startsWith("image/") ? ct : "image/png",
              fileName,
            });
            sendJson(res, 200, { ok: true, data: { record } });
            return;
          }

          if (method === "POST" && (sub === "/bundles/copy" || sub === "/bundles/paste")) {
            if (!isDesktop) throw kernelError("FORBIDDEN", "跨项目复制仅限桌面端。");
            const {roomId, bundle, token} = await readJsonBody<{roomId: string;bundle: string;token: string}>(req);
            if (roomId !== room.roomId) throw kernelError("CONFLICT", "项目已重新打开。");
            if (sub === "/bundles/copy") {
              if (!room.data.scene.elements.some(el => !el.isDeleted && cardOf(el)?.documentBundle === bundle)) {
                throw kernelError("NOT_FOUND", "请等待文档保存后再复制。");
              }
              sendJson(res, 200, { ok: true, data: await clipboard.copy(room, bundle) });
            } else {
              await clipboard.paste(room, bundle, token);
              sendJson(res, 200, { ok: true, data: {} });
            }
            return;
          }

          const documentMatch = sub.match(/^\/documents\/([^/]+)$/);
          if (method === "GET" && documentMatch) {
            const ref = decodeURIComponent(documentMatch[1]);
            const referenced = ref.startsWith("files/") && room.data.scene.elements.some(
              (el) => !el.isDeleted && el.type === "embeddable" && cardOf(el)?.assetRef === ref,
            );
            if (!referenced) throw kernelError("NOT_FOUND", "Document not found.");
            const file = resolveInsideRoot(room.projectPath, path.join(room.data.meta.assetsDir, ref));
            if (await fs.realpath(file) !== file) throw kernelError("FORBIDDEN", "Invalid document path.");
            const { handle } = await openRegularFileNoFollow(file);
            try {
              const text = await readHandleBounded(handle, MAX_MARKDOWN_BYTES, "Document");
              res.writeHead(200, { "Content-Type": "text/plain; charset=utf-8", "Cache-Control": "no-store" });
              res.end(text);
            } finally {
              await handle.close();
            }
            return;
          }

          // HTML Presentation Upload (`POST /api/projects/:id/presentations/upload`)
          if (method === "POST" && sub === "/presentations/upload") {
            const buffer = await readBodyBuffer(req, MAX_HTML_BYTES);
            const fileName =
              typeof req.headers["x-file-name"] === "string"
                ? decodeURIComponent(req.headers["x-file-name"])
                : "presentation.html";
            const saved = await kernel.assets.ingestHtmlFromString(
              room,
              buffer.toString("utf8"),
              fileName,
            );
            if (room.library && !isDesktop) {
              const refs = uploads.get(room) ?? new Set<string>();
              refs.add(saved.assetRef);
              uploads.set(room, refs);
            }
            sendJson(res, 200, { ok: true, data: saved });
            return;
          }

          // Sandboxed HTML Presentation Streaming (`GET /api/projects/:id/presentations/:asset`)
          const presMatch = sub.match(/^\/presentations\/(.+)$/);
          if (method === "GET" && presMatch) {
            const assetRef = decodeURIComponent(presMatch[1]);
            const { handle, size } = await kernel.assets.openPresentationHtml(room, assetRef);
            const bundle = /^bundle-([a-f0-9]{64})-(?:[a-f0-9]{8}|[a-f0-9]{64})\.html$/.exec(assetRef)?.[1];
            const resourceUrl = preview && bundle && size <= MAX_DOCUMENT_REWRITE
              ? documentResourceUrl(projectId, `/api/projects/${encodeURIComponent(projectId)}/bundles/${bundle}`, sharedPreview, origin) : undefined;
            await serveHtml(res, handle, preview, resourceUrl, url.searchParams.get("canvas") === "1", !!origin);
            return;
          }

          // Linked Directories
          if (method === "GET" && sub === "/linked") {
            const snapshot = await kernel.linkedDirs.getSnapshot(room.projectPath, {
              includeHostPaths: isDesktop,
            });
            sendJson(res, 200, { ok: true, data: snapshot });
            return;
          }

          if (method === "POST" && sub === "/linked") {
            if (!isDesktop) {
              throw kernelError("FORBIDDEN", "Linking local folders requires Desktop host token.");
            }
            const body = await readJsonBody<{ dirPath?: string }>(req);
            if (!body.dirPath) throw kernelError("BAD_REQUEST", "dirPath is required.");
            await room.assertWritable();
            const linked = await kernel.linkedDirs.linkDirectory(room.projectPath, body.dirPath);
            notifyLinked(room);
            sendJson(res, 200, { ok: true, data: linked });
            return;
          }

          if (method === "POST" && sub === "/document-folder/prepare") {
            if (!isDesktop) throw kernelError("FORBIDDEN", "Only Desktop may import a local folder.");
            const body = await readJsonBody<{ folder?: string; roomId?: string }>(req);
            if (body.roomId !== room.roomId) throw kernelError("CONFLICT", "项目已重新打开，请重新拖入目录。");
            if (typeof body.folder !== "string") throw kernelError("BAD_REQUEST", "请选择文档目录。");
            const element = await kernel.delivery.prepareDocumentFolder(room, body.folder);
            sendJson(res, 200, { ok: true, data: { element } });
            return;
          }

          if (method === "POST" && sub === "/linked/metadata") {
            const body = await readJsonBody<{ ids?: string[] }>(req, 16384);
            if (!Array.isArray(body?.ids) || body.ids.length > 48 ||
                body.ids.some(id => typeof id !== "string" || !id || id.length > 256)) {
              throw kernelError("BAD_REQUEST", "无效的关联素材列表。");
            }
            const data = [];
            for (const id of new Set(body.ids)) {
              if (res.destroyed) return;
              if (room.closed) throw kernelError("NOT_FOUND", "项目已关闭。");
              try {
                const { entry, fullPath } = await kernel.linkedDirs.resolveLinkedFile(room.projectPath, id);
                const metadata = await readLinkedMetadata(entry, fullPath);
                if (metadata) data.push(metadata);
              } catch {
                // A removed or unreadable file must not hide the other visible rows.
              }
            }
            sendJson(res, 200, { ok: true, data });
            return;
          }

          const unlinkMatch = sub.match(/^\/linked\/([^/]+)$/);
          if (method === "POST" && unlinkMatch) {
            if (!isDesktop) throw kernelError("FORBIDDEN", "Directory settings require the desktop host.");
            const { paused } = await readJsonBody<{ paused?: boolean }>(req);
            if (typeof paused !== "boolean") throw kernelError("BAD_REQUEST", "paused is required");
            await room.assertWritable();
            await kernel.linkedDirs.pauseDirectory(room.projectPath, decodeURIComponent(unlinkMatch[1]), paused);
            notifyLinked(room);
            sendJson(res, 200, { ok: true, data: { paused } });
            return;
          }
          if (method === "DELETE" && unlinkMatch) {
            if (!isDesktop) {
              throw kernelError("FORBIDDEN", "Unlinking folders requires Desktop host token.");
            }
            const rootId = decodeURIComponent(unlinkMatch[1]);
            await room.assertWritable();
            const removed = await kernel.linkedDirs.unlinkDirectory(room.projectPath, rootId);
            if (removed) notifyLinked(room);
            sendJson(res, 200, { ok: true, data: { removed } });
            return;
          }

          const placeMatch = sub.match(/^\/linked\/([^/]+)\/(place|prepare)$/);
          if (method === "POST" && placeMatch) {
            const fileId = decodeURIComponent(placeMatch[1]);
            const placed = placeMatch[2] === "prepare"
              ? await kernel.delivery.prepareLinkedFile(room, fileId)
              : await kernel.delivery.placeLinkedFileOnCanvas(room, fileId);
            sendJson(res, 200, { ok: true, data: placed });
            return;
          }

          // Style dependencies are preview-only; a ticket names exactly one
          // resource in one document and never grants directory access.
          if (resource) {
            const id = decodeURIComponent(resource[2]);
            // Signed URLs already contain a normalized path. Markdown sends
            // the original (possibly URL-encoded) source as a route segment.
            const relative = localResourcePath(preview ? resource[4] : decodeURIComponent(resource[4]));
            if (!relative) throw kernelError("BAD_REQUEST", "Invalid document resource path.");
            const styleMime = STYLE_MIME_BY_EXT[path.extname(relative).toLowerCase()];
            if (styleMime ? !preview || resource[3] !== "resources" : resource[3] !== "images") {
              throw kernelError("FORBIDDEN", "Invalid document resource scope.");
            }
            const { entry, fullPath } = resource[1] === "bundles"
              ? await resolveBundleResource(room, id, relative)
              : await kernel.linkedDirs.resolveDocumentResource(room.projectPath, id, relative);
            if (styleMime !== undefined ? entry.mimeType !== styleMime : !entry.mimeType.startsWith("image/")) {
              throw kernelError("FORBIDDEN", "Unexpected resource type.");
            }
            // Font loading in an opaque iframe requires CORS. Only retain the
            // existing null-origin permission for a browser font request.
            const font = entry.mimeType.startsWith("font/");
            if (preview && !(font && req.headers.origin === "null" && req.headers["sec-fetch-dest"] === "font")) {
              res.removeHeader("Access-Control-Allow-Origin");
            }
            const { handle, stat } = await openRegularFileNoFollow(fullPath);
            if (room.closed || res.destroyed) {
              await handle.close();
              throw kernelError("NOT_FOUND", "Document unavailable.");
            }
            if (font && stat.size > MAX_FONT_BYTES) {
              await handle.close();
              throw kernelError("PAYLOAD_TOO_LARGE", "字体文件过大。");
            }
            let css: Buffer | undefined;
            if (entry.mimeType === "text/css") {
              try {
                const raw = await readHandleBounded(handle, MAX_STYLE_BYTES, "CSS");
                const base = pathname.slice(0, pathname.lastIndexOf("/resources/"));
                css = Buffer.from(mapStyleUrls(new TextDecoder("utf-8", { fatal: true }).decode(raw),
                  relative, documentResourceUrl(projectId, base, sharedPreview, origin)));
              } finally { await handle.close(); }
            }
            res.writeHead(200, {
              "Content-Type": css ? "text/css; charset=utf-8" : entry.mimeType,
              "Content-Length": css?.length ?? Number(stat.size),
              "Content-Security-Policy": "sandbox; default-src 'none'",
              "X-Content-Type-Options": "nosniff",
              "Referrer-Policy": "no-referrer",
              "Cache-Control": "no-store",
            });
            if (css) res.end(css);
            else await pipeline(handle.createReadStream(), res).catch(() => {});
            return;
          }

          // Stream a linked file safely for preview / split / thumbnail (O_NOFOLLOW + CSP sandbox for HTML)
          const linkedRawMatch = sub.match(/^\/linked\/([^/]+)\/raw$/);
          if (method === "GET" && linkedRawMatch) {
            const fileId = decodeURIComponent(linkedRawMatch[1]);
            const { entry, fullPath } = await kernel.linkedDirs.resolveLinkedFile(
              room.projectPath,
              fileId,
            );
            const image = entry.kind === "image" && url.searchParams.get("r") === "thumb"
              ? await kernel.assets.resolveLinkedThumbnail(room, fullPath, entry.mimeType)
              : null;
            const { handle, stat } = await openRegularFileNoFollow(image?.filePath ?? fullPath);
            if (entry.kind === "html") {
              const resourceUrl = preview && stat.size <= MAX_DOCUMENT_REWRITE
                ? documentResourceUrl(projectId, pathname.slice(0, -"/raw".length), sharedPreview, origin) : undefined;
              await serveHtml(res, handle, preview, resourceUrl, url.searchParams.get("canvas") === "1", !!origin);
              return;
            }
            const headers: Record<string, string | number> = {
              "Content-Type": image?.mimeType || entry.mimeType || "application/octet-stream",
              ...(image ? { "X-CoreStudio-Rendition": image.actualRendition } : {}),
              "Content-Length": Number(stat.size),
              "X-Content-Type-Options": "nosniff",
              "Cache-Control": "private, no-cache",
            };
            res.writeHead(200, headers);
            await pipeline(handle.createReadStream(), res).catch(() => {});
            return;
          }

          if (!isDesktop && sub.startsWith("/generation/")) {
            throw kernelError("FORBIDDEN", "请在桌面端管理生成任务。");
          }
          if (method === "GET" && sub === "/generation/jobs") {
            sendJson(res, 200, {
              ok: true,
              data: { jobs: kernel.generation.listJobs(projectId) },
            });
            return;
          }

          if (method === "POST" && sub === "/generation/jobs") {
            const body = await readJsonBody<StartGenerationInput>(req);
            const job = await kernel.generation.startJob(room, body);
            sendJson(res, 200, { ok: true, data: { job } });
            return;
          }

          const cancelGenMatch = sub.match(/^\/generation\/jobs\/([^/]+)\/cancel$/);
          if (method === "POST" && cancelGenMatch) {
            const jobId = decodeURIComponent(cancelGenMatch[1]);
            const job = kernel.generation.cancelJob(room, jobId);
            sendJson(res, 200, { ok: true, data: { job } });
            return;
          }

          const retryGenMatch = sub.match(/^\/generation\/jobs\/([^/]+)\/retry$/);
          if (method === "POST" && retryGenMatch) {
            const jobId = decodeURIComponent(retryGenMatch[1]);
            const job = await kernel.generation.retryJob(room, jobId);
            sendJson(res, 200, { ok: true, data: { job } });
            return;
          }

          throw kernelError("NOT_FOUND", `Unknown project route: ${method} ${sub}`);
        }

        // ── Embedded Board Static SPA Serving (`/board/:projectId` & assets) ─
        if (options.webDistDir && method === "GET") {
          if (/^\/board\/[^/]+\/?$/.test(pathname)) {
            // The same Vite build also runs under file:// in Electron.
            const html = await fs.readFile(path.join(options.webDistDir, "index.html"), "utf8");
            res.writeHead(200, { "Content-Type": STATIC_MIME[".html"], "Cache-Control": "no-store" });
            res.end(html.replace("<head>", '<head><base href="/">'));
            return;
          }
          const relFile = pathname.replace(/^\/+/, "");
          if (relFile) {
            const full = resolveInsideRoot(options.webDistDir, relFile);
            const stat = await fs.stat(full).catch(() => null);
            if (stat && stat.isFile()) {
              const ext = path.extname(full).toLowerCase();
              res.writeHead(200, {
                "Content-Type": STATIC_MIME[ext] ?? "application/octet-stream",
                "Content-Length": stat.size,
              });
              await pipeline(fsSync.createReadStream(full), res).catch(() => {});
              return;
            }
          }
        }

        throw kernelError("NOT_FOUND", `Route not found: ${method} ${pathname}`);
      } catch (error) {
        if (!res.headersSent) {
          sendError(res, error);
        }
      }
    })();
  });

  // ── WebSocket Live Room Channel (`/ws?projectId=<id>&token=<token>`) ───────
  const wss = new WebSocketServer({ noServer: true });
  const wsSubscriptions = new Map<WebSocket, () => void>();

  server.on("upgrade", (req, socket, head) => {
    try {
      if (!isValidLoopbackHost(req)) {
        socket.write("HTTP/1.1 403 Forbidden\r\n\r\n");
        socket.destroy();
        return;
      }
      const url = new URL(req.url ?? "/", getBaseUrl());
      // One metadata-only channel per desktop. Watching a tab must not register
      // a viewport, keep a project open, or change its recent-board history.
      if (url.pathname === "/ws/activity") {
        authorize(req, url);
        wss.handleUpgrade(req, socket, head, (ws) => {
          const subscriptions = new Map<string, () => void>();
          const clear = () => {
            for (const unsubscribe of subscriptions.values()) unsubscribe();
            subscriptions.clear();
          };
          wsSubscriptions.set(ws, clear);
          ws.on("close", () => { clear(); wsSubscriptions.delete(ws); });
          ws.on("message", (raw) => {
            let targets: unknown;
            try { targets = JSON.parse(String(raw)); } catch { return; }
            if (!Array.isArray(targets)) return;
            const next = new Set(targets.map(t => t?.roomId));
            for (const [id, unsubscribe] of subscriptions) {
              if (!next.has(id)) { unsubscribe(); subscriptions.delete(id); }
            }
            for (const target of targets) {
              if (typeof target?.roomId !== "string" || typeof target.projectId !== "string") continue;
              const { projectId, roomId } = target;
              if (subscriptions.has(roomId)) continue;
              const room = kernel.room(projectId);
              const send = (activity: import("./roomActivity").ActivitySnapshot | null) => {
                if (!activity) subscriptions.delete(roomId);
                if (ws.readyState === 1) ws.send(JSON.stringify({ roomId, activity }));
              };
              if (!room || room.closed || room.roomId !== roomId) send(null);
              else subscriptions.set(roomId, room.activity.subscribe(send));
            }
          });
        });
        return;
      }
      if (url.pathname !== "/ws") {
        socket.write("HTTP/1.1 404 Not Found\r\n\r\n");
        socket.destroy();
        return;
      }
      const projectId = url.searchParams.get("projectId") ?? "";
      if (!projectId) {
        socket.write("HTTP/1.1 400 Bad Request\r\n\r\n");
        socket.destroy();
        return;
      }
      const { isDesktop } = authorize(req, url, projectId);
      const room = kernel.room(projectId);
      if (!room || room.closed) {
        socket.write("HTTP/1.1 404 Not Found\r\n\r\n");
        socket.destroy();
        return;
      }
      const session=kernel.sessions.find(extractToken(req,url),projectId);
      const clientId = session?.clientId || url.searchParams.get("clientId") || randomUUID();
      wss.handleUpgrade(req, socket, head, (ws) => {
        if (isDesktop && room instanceof BoardRoom) {
          room.retryClose = undefined;
          room.background = false;
          void kernel.workspaces.remember(room).catch(() => {
            console.warn("[workspace] 无法更新最近使用记录。");
          });
        }
        const unsub = room.subscribe((event: RoomEvent) => {
          if (event.type === "viewport.locate" && event.clientId && event.clientId !== clientId) return;
          if (!isDesktop && (event.type === "generation.updated" || event.type === "library.updated")) return;
          if (!isDesktop && event.type === "delivery.notice") event = { ...event, linkedDirectory: undefined };
          if (ws.readyState === 1) {
            ws.send(JSON.stringify(event));
            if (event.type === "room.closed") ws.close(1000, "room.closed");
          }
        }, clientId);
        ws.send(JSON.stringify({ type: "room.ready", projectId, roomId: room.roomId, seq: room.seq,
          agentEnabled: room.data.meta.agentAccess?.enabled !== false, assetCount: Object.keys(room.data.imageRecords).length }));
        const detached=session?.attach(()=>{if(ws.readyState===1){ws.send(JSON.stringify({type:"room.closed",projectId,reason:"session-ended"}));ws.close();}});
        wsSubscriptions.set(ws, () => {
          detached?.();
          unsub();
          room.removeClientViewport(clientId);
          if (room instanceof BoardRoom) room.retryClose?.();
        });
        ws.on("message", (raw) => {
          try {
            const msg = JSON.parse(String(raw));
            if (msg?.type === "viewport.update" && msg.viewport) {
              room.setClientViewport(clientId, msg.viewport);
            }
          } catch {
            // Ignore malformed client frames.
          }
        });
        ws.on("close", () => {
          wsSubscriptions.get(ws)?.();
          wsSubscriptions.delete(ws);
        });
      });
    } catch {
      socket.write("HTTP/1.1 401 Unauthorized\r\n\r\n");
      socket.destroy();
    }
  });

  await new Promise<void>((resolve, reject) => {
    server.once("error", reject);
    server.listen({ port: boundPort, host: "127.0.0.1", backlog: 511 }, () => {
      server.off("error", reject);
      const addr = server.address();
      if (addr && typeof addr === "object") {
        boundPort = addr.port;
      }
      resolve();
    });
  });

  const baseUrl = getBaseUrl();
  const mcpUrl = `${baseUrl}/mcp`;

  if (options.sessionFilePath) {
    await writeJsonAtomic(options.sessionFilePath, {
      baseUrl,
      mcpUrl,
      token: kernelToken,
      pid: process.pid,
      updatedAt: new Date().toISOString(),
    });
  }

  return {
    port: boundPort,
    baseUrl,
    mcpUrl,
    kernelToken,
    getBoardUrl,
    getBoardToken,
    stop: async () => {
      for (const [ws, cleanup] of wsSubscriptions.entries()) {
        cleanup();
        ws.close();
      }
      wsSubscriptions.clear();
      wss.close();
      for (const session of mcpSessions.values()) {
        await session.close().catch(() => {});
      }
      mcpSessions.clear();
      await new Promise<void>((resolve) => server.close(() => resolve()));
      if (options.sessionFilePath) {
        await fs.unlink(options.sessionFilePath).catch(() => {});
      }
    },
  };
}
