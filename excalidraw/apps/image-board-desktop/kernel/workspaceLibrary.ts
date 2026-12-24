import { createHash, randomUUID } from "node:crypto";
import type { DatabaseSync } from "node:sqlite";
import fs from "node:fs/promises";
import path from "node:path";
import { cardOf, htmlCard, imageCard, noteCard } from "./cards";
import {
  copyFileVerifiedNoFollow,
  EXT_BY_IMAGE_MIME,
  openRegularFileNoFollow,
  readHandleBounded,
} from "./fsSafe";
import { kernelError, type ImageRecord, type ImageRecordMap, type SceneElement } from "./types";

export type LibraryAsset = {
  id: string;
  name: string;
  kind: "image" | "html" | "markdown" | "text";
  bundle?: string;
  record?: ImageRecord;
  text?: string;
  size?: number;
  favorite?: boolean;
};
export const hash = (data: Buffer | string) => createHash("sha256").update(data).digest("hex");
export const pagePattern = /^(?:bundle-([a-f0-9]{64})-)?([a-f0-9]{64})\.html$/;

// File identity controls physical storage. Keep distinct generation settings on separate library records.
export function imageIdentity(digest: string, record: ImageRecord, source?: string) {
  const lineage = record.parentFileId || record.referenceFileIds?.length || record.referenceCrops;
  return hash(
    JSON.stringify([
      digest,
      record.fileName,
      record.sourceType,
      record.generationJobId,
      record.prompt,
      record.negativePrompt,
      record.model,
      record.provider,
      record.seed,
      record.generationOrigin,
      record.aspectRatio,
      record.resolution,
      record.parentFileId,
      record.referenceFileIds,
      record.referenceCrops,
      lineage ? source : null,
    ]),
  );
}

export function describeAsset(el: SceneElement, images: ImageRecordMap): LibraryAsset | undefined {
  if (el.type === "image" && el.fileId) {
    const record = images[el.fileId];
    if (record) return { kind: "image", id: record.fileId, name: record.fileName || record.fileId, record };
  }
  const card = cardOf(el);
  if (!card) return;
  if (card.kind === "html") {
    const match = pagePattern.exec(card.assetRef);
    if (match)
      return {
        id: card.assetRef,
        kind: "html",
        name: card.title,
        bundle: match[1],
        size: Number(el.customData?.size) || 0,
      };
  } else if ("markdown" in card && typeof card.markdown === "string") {
    const bundle = card.documentBundle;
    return {
      kind: card.kind,
      id: hash(JSON.stringify([card.kind, card.markdown, bundle])),
      text: card.markdown,
      name: card.title,
      bundle,
    };
  }
}

export function instance(asset: LibraryAsset) {
  if (asset.record) return imageCard(asset.record);
  if (asset.kind === "html")
    return htmlCard({
      name: asset.name,
      assetRef: asset.id,
      size: asset.size!,
      sha256: pagePattern.exec(asset.id)![2],
    });
  const el = noteCard(asset.text!, asset.name, asset.kind === "text" ? "text" : "markdown");
  if (asset.bundle) el.customData = { ...el.customData, documentBundle: asset.bundle };
  return el;
}

export class WorkspaceLibrary {
  constructor(
    readonly root: string,
    private db: DatabaseSync,
    private notify?: () => void,
    readOnly = false,
  ) {
    if (readOnly) return;
    db.exec(`CREATE TABLE IF NOT EXISTS assets (id TEXT PRIMARY KEY, data TEXT NOT NULL, trashed INTEGER DEFAULT 0, favorite INTEGER DEFAULT 0);
      CREATE TABLE IF NOT EXISTS imports (source TEXT PRIMARY KEY, board TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS access (board TEXT PRIMARY KEY, enabled INTEGER NOT NULL);`);
  }

  enabled(board: string) {
    return (
      (
        this.db.prepare("SELECT enabled FROM access WHERE board=?").get(board) as
          | { enabled: number }
          | undefined
      )?.enabled !== 0
    );
  }
  allow(board: string, enabled: boolean) {
    this.db.prepare("INSERT OR REPLACE INTO access VALUES (?,?)").run(board, +enabled);
  }

  find(id: string): LibraryAsset | undefined {
    const row = this.db.prepare("SELECT data FROM assets WHERE id=? AND trashed=0").get(id) as
      | { data: string }
      | undefined;
    return row ? (JSON.parse(row.data) as LibraryAsset) : undefined;
  }
  get(id: string) {
    const asset = this.find(id);
    if (!asset) throw kernelError("NOT_FOUND", "素材不存在或已移入回收站。");
    return asset;
  }
  page(page: number, trash: boolean, favorite: boolean, query: string) {
    const rows = this.db
      .prepare(
        `SELECT id,json_extract(data,'$.name') AS name,
       json_extract(data,'$.kind') AS kind,favorite FROM assets
       WHERE trashed=? AND (?=0 OR favorite=1) AND instr(lower(json_extract(data,'$.name')),lower(?))>0
       ORDER BY rowid DESC LIMIT 49 OFFSET ?`,
      )
      .all(+trash, +favorite, query.trim(), page * 48) as {
      id: string;
      name: string;
      kind: string;
      favorite: number;
    }[];
    return rows.map((row) => ({ ...row, favorite: !!row.favorite }));
  }
  list(trash = false): LibraryAsset[] {
    return (
      this.db.prepare("SELECT data,favorite FROM assets WHERE trashed=? ORDER BY rowid DESC").all(+trash) as {
        data: string;
        favorite: number;
      }[]
    ).map((row) => ({ ...JSON.parse(row.data), favorite: !!row.favorite }));
  }
  flag(id: string, field: "favorite" | "trashed", value: boolean) {
    if (
      !this.db
        .prepare("UPDATE assets SET " + (field === "favorite" ? "favorite" : "trashed") + "=? WHERE id=?")
        .run(+value, id).changes
    )
      throw kernelError("NOT_FOUND", "未找到素材。");
    this.changed();
  }
  private pending = false;
  private changed() {
    if (this.pending || !this.notify) return;
    this.pending = true;
    queueMicrotask(() => {
      this.pending = false;
      this.notify?.();
    });
  }
  register(asset: LibraryAsset) {
    const result = this.db
      .prepare("INSERT INTO assets(id,data) VALUES(?,?) ON CONFLICT(id) DO UPDATE SET trashed=0 WHERE trashed=1")
      .run(asset.id, JSON.stringify(asset));
    if (result.changes) this.changed();
  }
  images(elements: SceneElement[]) {
    const records: ImageRecordMap = {};
    for (const e of elements)
      if (e.type === "image" && e.fileId && !e.isDeleted && !records[e.fileId]) {
        const record = this.get(e.fileId).record;
        if (!record || !/^assets\/objects\/[a-f0-9]{64}\.[a-z0-9]+$/.test(record.assetPath))
          throw kernelError("CONFLICT", "图片记录异常。");
        records[e.fileId] = record;
      }
    return records;
  }

  async directory() {
    const base = path.join(this.root, "assets");
    if ((await fs.realpath(base)) !== base) throw kernelError("FORBIDDEN", "素材目录异常。");
    const dir = path.join(base, "objects");
    await fs.mkdir(dir, { recursive: true });
    if ((await fs.realpath(dir)) !== dir) throw kernelError("FORBIDDEN", "素材目录异常。");
    return dir;
  }

  // A complete temporary file is linked into the object store only if absent.
  async put(source: string | Buffer, ext: string, limit: number, expected?: string) {
    if (!/^\.[a-z0-9]+$/.test(ext)) throw kernelError("BAD_REQUEST", "无效的素材类型。");
    const dir = await this.directory();
    const tmp = path.join(dir, "." + randomUUID());
    try {
      const { sha256, byteLength } = Buffer.isBuffer(source)
        ? await fs
            .writeFile(tmp, source, { flag: "wx" })
            .then(() => ({ sha256: hash(source), byteLength: source.length }))
        : await copyFileVerifiedNoFollow(source, tmp, { maxBytes: limit, expectedSha256: expected });
      if (byteLength > limit || (expected && expected !== sha256))
        throw kernelError("CONFLICT", "素材内容已变化。");
      const key = sha256 + ext;
      const target = path.join(dir, key);
      try {
        await fs.link(tmp, target);
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code !== "EEXIST") throw error;
        const { handle } = await openRegularFileNoFollow(target);
        try {
          if (hash(await readHandleBounded(handle, limit)) !== sha256)
            throw kernelError("CONFLICT", "素材已被外部改动。");
        } finally {
          await handle.close();
        }
      }
      return { sha256, byteLength, assetPath: "assets/objects/" + key };
    } finally {
      await fs.unlink(tmp).catch(() => {});
    }
  }

  async image(source: string | Buffer, record: ImageRecord, limit: number) {
    const obj = await this.put(source, EXT_BY_IMAGE_MIME[record.mimeType] ?? ".png", limit);
    const fileId = imageIdentity(obj.sha256, record);
    return { ...record, fileId, contentHash: obj.sha256, assetPath: obj.assetPath };
  }
  async html(source: string | Buffer, name: string, limit: number, bundle?: string) {
    const { sha256, byteLength: size } = await this.put(source, ".html", limit);
    if (!size) throw kernelError("BAD_REQUEST", "HTML 不能为空。");
    const assetRef = (bundle ? "bundle-" + bundle + "-" : "") + sha256 + ".html";
    return { sha256, size, assetRef, name };
  }
}
