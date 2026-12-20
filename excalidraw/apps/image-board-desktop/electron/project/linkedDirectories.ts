import { createHash, randomUUID } from "node:crypto";
import { constants } from "node:fs";
import fs from "node:fs/promises";
import path from "node:path";
import {
  defaultDirectoryRules,
  isSourceId,
  sourceKind,
  type DirectoryOptions,
  type DirectoryRules,
  type LinkedDirectorySnapshot,
  type LinkedRoot,
} from "../../src/shared/linkedDirectories";
import { writeTextAtomic } from "./atomicProjectFile";
import {
  checkSourceRoot,
  checkedSource,
  relativeIsSafe,
  scanRoot,
  type IndexedFile,
  type IndexedRoot,
} from "./linkedDirectoryScan";

const displayRevision = (
  file: Pick<IndexedFile, "revision" | "dependencyVersion">,
) =>
  file.dependencyVersion
    ? file.revision + "/" + file.dependencyVersion
    : file.revision;

type PortableRoot = Pick<
  LinkedRoot,
  "name" | "id" | "paused" | "linked" | "singleFile" | "rules"
> & { references: { id: string; relative: string }[] };
const portable = (roots: IndexedRoot[]) =>
  JSON.stringify(
    {
      version: 1,
      roots: roots.map(
        ({ id, name, paused, linked, singleFile, rules, files }) => ({
          id,
          name,
          paused,
          linked,
          singleFile,
          rules,
          references: files
            .filter((f) => f.pinned)
            .map(({ id, relative }) => ({ id, relative }))
            .sort((a, b) => a.id.localeCompare(b.id)),
        }),
      ),
    },
    null,
    2,
  );

async function readOptional(file: string) {
  try {
    const fd = await fs.open(
      file,
      constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK,
    );
    try {
      if (!(await fd.stat()).isFile()) throw new Error("目录记录无效");
      return await fd.readFile("utf8");
    } finally {
      await fd.close();
    }
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code === "ENOENT") return "";
    throw e;
  }
}
function checkedRules(rules: Partial<DirectoryRules>) {
  const result = { ...defaultDirectoryRules };
  for (const key of ["recursive", "all"] as const)
    if (typeof rules[key] === "boolean") result[key] = rules[key]!;
  for (const key of [
    "includeTypes",
    "excludeTypes",
    "includePaths",
    "excludePaths",
  ] as const) {
    const v = rules[key] ?? "";
    if (typeof v !== "string" || v.length > 1024 || /[{}()\[\]]/.test(v))
      throw new Error("规则请使用逗号分隔，路径可用 *、** 和 ? 匹配。");
    result[key] = v;
  }
  return result;
}

function placeholder(
  rootId: string,
  id: string,
  relative: string,
): IndexedFile {
  return {
    id,
    relative,
    rootId,
    size: 0,
    modifiedAt: 0,
    revision: "",
    identity: "",
    pinned: true,
    listed: false,
    status: "unbound",
    kind: sourceKind(relative),
  };
}

export class LinkedDirectoryStore {
  private roots: IndexedRoot[] = [];
  // Only the open window needs enough information to undo a placement change.
  private suspended = new Map<
    string,
    { root: LinkedRoot; file: IndexedFile }
  >();
  version = 0;
  private previousManifest = "";
  private played = new Map<
    string,
    { entry: string; files: Map<string, string> }
  >();
  private previousIndex = "";
  private readonly manifestPath: string;
  private readonly indexPath: string;
  private constructor(readonly project: string, readonly profile: string) {
    this.manifestPath = path.join(project, "linked-directories.json");
    this.indexPath = path.join(
      profile,
      "linked-directories",
      createHash("sha256").update(project).digest("hex") + ".json",
    );
  }
  static async open(project: string, profile: string) {
    const store = new LinkedDirectoryStore(project, profile);
    await store.load();
    return store;
  }
  private async load() {
    this.previousManifest = await readOptional(this.manifestPath);
    if (!this.previousManifest) return;
    const data = JSON.parse(this.previousManifest);
    if (data.version !== 1 || !Array.isArray(data.roots))
      throw new Error("项目的关联目录记录无效，已停止读取。");
    this.previousIndex = await readOptional(this.indexPath);
    const local: IndexedRoot[] = this.previousIndex
      ? JSON.parse(this.previousIndex)
      : [];
    const seen = new Set<string>();
    const check = (id: string) => {
      if (!isSourceId(id) || seen.has(id)) throw new Error("关联目录标识无效");
      seen.add(id);
    };
    for (const item of data.roots as PortableRoot[]) {
      check(item.id);
      if (typeof item.name !== "string" || !Array.isArray(item.references))
        throw new Error("关联目录记录无效");
      for (const ref of item.references) {
        check(ref.id);
        if (!relativeIsSafe(ref.relative)) throw new Error("引用路径无效");
      }
      // A portable project cannot authorize a directory, an extra file or
      // different filters on this computer. Only locally granted roots can scan.
      const granted = local.find((r) => r.id === item.id && r.path);
      if (granted) {
        this.roots.push(granted);
      } else {
        this.roots.push({
          id: item.id,
          name: item.name,
          linked: item.linked === true,
          paused: item.paused === true,
          singleFile: item.singleFile === true || undefined,
          rules: checkedRules(item.rules),
          status: "unbound",
          folders: [],
          files: item.references.map((r) =>
            placeholder(item.id, r.id, r.relative),
          ),
        });
      }
    }
    await this.scan();
  }
  private async save(next: IndexedRoot[]) {
    const index = JSON.stringify(next);
    const manifest = portable(next);
    if (index === this.previousIndex && manifest === this.previousManifest)
      return;
    if (manifest !== this.previousManifest) {
      if ((await readOptional(this.manifestPath)) !== this.previousManifest)
        throw new Error("关联目录配置已在外部更新，请重新打开项目。");
      await writeTextAtomic(this.manifestPath, manifest, 0o600);
    }
    try {
      if (index !== this.previousIndex)
        await writeTextAtomic(this.indexPath, index, 0o600);
    } catch (error) {
      if (
        manifest !== this.previousManifest &&
        (await readOptional(this.manifestPath)) === manifest
      ) {
        if (this.previousManifest)
          await writeTextAtomic(
            this.manifestPath,
            this.previousManifest,
            0o600,
          );
        else await fs.unlink(this.manifestPath);
      }
      throw error;
    }
    this.roots = next;
    this.version++;
    this.previousIndex = index;
    this.previousManifest = manifest;
  }
  private async edit(
    id: string,
    change: (root: IndexedRoot) => void | Promise<void>,
  ) {
    const roots = [...this.roots];
    const index = roots.findIndex((r) => r.id === id);
    if (index < 0) throw new Error("找不到关联目录");
    const root = structuredClone(roots[index]);
    await change(root);
    roots[index] = root;
    await this.save(
      roots.filter((r) => r.linked || r.files.some((f) => f.pinned)),
    );
  }
  snapshot(): LinkedDirectorySnapshot {
    return {
      roots: this.roots.map(({ files, folders, ...root }) => root),
      files: this.roots.flatMap((r) =>
        r.files.map(
          ({ identity, catalogueRevision, dependencyVersion, ...file }) =>
            dependencyVersion
              ? {
                  ...file,
                  revision: displayRevision({
                    revision: file.revision,
                    dependencyVersion,
                  }),
                }
              : file,
        ),
      ),
      folders: this.roots.flatMap((root) =>
        root.linked
          ? root.folders.map((relative) => ({ rootId: root.id, relative }))
          : [],
      ),
    };
  }
  // A playback grant is still checked for every read. Retain only the
  // resource paths actually served in this window, for change notifications.
  trackResource(id: string, target: string, signature: string) {
    const { file, dir } = this.get(id);
    const relative = path.relative(dir, target).split(path.sep).join("/");
    if (!relativeIsSafe(relative) || file.kind !== "html") return;
    let observed = this.played.get(id);
    if (!observed || observed.entry !== file.revision) {
      observed = { entry: file.revision, files: new Map() };
      this.played.set(id, observed);
    }
    observed.files.set(relative, signature);
  }
  playedResources(id: string) {
    const { file } = this.get(id);
    const observed = this.played.get(id);
    return observed?.entry === file.revision ? [...observed.files.keys()] : [];
  }
  private async checkPlayed(root: IndexedRoot) {
    if (!root.path || !this.played.size) return;
    for (const file of root.files) {
      const observed = this.played.get(file.id);
      if (!observed || file.status !== "ready") continue;
      if (observed.entry !== file.revision) {
        this.played.delete(file.id);
        continue;
      }
      if (!file.pinned && root.paused) continue;
      let changed = false;
      for (const [relative, prior] of observed.files) {
        let signature = "";
        try {
          const st = await fs.lstat(await checkedSource(root.path, relative), {
            bigint: true,
          });
          signature = [st.dev, st.ino, st.size, st.ctimeNs].join("-");
        } catch {
          /* An unavailable dependency also invalidates the running slide. */
        }
        if (prior !== signature) {
          observed.files.set(relative, signature);
          changed = true;
        }
      }
      if (!changed) continue;
      file.dependencyVersion = (file.dependencyVersion ?? 0) + 1;
      if (file.listed && !root.paused) {
        file.change = file.change ?? "modified";
        file.changedAt = Date.now();
      }
    }
  }
  async scan(
    options: {
      rootId?: string;
      force?: boolean;
      referencesOnly?: boolean;
      changes?: ReadonlyMap<string, ReadonlySet<string> | null>;
    } = {},
  ) {
    if (!this.roots.length) return;
    const next = [...this.roots];
    for (const [i, stored] of this.roots.entries()) {
      if (options.rootId && stored.id !== options.rootId) continue;
      if (options.changes && !options.changes.has(stored.id)) continue;
      const root = structuredClone(stored);
      await scanRoot(root, {
        project: this.project,
        force: options.force,
        referencesOnly: options.referencesOnly,
        paths: options.changes?.get(root.id) ?? undefined,
      });
      await this.checkPlayed(root);
      next[i] = root;
    }
    await this.save(next);
  }
  async link(folder: string) {
    const dir = await fs.realpath(folder);
    await checkSourceRoot(dir);
    const old = this.roots.find((r) => r.path === dir && !r.singleFile);
    if (old) {
      if (!old.linked)
        await this.edit(old.id, async (root) => {
          root.linked = true;
          root.paused = false;
          await scanRoot(root, { baseline: true, project: this.project });
        });
      return old.id;
    }
    const root: IndexedRoot = {
      id: randomUUID(),
      path: dir,
      name: path.basename(dir) || dir,
      paused: false,
      linked: true,
      rules: { ...defaultDirectoryRules },
      files: [],
      folders: [],
      status: "ready",
    };
    await scanRoot(root, { baseline: true, project: this.project });
    await this.save([...this.roots, root]);
    return root.id;
  }
  async linkFile(file: string) {
    if (!(await fs.lstat(file)).isFile()) throw new Error("请选择一个本地文件");
    const target = await fs.realpath(file);
    const dir = path.dirname(target);
    const relative = path.basename(target);
    await checkedSource(dir, relative);
    const rootId = randomUUID(),
      id = randomUUID();
    const root: IndexedRoot = {
      id: rootId,
      path: dir,
      name: path.basename(dir),
      singleFile: true,
      linked: false,
      paused: false,
      rules: { ...defaultDirectoryRules },
      files: [placeholder(rootId, id, relative)],
      folders: [],
      status: "ready",
    };
    await scanRoot(root, { project: this.project });
    await this.save([...this.roots, root]);
    return id;
  }
  async configure(id: string, options: DirectoryOptions) {
    await this.edit(id, async (root) => {
      if (!root.linked) throw new Error("该目录已解除关联");
      if (typeof options.name === "string")
        root.name = options.name.trim().slice(0, 120) || root.name;
      const resume = root.paused && options.paused === false;
      if (typeof options.paused === "boolean") root.paused = options.paused;
      if (options.rules)
        root.rules = checkedRules({ ...root.rules, ...options.rules });
      if (resume || options.rules)
        await scanRoot(root, {
          project: this.project,
          force: true,
          baseline: !!options.rules,
        });
    });
  }
  async relocate(id: string, folder: string) {
    const dir = await fs.realpath(folder);
    await checkSourceRoot(dir);
    await this.edit(id, async (root) => {
      if (root.singleFile) throw new Error("请重新关联文件");
      root.path = dir;
      root.folders = [];
      root.files = root.files
        .filter((f) => f.pinned)
        .map((f) => placeholder(id, f.id, f.relative));
      await scanRoot(root, {
        baseline: true,
        force: true,
        project: this.project,
      });
    });
  }
  async unlink(id: string) {
    await this.edit(id, (root) => {
      root.linked = false;
      root.folders = [];
      root.files = root.files
        .filter((f) => f.pinned)
        .map((f) => ({
          ...f,
          listed: false,
          change: undefined,
          changedAt: undefined,
        }));
    });
  }
  async markRead(ids?: string[], revisions?: Record<string, string>) {
    const chosen = ids ? new Set(ids) : null;
    const match = (file: IndexedFile) =>
      file.change &&
      (!chosen || chosen.has(file.id)) &&
      (!revisions || revisions[file.id] === displayRevision(file));
    if (!this.roots.some((root) => root.files.some(match))) return;
    const next = this.roots.map((root) =>
      !root.files.some(match)
        ? root
        : {
            ...root,
            files: root.files.map((file) => {
              if (!match(file)) return file;
              const { change, changedAt, ...read } = file;
              return read;
            }),
          },
    );
    await this.save(next);
  }
  get needsPlacementSync() {
    return (
      this.suspended.size > 0 ||
      this.roots.some((root) => root.files.some((file) => file.pinned))
    );
  }
  async syncPlacements(
    active: ReadonlySet<string>,
    previous: ReadonlySet<string>,
  ) {
    const removed = new Set([...previous].filter((id) => !active.has(id)));
    const restored = [...active].filter((id) => this.suspended.has(id));
    if (!removed.size && !restored.length) return;
    const next = structuredClone(this.roots);
    const suspended = new Map(this.suspended);
    for (const root of next) {
      const { files, folders, ...settings } = root;
      for (const file of files) {
        if (!file.pinned || !removed.has(file.id)) continue;
        suspended.set(file.id, { root: settings, file: { ...file } });
        file.pinned = false;
      }
      root.files = files.filter((f) => f.pinned || f.listed);
    }
    const refresh = new Set<IndexedRoot>();
    for (const id of restored) {
      const saved = suspended.get(id)!;
      let root = next.find((r) => r.id === saved.root.id);
      if (!root) {
        root = { ...saved.root, linked: false, files: [], folders: [] };
        next.push(root);
      }
      const original = root.files.find((f) => f.id === id);
      if (original) original.pinned = true;
      else {
        root.files.push({ ...saved.file, listed: false });
        refresh.add(root);
      }
      suspended.delete(id);
    }
    for (const root of refresh)
      await scanRoot(root, { project: this.project, referencesOnly: true });
    await this.save(
      next.filter((r) => r.linked || r.files.some((f) => f.pinned)),
    );
    this.suspended = suspended;
  }
  async pin(ids: string[]) {
    const chosen = new Set(ids);
    if (!chosen.size) return;
    const next = structuredClone(this.roots);
    for (const root of next)
      for (const file of root.files)
        if (chosen.delete(file.id)) {
          if (!file.listed || file.status !== "ready")
            throw new Error("文件已不可用，请重新扫描");
          file.pinned = true;
        }
    if (chosen.size) throw new Error("请从当前关联目录中选择文件");
    await this.save(next);
  }
  get(id: string) {
    if (isSourceId(id))
      for (const root of this.roots) {
        const file = root.files.find((f) => f.id === id);
        if (file && root.path && (file.listed || file.pinned))
          return { file, root, dir: root.path };
      }
    throw new Error("未关联此文件或目录，请重新关联");
  }
  async resolve(id: string) {
    const { file, dir } = this.get(id);
    return checkedSource(dir, file.relative);
  }
}

// Only a live desktop project renderer registers its local read grants.
// Neither the Agent Bridge nor project JSON can create a registration.
const activeStores = new Map<string, LinkedDirectoryStore>();
export function registerLinkedStore(store: LinkedDirectoryStore) {
  activeStores.set(store.project, store);
  return () => {
    if (activeStores.get(store.project) === store)
      activeStores.delete(store.project);
  };
}
export function getLinkedStore(project: string) {
  const store = activeStores.get(project);
  if (!store) throw new Error("当前项目没有已连接的来源目录");
  return store;
}
