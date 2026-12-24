import { randomUUID } from "node:crypto";
import type { DatabaseSync } from "node:sqlite";
import { kernelError } from "./types";

export interface WorkspaceItem {
  id: string;
  kind: "folder" | "board";
  name: string;
  parentId: string | null;
  position: number;
}

export const isId = (id: unknown): id is string =>
  typeof id === "string" && /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/.test(id);

export function itemName(value: string) {
  if (typeof value !== "string" || !value.trim() || value.includes("\0")) {
    throw kernelError("BAD_REQUEST", "名称不能为空或包含空字符。");
  }
  return value.trim();
}

// The catalog owns names and ordering. Board directories use IDs exclusively.
export class WorkspaceCatalog {
  readonly db: DatabaseSync;

  constructor(file: string, workspaceId: string, defaultBoardId: string, create = false, readOnly = false) {
    // V2/CLI hosts without node:sqlite can continue to open legacy projects.
    const sqlite = process.getBuiltinModule("node:sqlite");
    if (!sqlite) throw kernelError("INTERNAL_ERROR", "此运行环境缺少 node:sqlite，无法打开项目。");
    this.db = new sqlite.DatabaseSync(file, { readOnly });
    try {
      this.db.exec("PRAGMA trusted_schema=OFF; PRAGMA foreign_keys=ON;");
      if (create) {
        this.db.exec(`
          CREATE TABLE workspace (id TEXT PRIMARY KEY, defaultBoardId TEXT NOT NULL) STRICT;
          CREATE TABLE items (
            id TEXT PRIMARY KEY,
            kind TEXT NOT NULL CHECK (kind IN ('folder','board')),
            name TEXT NOT NULL,
            parentId TEXT REFERENCES items(id),
            position INTEGER NOT NULL CHECK (position >= 0)
          ) STRICT;
          CREATE INDEX by_parent ON items(parentId, position);
        `);
        this.db.prepare("INSERT INTO workspace VALUES (?, ?)").run(workspaceId, defaultBoardId);
        this.add("board", "画布 1", null, defaultBoardId);
      }
      const meta = this.db.prepare("SELECT * FROM workspace").get() as Record<string, unknown> | undefined;
      if (meta?.id !== workspaceId || meta.defaultBoardId !== defaultBoardId) {
        throw kernelError("CONFLICT", "项目清单与目录数据库不一致。");
      }
      this.validate(defaultBoardId);
    } catch (error) {
      this.db.close();
      throw error;
    }
  }

  transaction<T>(task: () => T) {
    this.db.exec("BEGIN IMMEDIATE");
    try {
      const result = task();
      this.db.exec("COMMIT");
      return result;
    } catch (error) {
      this.db.exec("ROLLBACK");
      throw error;
    }
  }

  close() {
    this.db.close();
  }

  list(): WorkspaceItem[] {
    return this.db.prepare("SELECT * FROM items ORDER BY parentId, position").all() as unknown as WorkspaceItem[];
  }

  private validate(defaultBoardId: string) {
    const all = new Map(this.list().map((item) => [item.id, item]));
    const invalid = () => kernelError("CONFLICT", "项目的画布清单无效，已保留原文件。");
    if (all.get(defaultBoardId)?.kind !== "board") throw invalid();
    const counts = new Map<string | null, number>();
    for (const item of all.values()) {
      const position = counts.get(item.parentId) ?? 0;
      if (
        !isId(item.id) ||
        !["board", "folder"].includes(item.kind) ||
        itemName(item.name) !== item.name ||
        item.position !== position
      )
        throw invalid();
      counts.set(item.parentId, position + 1);
      const seen = new Set([item.id]);
      let parent = item.parentId;
      while (parent !== null) {
        const folder = all.get(parent);
        if (folder?.kind !== "folder" || seen.has(parent)) throw invalid();
        seen.add(parent);
        parent = folder.parentId;
      }
    }
  }

  get(id: string) {
    const row = this.db.prepare("SELECT * FROM items WHERE id = ?").get(id) as WorkspaceItem | undefined;
    if (!row || !isId(row.id)) throw kernelError("NOT_FOUND", "找不到指定的画布或分组。");
    return row;
  }

  private checkParent(parentId: string | null, moving?: string) {
    const seen = new Set([moving]);
    while (parentId !== null) {
      const parent = this.get(parentId);
      if (parent.kind !== "folder" || seen.has(parentId)) {
        throw kernelError("BAD_REQUEST", "只能移入分组，且不能移入自身或下级分组。");
      }
      seen.add(parentId);
      parentId = parent.parentId;
    }
  }

  add(kind: WorkspaceItem["kind"], name: string, parentId: string | null, id: string = randomUUID()) {
    this.checkParent(parentId);
    return this.db
      .prepare(
        `INSERT INTO items(id,kind,name,parentId,position)
      SELECT ?,?,?,?,count(*) FROM items WHERE parentId IS ? RETURNING *`,
      )
      .get(id, kind, itemName(name), parentId, parentId) as unknown as WorkspaceItem;
  }

  rename(id: string, name: string) {
    this.get(id);
    this.db.prepare("UPDATE items SET name=? WHERE id=?").run(itemName(name), id);
  }

  // Position is the destination index after removing the item from its old position.
  move(id: string, parentId: string | null, index?: number) {
    const old = this.get(id);
    this.checkParent(parentId, id);
    const { size } = this.db
      .prepare("SELECT count(*) AS size FROM items WHERE parentId IS ? AND id<>?")
      .get(parentId, id) as { size: number };
    const position = index ?? size;
    if (!Number.isSafeInteger(position) || position < 0 || position > size) {
      throw kernelError("BAD_REQUEST", "目标位置超出分组范围。");
    }
    this.db.exec("BEGIN IMMEDIATE");
    try {
      this.db
        .prepare("UPDATE items SET position=position-1 WHERE parentId IS ? AND position>?")
        .run(old.parentId, old.position);
      this.db
        .prepare("UPDATE items SET position=position+1 WHERE parentId IS ? AND position>=? AND id<>?")
        .run(parentId, position, id);
      this.db.prepare("UPDATE items SET parentId=?, position=? WHERE id=?").run(parentId, position, id);
      this.db.exec("COMMIT");
    } catch (error) {
      this.db.exec("ROLLBACK");
      throw error;
    }
  }
}
