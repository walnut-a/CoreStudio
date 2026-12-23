import fs from "node:fs/promises";
import type { ServerResponse } from "node:http";
import type { AssetPipeline } from "./assetPipeline";
import type { ProjectRoom } from "./roomHub";
import { kernelError } from "./types";
import { MAX_THUMBS, MAX_THUMB_BYTES, THUMB_BATCH_TYPE, THUMB_TYPES, type ThumbKey } from "../thumbnailBatch";

function parseKeys(value: string | null): ThumbKey[] {
  const invalid = () => kernelError("BAD_REQUEST", "Invalid thumbnail selection.");
  if (!value || value.length > 8192) throw invalid();
  let keys: unknown;
  try { keys = JSON.parse(value); } catch { throw invalid(); }
  if (!Array.isArray(keys) || !keys.length || keys.length > MAX_THUMBS) throw invalid();
  const seen = new Set<string>();
  for (const key of keys) {
    if (!Array.isArray(key) || key.length !== 2) throw invalid();
    const [id, hash] = key;
    if (typeof id !== "string" || !/^[a-zA-Z0-9_-]{1,128}$/.test(id) || seen.has(id) ||
        !(hash === null || (typeof hash === "string" && /^[a-f\d]{64}$/i.test(hash)))) throw invalid();
    seen.add(id);
  }
  return keys;
}

export async function sendThumbnails(room: ProjectRoom, assets: AssetPipeline, url: URL, res: ServerResponse) {
  if (url.searchParams.get("room") !== room.roomId) throw kernelError("CONFLICT", "Project room changed.");
  const keys = parseKeys(url.searchParams.get("items"));
  const header = Buffer.alloc(keys.length * 4);
  const parts = keys.map(() => Buffer.alloc(0));
  const active = () => !room.closed && !res.destroyed;
  let cursor = 0;
  // Two loader lanes, each with at most three simultaneous disk reads.
  async function readNext() {
    while (active() && cursor < keys.length) {
      const index = cursor++;
      const [id, hash] = keys[index];
      if (!Object.prototype.hasOwnProperty.call(room.data.imageRecords, id)) continue;
      const record = room.data.imageRecords[id];
      if ((record.contentHash ?? null) !== hash) continue;
      try {
        const asset = await assets.resolveAsset(room, id, "thumb");
        const type = THUMB_TYPES.indexOf(asset.mimeType);
        if (!active() || type < 0 || asset.actualRendition !== "thumb" ||
            !asset.size || asset.size > MAX_THUMB_BYTES) continue;
        const file = await fs.open(asset.filePath, "r");
        try {
          const bytes = Buffer.alloc(asset.size);
          const result = await file.read(bytes, 0, bytes.length, 0);
          if (result.bytesRead !== bytes.length || room.data.imageRecords[id] !== record) continue;
          parts[index] = bytes;
          header.writeUInt32BE((type << 24) | bytes.length, index * 4);
        } finally { await file.close(); }
      } catch {
        // Missing, changed or unsupported entries take the existing single-file path.
      }
    }
  }
  await Promise.all([readNext(), readNext(), readNext()]);
  if (res.destroyed) return;
  if (room.closed) throw kernelError("CONFLICT", "Project room closed.");
  const cacheable = parts.every((part, i) => part.length && keys[i][1]);
  res.writeHead(200, {
    "Content-Type": THUMB_BATCH_TYPE,
    "Content-Length": parts.reduce((sum, part) => sum + part.length, header.length),
    "Cache-Control": cacheable ? "private, max-age=31536000, immutable" : "no-store",
  });
  res.write(header);
  for (const part of parts) if (part.length) res.write(part);
  res.end();
}
