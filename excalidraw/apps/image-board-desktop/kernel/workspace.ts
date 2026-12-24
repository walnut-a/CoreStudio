import type { ImportedBoard, ObjectFile } from "./workspaceMigration";
import { createHash, randomUUID } from "node:crypto";
import fs from "node:fs/promises";
import path from "node:path";
import { isSensitivePath, writeBufferAtomic, writeJsonAtomic } from "./fsSafe";
import { acquireProjectLease } from "./projectLease";
import { createEmptyScene, DEFAULT_SCENE_FILE, readStable, verifyRevision } from "./projectStore";
import { ProjectRoom } from "./roomHub";
import { validElements, type ScenePatch } from "./scenePatch";
import { WorkspaceLibrary, describeAsset, instance, type LibraryAsset } from "./workspaceLibrary";
import { kernelError, type SceneDocument, type SceneElement, type ImageRecordMap } from "./types";
import { isId, itemName, WorkspaceCatalog, type WorkspaceItem } from "./workspaceCatalog";

type Seed = {
  trash: LibraryAsset[];
  items: WorkspaceItem[];
  boards: ImportedBoard[];
  objects: Map<string, ObjectFile>;
  checks: (() => Promise<unknown>)[];
};

interface Manifest {
  formatVersion: 1;
  workspaceId: string;
  name: string;
  defaultBoardId: string;
}

const MANIFEST = "workspace.json";
const CATALOG = "catalog.sqlite";
const digest = (text: string) => createHash("sha256").update(text).digest("hex");
const changed = () => kernelError("CONFLICT", "项目已移动或文件已被替换，已停止写入。");

async function identity(file: string, directory = false) {
  const stat = await fs.lstat(file, { bigint: true });
  if (directory ? !stat.isDirectory() : !stat.isFile() || stat.nlink !== 1n) throw changed();
  return `${stat.dev}:${stat.ino}`;
}

async function checkDirectory(dir: string) {
  if ((await fs.realpath(dir)) !== dir) throw changed();
  return identity(dir, true);
}

function parseJson(text: string) {
  try {
    return JSON.parse(text);
  } catch {
    throw kernelError("BAD_REQUEST", "文件不是有效的 JSON，已保留原件。");
  }
}

async function writeNewBoard(root: string, workspaceId: string, boardId: string) {
  const dir = path.join(root, "boards", boardId);
  await fs.mkdir(dir);
  const owner = await checkDirectory(dir);
  const cleanup = async () => {
    // Never recursively remove a replaced directory or unrelated files.
    if ((await checkDirectory(dir).catch(() => null)) !== owner) return;
    for (const file of ["board.json", DEFAULT_SCENE_FILE]) {
      await fs.unlink(path.join(dir, file)).catch(() => {});
    }
    await fs.rmdir(dir).catch(() => {});
  };
  try {
    await fs.writeFile(
      path.join(dir, "board.json"),
      JSON.stringify({ formatVersion: 1, workspaceId, boardId }),
      {
        flag: "wx",
      },
    );
    await fs.writeFile(path.join(dir, DEFAULT_SCENE_FILE), JSON.stringify(createEmptyScene()), {
      flag: "wx",
    });
    return cleanup;
  } catch (error) {
    await cleanup();
    throw error;
  }
}

// A room owns one scene file. Changing the name or parent only updates the catalog.
export class BoardRoom extends ProjectRoom {
  private constructor(
    readonly workspaceId: string,
    override readonly library: WorkspaceLibrary,
    name: string,
    readonly boardId: string,
    scene: SceneDocument,
    private readonly file: string,
    private revision: string,
    private baseline: string,
    private readonly checkOwner: () => Promise<void>,
    debounceMs?: number,
  ) {
    super(
      {
        scene,
        projectPath: library.root,
        imageRecords: library.images(scene.elements),
        meta: {
          name,
          formatVersion: 3,
          appVersion: "2",
          projectId: boardId,
          stableBoardId: boardId,
          createdAt: "",
          updatedAt: "",
          sceneFile: DEFAULT_SCENE_FILE,
          imageRecordsFile: "catalog.sqlite",
          assetsDir: "assets",
          exportsDir: "exports",
          agentAccess: { enabled: library.enabled(boardId) },
          workspaceId,
        },
      },
      null,
      debounceMs,
    );
    this.subscribe((event) => {
      if (event.type === "generation.updated") this.retryClose?.();
    });
  }

  // Desktop tabs stay open across viewport disconnects. Background-only rooms
  // (transfer, recovery or MCP) can be released with the last tab.
  background = false;
  retryClose?: () => void;

  get projectId() {
    return this.boardId;
  }

  static async load(
    library: WorkspaceLibrary,
    name: string,
    workspaceId: string,
    boardId: string,
    checkRoot: () => Promise<void>,
    debounceMs?: number,
  ) {
    const root = library.root;
    if (!isId(boardId)) throw kernelError("BAD_REQUEST", "画布标识无效。");
    const dir = path.join(root, "boards", boardId);
    const dirId = await checkDirectory(dir);
    const metaFile = path.join(dir, "board.json");
    const meta = await readStable(metaFile);
    const info = parseJson(meta.text);
    if (info?.formatVersion !== 1 || info.workspaceId !== workspaceId || info.boardId !== boardId) throw changed();
    const file = path.join(dir, DEFAULT_SCENE_FILE);
    const { text, revision } = await readStable(file);
    const scene = parseJson(text);
    if (
      scene?.type !== "excalidraw" ||
      !validElements(scene.elements) ||
      !scene.appState ||
      typeof scene.appState !== "object" ||
      Array.isArray(scene.appState) ||
      !scene.files ||
      typeof scene.files !== "object" ||
      Array.isArray(scene.files)
    ) {
      throw kernelError("BAD_REQUEST", "画布文件损坏，已保留原件。");
    }
    const checkOwner = async () => {
      await checkRoot();
      if ((await checkDirectory(dir)) !== dirId) throw changed();
      await verifyRevision(metaFile, meta.revision);
    };
    await checkOwner();
    return new BoardRoom(
      workspaceId,
      library,
      name,
      boardId,
      scene,
      file,
      revision,
      digest(text),
      checkOwner,
      debounceMs,
    );
  }

  private readonly dirtyAssets = new Set<string>();
  private readonly prepared = new Map<string, ImageRecordMap[string]>();
  override async mergeImageRecords(records: ImageRecordMap) {
    for (const record of Object.values(records)) this.prepared.set(record.fileId, record);
    await super.mergeImageRecords(records);
  }

  override updateScene(patch: ScenePatch, origin: string, baseSeq = this.seq, images?: ImageRecordMap) {
    if (!validElements(patch.upsert)) throw kernelError("BAD_REQUEST", "画布元素无效。");
    for (const el of patch.upsert)
      if (
        el.type === "image" &&
        el.fileId &&
        !el.isDeleted &&
        !images?.[el.fileId] &&
        !this.data.imageRecords[el.fileId]
      )
        throw kernelError("BAD_REQUEST", "图片不属于当前画布。");
    const next = super.updateScene(patch, origin, baseSeq, images);
    for (const el of patch.upsert) this.dirtyAssets.add(el.id);
    return next;
  }

  protected async assertCurrent() {
    await this.checkOwner();
    try {
      await verifyRevision(this.file, this.revision);
    } catch {
      // The user can restore an externally changed file and retry the dirty edit.
      const restored = await readStable(this.file).catch(() => null);
      if (!restored || digest(restored.text) !== this.baseline) throw changed();
      this.revision = restored.revision;
    }
  }

  protected async persist(writeScene: boolean) {
    await this.assertCurrent();
    this.library.allow(this.boardId, this.data.meta.agentAccess?.enabled !== false);
    for (const record of this.prepared.values()) {
      this.library.register({
        id: record.fileId,
        name: record.fileName || record.fileId,
        kind: "image",
        record,
      });
    }
    this.prepared.clear();
    if (!writeScene) return;
    for (const el of this.data.scene.elements)
      if (!el.isDeleted && this.dirtyAssets.has(el.id)) {
        const asset = describeAsset(el, this.data.imageRecords);
        if (asset) this.library.register(asset);
      }
    this.dirtyAssets.clear();
    const text = JSON.stringify(this.data.scene);
    await this.assertCurrent();
    await writeBufferAtomic(this.file, text, () => this.assertCurrent());
    const saved = await readStable(this.file);
    if (saved.text !== text) throw changed();
    this.revision = saved.revision;
    this.baseline = digest(text);
  }
}

class SerialQueue {
  private tail = Promise.resolve();

  run<T>(task: () => Promise<T>): Promise<T> {
    const result = this.tail.then(task);
    this.tail = result.then(
      () => {},
      () => {},
    );
    return result;
  }
}

export class Workspace {
  readonly library: WorkspaceLibrary;
  private readonly rooms = new Map<string, BoardRoom>();
  private readonly queue = new SerialQueue();
  private closed = false;

  constructor(
    readonly root: string,
    private readonly meta: Manifest,
    private readonly catalog: WorkspaceCatalog,
    private readonly checkRoot: () => Promise<void>,
    private readonly release: () => void,
    private readonly debounceMs?: number,
    readOnly = false,
  ) {
    this.library = new WorkspaceLibrary(
      root,
      catalog.db,
      () => {
        for (const room of this.rooms.values())
          room.emit({ type: "library.updated", projectId: room.projectId });
      },
      readOnly,
    );
    if (readOnly) {
      if (
        catalog.db.prepare("SELECT 1 FROM pending_moves LIMIT 1").get() ||
        catalog.db.prepare("SELECT 1 FROM pending_imports LIMIT 1").get()
      )
        throw kernelError("CONFLICT", "请先打开原项目完成恢复。");
      return;
    }
    catalog.db
      .exec(`CREATE TABLE IF NOT EXISTS pending_moves(id TEXT PRIMARY KEY,source TEXT,target TEXT,beforeHash TEXT,afterHash TEXT,ids TEXT);
      CREATE TABLE IF NOT EXISTS pending_imports(id TEXT PRIMARY KEY);`);
  }

  notifyLinked() {
    for (const room of this.rooms.values()) room.emit({ type: "linked.updated", projectId: room.projectId });
  }

  async recover() {
    const db = this.catalog.db;
    // A batch only becomes visible when its catalog transaction commits.
    // Keep uncommitted files isolated for inspection, never delete shared objects.
    for (const row of db.prepare("SELECT id FROM pending_imports").all() as { id: string }[]) {
      if (!isId(row.id) || this.list().some((i) => i.id === row.id)) throw changed();
      const dir = path.join(this.root, "boards", row.id);
      if (
        await fs.lstat(dir).catch((e) => {
          if (e.code !== "ENOENT") throw e;
        })
      ) {
        await checkDirectory(dir);
        const owner = parseJson((await readStable(path.join(dir, "board.json"))).text);
        if (owner.workspaceId !== this.id || owner.boardId !== row.id) throw changed();
        await fs.rename(dir, path.join(this.root, "boards", ".unpublished-" + randomUUID()));
      }
      db.prepare("DELETE FROM pending_imports WHERE id=?").run(row.id);
    }
    const moves = db.prepare("SELECT * FROM pending_moves").all() as Record<string, string>[];
    for (const row of moves) {
      const source = await this.openBoard(row.source, undefined, true),
        target = await this.openBoard(row.target, undefined, true);
      // Complete only an exact, unchanged pair. An edit after the crash wins.
      if (
        row.source !== row.target &&
        digest(JSON.stringify(source.data.scene)) === row.beforeHash &&
        digest(JSON.stringify(target.data.scene)) === row.afterHash
      ) {
        const ids = new Set<string>(parseJson(row.ids));
        const elements = source.data.scene.elements.filter((el) => ids.has(el.id));
        await this.finishMove(source, elements);
      }
      db.prepare("DELETE FROM pending_moves WHERE id=?").run(row.id);
    }
  }
  private async finishMove(source: BoardRoom, items: SceneElement[]) {
    source.updateScene(
      { remove: [], upsert: items.map((el) => ({ ...el, isDeleted: true, version: (el.version ?? 1) + 1 })) },
      "workspace:move",
      source.seq,
    );
    await source.flush();
  }

  get id() {
    return this.meta.workspaceId;
  }
  get name() {
    return this.meta.name;
  }
  get defaultBoardId() {
    return this.meta.defaultBoardId;
  }

  private ensureOpen() {
    if (this.closed) throw kernelError("CONFLICT", "项目已关闭。");
  }

  list() {
    this.ensureOpen();
    return this.catalog.list();
  }

  private run<T>(task: () => T | Promise<T>) {
    return this.queue.run(async () => {
      this.ensureOpen();
      await this.checkRoot();
      return task();
    });
  }

  assertCurrent() {
    return this.run(() => undefined);
  }

  createFolder(name: string, parentId: string | null = null) {
    return this.run(() => this.catalog.add("folder", name, parentId));
  }

  rename(id: string, name: string) {
    return this.run(() => {
      this.catalog.rename(id, name);
      const room = this.rooms.get(id);
      if (room) room.data.meta.name = name.trim();
    });
  }

  move(id: string, parentId: string | null, index?: number) {
    return this.run(() => this.catalog.move(id, parentId, index));
  }

  createBoard(name: string, parentId: string | null = null) {
    return this.run(async () => {
      const id = randomUUID();
      const cleanup = await writeNewBoard(this.root, this.id, id);
      try {
        const room = await BoardRoom.load(this.library, name, this.id, id, this.checkRoot, this.debounceMs);
        // Files must be readable before this board can become visible.
        this.catalog.add("board", name, parentId, id);
        this.rooms.set(id, room);
        return room;
      } catch (error) {
        await cleanup();
        throw error;
      }
    });
  }

  openBoard(id: string, attempt?: string, background = false) {
    return this.run(async () => {
      if (this.catalog.get(id).kind !== "board") throw kernelError("BAD_REQUEST", "分组不能作为画布打开。");
      const current = this.rooms.get(id);
      if (current && !current.closed) {
        await current.assertWritable();
        if (!background) {
          current.background = false;
          current.retryClose = undefined;
          current.reserve(attempt);
        }
        return current;
      }
      const room = await BoardRoom.load(
        this.library,
        this.catalog.get(id).name,
        this.id,
        id,
        this.checkRoot,
        this.debounceMs,
      );
      room.background = background;
      room.reserve(attempt, true);
      this.rooms.set(id, room);
      return room;
    });
  }

  // Read inactive boards without publishing rooms, changing history or flushing an edit.
  readBoards() {
    return this.run(async () => {
      const boards = new Map<string, BoardRoom>();
      for (const item of this.list()) {
        if (item.kind !== "board") continue;
        const room =
          this.rooms.get(item.id) ??
          (await BoardRoom.load(this.library, item.name, this.id, item.id, this.checkRoot));
        boards.set(item.id, room);
      }
      return boards;
    });
  }

  imported(key: string) {
    return !!this.catalog.db.prepare("SELECT board FROM imports WHERE source=?").get(key);
  }
  publishImport(boards: ImportedBoard[], items: WorkspaceItem[]) {
    return this.run(async () => {
      const cleanups: (() => Promise<void>)[] = [];
      try {
        for (const board of boards) {
          this.catalog.db.prepare("INSERT INTO pending_imports VALUES (?)").run(board.id);
          cleanups.push(await writeNewBoard(this.root, this.id, board.id));
          const file = path.join(this.root, "boards", board.id, DEFAULT_SCENE_FILE);
          const data = JSON.stringify(board.scene);
          await writeBufferAtomic(file, data, this.checkRoot);
          if ((await readStable(file)).text !== data) throw changed();
        }
        await this.checkRoot();
        return this.catalog.transaction(() => {
          for (const item of items) this.catalog.add(item.kind, item.name, item.parentId, item.id);
          return boards.map((board) => {
            this.catalog.db.prepare("DELETE FROM pending_imports WHERE id=?").run(board.id);
            this.catalog.db.prepare("INSERT INTO imports VALUES(?,?)").run(board.source, board.id);
            for (const asset of board.assets) this.library.register(asset);
            this.library.allow(board.id, board.enabled);
            return board.id;
          });
        });
      } catch (error) {
        for (const cleanup of cleanups) await cleanup();
        throw error;
      }
    });
  }

  room(id: string) {
    return this.rooms.get(id);
  }
  async place(boardId: string, assetId: string, x?: number, y?: number) {
    const board = await this.openBoard(boardId);
    const asset = this.library.get(assetId);
    const el = instance(asset);
    el.x =
      x ?? Math.max(0, ...board.data.scene.elements.filter((e) => !e.isDeleted).map((e) => e.x + e.width + 48));
    el.y = y ?? 0;
    board.appendElements([el], "library", undefined, asset.record ? { [asset.id]: asset.record } : undefined);
    await board.flush();
    return el;
  }
  async search(query: string) {
    const hits: { boardId: string; name: string; elementId?: string; title: string }[] = [];
    const key = query.trim().toLocaleLowerCase();
    if (!key) return hits;
    for (const item of this.list())
      if (item.kind === "board") {
        if (item.name.toLocaleLowerCase().includes(key))
          hits.push({ boardId: item.id, name: item.name, title: item.name });
        const room =
          this.rooms.get(item.id) ??
          (await BoardRoom.load(this.library, item.name, this.id, item.id, this.checkRoot));
        for (const el of room.data.scene.elements)
          if (!el.isDeleted) {
            const asset = describeAsset(el, room.data.imageRecords);
            const title = String(asset?.name ?? el.text ?? el.name ?? "");
            if ((title + " " + (asset?.text ?? "")).toLocaleLowerCase().includes(key))
              hits.push({ boardId: item.id, elementId: el.id, name: item.name, title: title.slice(0, 80) });
          }
      }
    return hits;
  }
  async transfer(from: string, to: string, ids: string[], move = false) {
    if (from === to || !ids.length) throw kernelError("BAD_REQUEST", "请选择对象和另一张画布。");
    const a = await this.openBoard(from, undefined, true),
      b = await this.openBoard(to, undefined, true);
    await a.flush();
    await b.flush();
    const selection = new Set(ids);
    const live = a.data.scene.elements.filter((el) => !el.isDeleted);
    const children = new Map<string, string[]>();
    for (const e of live)
      for (const parent of [e.frameId, e.containerId]) {
        if (typeof parent !== "string") continue;
        const list = children.get(parent) ?? [];
        list.push(e.id);
        children.set(parent, list);
      }
    for (const id of selection) for (const child of children.get(id) ?? []) selection.add(child);
    const items = live.filter((el) => selection.has(el.id));
    if (items.length !== selection.size) throw kernelError("CONFLICT", "选区已变化。");
    const mapped = new Map(items.map((e) => [e.id, randomUUID()]));
    const groups = new Map<string, string>();
    const remap = (id: unknown) => (typeof id === "string" ? mapped.get(id) ?? null : null);
    const images: ImageRecordMap = {};
    const x =
      Math.max(0, ...b.data.scene.elements.filter((e) => !e.isDeleted).map((e) => e.x + e.width + 48)) -
      Math.min(...items.map((e) => e.x));
    const copies = items.map((item) => {
      const el = structuredClone(item);
      el.id = mapped.get(item.id)!;
      el.x += x;
      delete el.index;
      if (el.customData?.corestudio) delete el.customData.corestudio;
      el.frameId = remap(el.frameId);
      el.containerId = remap(el.containerId);
      if (Array.isArray(el.groupIds))
        el.groupIds = el.groupIds.map((id) => {
          if (!groups.has(id)) groups.set(id, randomUUID());
          return groups.get(id);
        });
      if (Array.isArray(el.boundElements))
        el.boundElements = el.boundElements
          .filter((link) => mapped.has(link.id))
          .map((link) => ({ ...link, id: remap(link.id) }));
      for (const key of ["startBinding", "endBinding"]) {
        const binding = el[key] as { elementId: string } | null;
        if (binding)
          el[key] = mapped.has(binding.elementId) ? { ...binding, elementId: remap(binding.elementId) } : null;
      }
      if (el.fileId) images[el.fileId] = a.data.imageRecords[el.fileId];
      return el;
    });
    const seq = a.seq;
    const journalId = randomUUID();
    const db = this.catalog.db;
    if (move) {
      const after = { ...b.data.scene, elements: [...b.data.scene.elements, ...copies] };
      db.prepare("INSERT INTO pending_moves VALUES(?,?,?,?,?,?)").run(
        journalId,
        from,
        to,
        digest(JSON.stringify(a.data.scene)),
        digest(JSON.stringify(after)),
        JSON.stringify([...selection]),
      );
    }
    const next = b.appendElements(copies, "workspace:copy", undefined, images);
    await b.flush();
    if (move) {
      if (a.seq !== seq || b.seq !== next || a.closed || b.closed) {
        db.prepare("DELETE FROM pending_moves WHERE id=?").run(journalId);
        throw kernelError("CONFLICT", "目标已复制，画布发生变化，保留原内容。");
      }
      await this.finishMove(a, items);
      db.prepare("DELETE FROM pending_moves WHERE id=?").run(journalId);
    }
    return copies.map((e) => e.id);
  }

  async uses(id: string) {
    const uses: { boardId: string; elementId: string }[] = [];
    for (const item of this.list())
      if (item.kind === "board") {
        const room =
          this.rooms.get(item.id) ??
          (await BoardRoom.load(this.library, item.name, this.id, item.id, this.checkRoot));
        for (const el of room.data.scene.elements)
          if (!el.isDeleted && describeAsset(el, room.data.imageRecords)?.id === id)
            uses.push({ boardId: item.id, elementId: el.id });
      }
    return uses;
  }
  trash(id: string) {
    return this.run(async () => {
      if ((await this.uses(id)).length) throw kernelError("CONFLICT", "素材仍在使用，请先从画布移除。");
      this.library.flag(id, "trashed", true);
    });
  }
  restore(id: string) {
    return this.run(() => this.library.flag(id, "trashed", false));
  }

  closeTab(room: BoardRoom, busy: (room: BoardRoom) => boolean) {
    return this.queue.run(async () => {
      if (this.rooms.get(room.boardId) !== room || busy(room)) return false;
      await room.close("board-closed");
      this.rooms.delete(room.boardId);
      if ([...this.rooms.values()].some((other) => !other.background)) return true;
      for (const other of this.rooms.values()) {
        if (busy(other)) continue;
        await other.close("board-closed");
        this.rooms.delete(other.boardId);
      }
      if (!this.rooms.size) this.finishClose();
      return true;
    });
  }

  private finishClose() {
    this.catalog.close();
    this.closed = true;
    this.release();
  }

  closeBoard(id: string) {
    return this.queue.run(async () => {
      await this.rooms.get(id)?.close("board-closed");
      this.rooms.delete(id);
    });
  }

  close(reason = "workspace-closed") {
    return this.queue.run(async () => {
      if (this.closed) return;
      // A failed save keeps ownership and the dirty room available for retry.
      const results = await Promise.allSettled([...this.rooms.values()].map((room) => room.close(reason)));
      for (const result of results) if (result.status === "rejected") throw result.reason;
      this.rooms.clear();
      this.finishClose();
    });
  }
}

async function initialize(root: string, name: string, seed?: Seed) {
  const staging = await fs.mkdtemp(path.join(path.dirname(root), ".corestudio-"));
  try {
    const meta: Manifest = {
      formatVersion: 1,
      workspaceId: randomUUID(),
      name,
      defaultBoardId: seed?.boards[0].id ?? randomUUID(),
    };
    for (const folder of ["boards", "assets", "exports"]) await fs.mkdir(path.join(staging, folder));
    const catalog = new WorkspaceCatalog(path.join(staging, CATALOG), meta.workspaceId, meta.defaultBoardId, true);
    try {
      if (!seed) await writeNewBoard(staging, meta.workspaceId, meta.defaultBoardId);
      else {
        const library = new WorkspaceLibrary(staging, catalog.db);
        for (const o of seed.objects.values()) await library.put(o.file, o.ext, o.limit, o.digest);
        // Replace the placeholder with the original hierarchy in parent-first order.
        catalog.db.prepare("DELETE FROM items WHERE id=?").run(meta.defaultBoardId);
        for (const item of seed.items) catalog.add(item.kind, item.name, item.parentId, item.id);
        for (const board of seed.boards) {
          await writeNewBoard(staging, meta.workspaceId, board.id);
          const file = path.join(staging, "boards", board.id, DEFAULT_SCENE_FILE);
          const data = JSON.stringify(board.scene);
          await writeBufferAtomic(file, data);
          if ((await readStable(file)).text !== data) throw changed();
          catalog.db.prepare("INSERT INTO imports VALUES(?,?)").run(board.source, board.id);
          for (const asset of board.assets) {
            library.register(asset);
            if (asset.favorite) library.flag(asset.id, "favorite", true);
          }
          library.allow(board.id, board.enabled);
          library.images(board.scene.elements);
        }
        for (const asset of seed.trash) {
          library.register(asset);
          library.flag(asset.id, "trashed", true);
          if (asset.favorite) library.flag(asset.id, "favorite", true);
        }
        for (const check of seed.checks) await check();
      }
    } finally {
      catalog.close();
    }
    await fs.writeFile(path.join(staging, MANIFEST), JSON.stringify(meta, null, 2));
    await fs.rename(staging, root);
  } catch (error) {
    await fs.rm(staging, { recursive: true, force: true });
    throw error;
  }
}

interface RecentSpace {
  lastOpenedAt?: string;
  id: string;
  path: string;
  name: string;
  boardId: string;
}

export class WorkspaceManager {
  private readonly queue = new SerialQueue();
  private readonly opened = new Map<string, Workspace>();

  private readonly recentFile: string;

  constructor(private readonly debounceMs: number | undefined, settingsDir: string) {
    this.recentFile = path.join(settingsDir, "recent-workspaces.json");
  }

  // Only the desktop visits this list. Looking at it never opens a project or takes a lease.
  private async recent(): Promise<RecentSpace[]> {
    try {
      const data: unknown = JSON.parse((await readStable(this.recentFile)).text);
      if (Array.isArray(data)) {
        return data.filter(
          (entry) =>
            isId(entry?.id) &&
            isId(entry.boardId) &&
            typeof entry.name === "string" &&
            typeof entry.path === "string" &&
            path.isAbsolute(entry.path),
        );
      }
    } catch {
      /* A missing or unreadable history shouldn't block the desktop. */
    }
    return [];
  }

  remember(room: BoardRoom) {
    return this.queue.run(async () => {
      const ws = this.opened.get(room.workspaceId);
      if (!ws || room.closed || ws.room(room.boardId) !== room) return;
      const latest = {
        id: ws.id,
        name: ws.name,
        path: ws.root,
        boardId: room.boardId,
        lastOpenedAt: new Date().toISOString(),
      };
      const entries = await this.recent();
      const rest = entries.filter((entry) => entry.id !== ws.id && entry.path !== ws.root);
      await writeJsonAtomic(this.recentFile, [latest, ...rest.slice(0, 9)]);
    });
  }

  recentProjects() {
    return this.queue.run(async () =>
      (await this.recent()).map(({ id, name, path, lastOpenedAt }) => ({
        projectId: id,
        workspaceId: id,
        projectPath: path,
        name,
        lastOpenedAt: typeof lastOpenedAt === "string" ? lastOpenedAt : "",
      })),
    );
  }

  forget(id: string) {
    return this.queue.run(async () => {
      const entries = await this.recent();
      await writeJsonAtomic(
        this.recentFile,
        entries.filter((entry) => entry.id !== id),
      );
    });
  }

  desktopList() {
    return this.queue.run(async () => {
      const entries = await this.recent();
      const open = this.listOpen().map((ws) => ({ id: ws.id, name: ws.name, path: ws.root }));
      return [
        ...open,
        ...entries
          .filter((entry) => !open.some((ws) => ws.id === entry.id || ws.path === entry.path))
          .map(({ id, name, path }) => ({ id, name, path, recent: true })),
      ];
    });
  }

  openLastBoard(folder: string, attempt?: string, explicitBoard?: string) {
    return this.queue.run(async () => {
      const root = await fs.realpath(folder);
      const existing = this.listOpen().find((ws) => ws.root === root);
      const previous = (await this.recent()).find((item) => item.path === root);
      const ws = existing ?? (await this.load(root));
      const last = previous?.id === ws.id ? previous.boardId : undefined;
      return this.enter(ws, !existing, last, attempt, explicitBoard);
    });
  }

  private async enter(
    ws: Workspace,
    acquired: boolean,
    last?: string,
    attempt?: string,
    explicitBoard?: string,
  ) {
    try {
      if (explicitBoard) return await ws.openBoard(explicitBoard, attempt);
      if (last && last !== ws.defaultBoardId && ws.list().some((i) => i.kind === "board" && i.id === last)) {
        try {
          return await ws.openBoard(last, attempt);
        } catch (error) {
          // Never hide corruption, permission failures, or changes to a live room.
          if ((error as NodeJS.ErrnoException).code !== "ENOENT" || ws.room(last)) throw error;
        }
      }
      return await ws.openBoard(ws.defaultBoardId, attempt);
    } catch (error) {
      if (acquired) await ws.close();
      throw error;
    }
  }

  resume(id: string, attempt?: string) {
    return this.queue.run(async () => {
      const entry = (await this.recent()).find((item) => item.id === id);
      if (!entry || (await fs.realpath(entry.path).catch(() => null)) !== entry.path)
        throw kernelError("NOT_FOUND", "项目已移动或暂时无法访问，请重新选择文件夹。");
      const existing = this.opened.get(id);
      if (existing && existing.root !== entry.path)
        throw kernelError("CONFLICT", "此项目的另一份副本已打开。");
      const ws = existing ?? (await this.load(entry.path, undefined, undefined, id));
      return this.enter(ws, !existing, entry.boardId, attempt);
    });
  }

  get(id: string) {
    const ws = this.opened.get(id);
    if (!ws) throw kernelError("NOT_FOUND", "请先打开项目。");
    return ws;
  }
  room(id: string) {
    for (const ws of this.opened.values()) {
      const room = ws.room(id);
      if (room && !room.closed) return room;
    }
  }

  listOpen() {
    return [...this.opened.values()];
  }

  create(folder: string, name?: string, seed?: Seed) {
    return this.queue.run(async () => {
      if (!folder.trim()) throw kernelError("BAD_REQUEST", "请指定项目目录。");
      const absolute = path.resolve(folder);
      if (await isSensitivePath(absolute)) throw kernelError("FORBIDDEN", "不能在此目录创建项目。");
      await fs.mkdir(path.dirname(absolute), { recursive: true });
      const root = path.join(await fs.realpath(path.dirname(absolute)), path.basename(absolute));
      return this.load(root, itemName(name ?? path.basename(root)), seed);
    });
  }

  open(folder: string) {
    return this.queue.run(async () => {
      const root = await fs.realpath(folder);
      const existing = this.listOpen().find((ws) => ws.root === root);
      if (!existing) return this.load(root);
      await existing.assertCurrent();
      return existing;
    });
  }

  // Take the normal project lease, but never run migrations or recovery on an import source.
  openSource(root: string) {
    return this.load(root, undefined, undefined, undefined, true);
  }

  private async load(root: string, name?: string, seed?: Seed, expectedId?: string, readOnly = false) {
    if (await isSensitivePath(root)) throw kernelError("FORBIDDEN", "不能在此目录打开项目。");
    const release = await acquireProjectLease(root);
    let catalog: WorkspaceCatalog | undefined;
    try {
      if (name) {
        const entries = await fs.readdir(root).catch((error) => {
          if (error.code !== "ENOENT") throw error;
          return [];
        });
        if (entries.length) throw kernelError("CONFLICT", "请使用新目录或空目录创建项目。");
        await initialize(root, name, seed);
      }
      const dirId = await checkDirectory(root);
      const boardRoot = path.join(root, "boards");
      const boardsId = await checkDirectory(boardRoot);
      const manifest = path.join(root, MANIFEST);
      const { text, revision } = await readStable(manifest);
      const meta: Manifest = parseJson(text);
      if (
        meta?.formatVersion !== 1 ||
        !isId(meta.workspaceId) ||
        !isId(meta.defaultBoardId) ||
        itemName(meta.name) !== meta.name
      )
        throw kernelError("BAD_REQUEST", "项目清单无效。");
      if (expectedId && meta.workspaceId !== expectedId)
        throw kernelError("CONFLICT", "这个位置的项目已更换，请重新选择文件夹。");
      if (this.opened.has(meta.workspaceId)) throw kernelError("CONFLICT", "此项目的另一份副本已打开。");
      const file = path.join(root, CATALOG);
      const dbId = await identity(file);
      const checkRoot = async () => {
        if (
          (await checkDirectory(root)) !== dirId ||
          (await checkDirectory(boardRoot)) !== boardsId ||
          (await identity(file)) !== dbId
        )
          throw changed();
        await verifyRevision(manifest, revision);
      };
      catalog = new WorkspaceCatalog(file, meta.workspaceId, meta.defaultBoardId, false, readOnly);
      const ws = new Workspace(
        root,
        meta,
        catalog,
        checkRoot,
        () => {
          if (!readOnly) this.opened.delete(meta.workspaceId);
          release();
        },
        this.debounceMs,
        readOnly,
      );
      if (readOnly) return ws;
      await ws.recover();
      if (name) await ws.openBoard(ws.defaultBoardId);
      this.opened.set(ws.id, ws);
      return ws;
    } catch (error) {
      catalog?.close();
      release();
      throw error;
    }
  }

  closeTab(room: BoardRoom, busy: (room: BoardRoom) => boolean) {
    return this.queue.run(async () => this.opened.get(room.workspaceId)?.closeTab(room, busy) ?? false);
  }

  close(id: string, reason = "workspace-closed") {
    return this.queue.run(async () => {
      await this.opened.get(id)?.close(reason);
    });
  }

  closeAll(reason: string) {
    return this.queue.run(async () => {
      await Promise.all(this.listOpen().map((ws) => ws.close(reason)));
    });
  }
}
