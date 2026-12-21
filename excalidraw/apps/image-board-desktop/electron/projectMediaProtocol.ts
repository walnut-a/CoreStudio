import { randomBytes } from "node:crypto";
import { constants } from "node:fs";
import fs from "node:fs/promises";
import http from "node:http";
import type { AddressInfo } from "node:net";
import path from "node:path";
import type { WebContents } from "electron";
import { previewMimeForFile } from "../src/shared/projectDocumentAsset";
import { resolveDocument } from "./project/documentAssets";
import { sourceIdFromAsset } from "../src/shared/linkedDirectories";
import { getLinkedStore } from "./project/linkedDirectories";

const resolveMedia = (project: string, asset: string) => {
  const id = sourceIdFromAsset(asset);
  return id
    ? getLinkedStore(project).resolve(id)
    : resolveDocument(project, asset);
};

type MediaEntry = {
  projectPath: string;
  asset: string;
  mime: string;
  contentsId: number;
};

const entriesByToken = new Map<string, MediaEntry>();
const tokenByOwnerAsset = new Map<string, string>();
const cleanupBound = new WeakSet<WebContents>();

export function parseByteRange(
  header: string | null,
  totalSize: number,
): { start: number; end: number } | "invalid" | null {
  if (!header) return null;
  const match = /^bytes=(\d*)-(\d*)$/i.exec(header.trim());
  if (!match) return "invalid";
  const [, rawStart, rawEnd] = match;
  if (!rawStart && !rawEnd) return "invalid";
  if (totalSize <= 0) return "invalid";
  if (!rawStart) {
    const suffix = Number(rawEnd);
    if (!Number.isFinite(suffix) || suffix <= 0) return "invalid";
    const start = Math.max(0, totalSize - suffix);
    return { start, end: totalSize - 1 };
  }
  const start = Number(rawStart);
  const end = rawEnd ? Math.min(totalSize - 1, Number(rawEnd)) : totalSize - 1;
  if (
    !Number.isFinite(start) ||
    !Number.isFinite(end) ||
    start < 0 ||
    start >= totalSize ||
    end < start
  ) {
    return "invalid";
  }
  return { start, end };
}

let serverPromise: Promise<{ server: http.Server; port: number }> | null = null;

function ensureMediaServer() {
  if (serverPromise) return serverPromise;
  serverPromise = new Promise((resolve, reject) => {
    const server = http.createServer(async (req, res) => {
      const corsHeaders: Record<string, string> = {
        "Access-Control-Allow-Origin": "*",
        "Access-Control-Allow-Methods": "GET, HEAD, OPTIONS",
        "Access-Control-Allow-Headers": "Range",
        "Access-Control-Expose-Headers":
          "Content-Range, Accept-Ranges, Content-Length, Content-Type",
        "Cross-Origin-Resource-Policy": "cross-origin",
        "X-Content-Type-Options": "nosniff",
      };
      if (req.method === "OPTIONS") {
        res.writeHead(204, corsHeaders);
        res.end();
        return;
      }
      if (req.method !== "GET" && req.method !== "HEAD") {
        res.writeHead(405, corsHeaders);
        res.end();
        return;
      }
      const url = URL.parse(req.url ?? "/", "http://127.0.0.1");
      if (!url) {
        res.writeHead(400, corsHeaders);
        res.end();
        return;
      }
      const token = url.pathname.split("/").filter(Boolean)[0];
      const entry = token ? entriesByToken.get(token) : undefined;
      if (!entry) {
        res.writeHead(404, corsHeaders);
        res.end();
        return;
      }
      let handle: fs.FileHandle | null = null;
      let streaming = false;
      try {
        const target = await resolveMedia(entry.projectPath, entry.asset);
        handle = await fs.open(
          target,
          constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK,
        );
        const info = await handle.stat();
        if (!info.isFile()) throw new Error("Not a regular file");
        const total = info.size;
        const baseHeaders: Record<string, string> = {
          ...corsHeaders,
          "Content-Type": entry.mime,
          "Accept-Ranges": "bytes",
          "Cache-Control": sourceIdFromAsset(entry.asset)
            ? "no-store"
            : "private, max-age=60",
        };
        if (req.method === "HEAD") {
          if (res.destroyed) return;
        res.writeHead(200, {
            ...baseHeaders,
            "Content-Length": String(total),
          });
          res.end();
          return;
        }
        const rangeHeader =
          typeof req.headers.range === "string" ? req.headers.range : null;
        const parsed = parseByteRange(rangeHeader, total);
        if (parsed === "invalid") {
          res.writeHead(416, {
            ...corsHeaders,
            "Content-Range": `bytes */${total}`,
          });
          res.end();
          return;
        }
        if (parsed) {
          if (res.destroyed) return;
          const length = parsed.end - parsed.start + 1;
          res.writeHead(206, {
            ...baseHeaders,
            "Content-Range": `bytes ${parsed.start}-${parsed.end}/${total}`,
            "Content-Length": String(length),
          });
          streaming = true;
          const stream = handle.createReadStream({
            start: parsed.start,
            end: parsed.end,
            autoClose: true,
          });
          stream.on("error", () => {
            if (!res.destroyed) res.destroy();
          });
          res.on("close", () => {
            stream.destroy();
          });
          stream.pipe(res);
          return;
        }
        if (res.destroyed) return;
        res.writeHead(200, {
          ...baseHeaders,
          "Content-Length": String(total),
        });
        streaming = true;
        const stream = handle.createReadStream({ autoClose: true });
        stream.on("error", () => {
          if (!res.destroyed) res.destroy();
        });
        res.on("close", () => {
          stream.destroy();
        });
        stream.pipe(res);
      } catch {
        if (!res.headersSent) {
          res.writeHead(404, corsHeaders);
          res.end();
        }
      } finally {
        if (handle && !streaming) {
          await handle.close().catch(() => {});
        }
      }
    });
    server.once("error", (err) => {
      serverPromise = null;
      reject(err);
    });
    server.listen(0, "127.0.0.1", () => {
      server.unref();
      const addr = server.address() as AddressInfo;
      resolve({ server, port: addr.port });
    });
  });
  return serverPromise;
}

export async function openProjectMediaUrl(
  owner: WebContents,
  projectPath: string,
  asset: string,
) {
  const resolved = await resolveMedia(projectPath, asset);
  const mime = previewMimeForFile(resolved);
  if (!mime) throw new Error("该文件不支持内嵌媒体预览");
  const { port } = await ensureMediaServer();
  if (owner.isDestroyed?.()) throw new Error("窗口已关闭");
  const compositeKey = `${owner.id}\0${projectPath}\0${asset}`;
  let token = tokenByOwnerAsset.get(compositeKey);
  if (!token) {
    token = randomBytes(24).toString("hex");
    tokenByOwnerAsset.set(compositeKey, token);
  }
  entriesByToken.set(token, {
    projectPath,
    asset,
    mime,
    contentsId: owner.id,
  });
  if (!cleanupBound.has(owner)) {
    cleanupBound.add(owner);
    const ownerId = owner.id;
    owner.once("destroyed", () => {
      for (const [key, item] of entriesByToken) {
        if (item.contentsId === ownerId) entriesByToken.delete(key);
      }
      for (const [comp, tok] of tokenByOwnerAsset) {
        if (comp.startsWith(`${ownerId}\0`) || !entriesByToken.has(tok)) {
          tokenByOwnerAsset.delete(comp);
        }
      }
    });
  }
  const filename = encodeURIComponent(path.basename(resolved));
  return `http://127.0.0.1:${port}/${token}/${filename}`;
}
