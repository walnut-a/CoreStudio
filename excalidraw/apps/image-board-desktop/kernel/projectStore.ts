import { randomUUID } from "node:crypto";
import fs from "node:fs/promises";
import path from "node:path";
import { validElements } from "./scenePatch";
import { copyFileVerifiedNoFollow, MAX_IMAGE_BYTES, resolveInsideRoot, writeBufferAtomic, writeJsonAtomic } from "./fsSafe";
import {
  kernelError,
  type ImageRecordMap,
  type LoadedProject,
  type ProjectMeta,
  type ProjectSummary,
  type RecentProjectEntry,
  type SceneDocument,
} from "./types";

export const DEFAULT_SCENE_FILE = "scene.excalidraw.json";
const RECENT_PROJECTS_FILE = "recent-projects.json";
const MAX_RECENT_PROJECTS = 30;

export function createEmptyScene(): SceneDocument {
  return {
    type: "excalidraw",
    version: 2,
    source: "corestudio",
    elements: [],
    appState: {
      viewBackgroundColor: "#ffffff",
      gridSize: null,
    },
    files: {},
  };
}

// Same public layout fingerprint as v1. It identifies a scene revision, not a project.
function sceneHash(text: string) {
  let hash = 2166136261;
  for (let i = 0; i < text.length; i++) hash = Math.imul(hash ^ text.charCodeAt(i), 16777619);
  return `${text.length}:${(hash >>> 0).toString(16).padStart(8, "0")}`;
}

function captureLayout(scene: SceneDocument, previous: ProjectMeta["layout"], text: string) {
  const elements = { ...previous?.elements as Record<string, unknown> };
  const images = new Set<string>();
  for (const el of scene.elements) {
    const { id, x, y, width, height, angle = 0, fileId, isDeleted } = el;
    if (el.type === "image") images.add(id);
    elements[id] = {
      ...elements[id] as object, x, y, width, height, angle,
      fileId: fileId ?? undefined, isDeleted: !!isDeleted,
    };
  }
  const order = Array.isArray(previous?.order) ? previous.order.filter(id => images.has(id)) : [];
  return { ...previous, order: [...new Set([...order, ...images])], elements, sceneHash: sceneHash(text) };
}

const isObject = (value: unknown): value is Record<string, unknown> =>
  !!value && typeof value === "object" && !Array.isArray(value);

function applyLayout(scene: SceneDocument, layout: ProjectMeta["layout"], hash: string): string | undefined {
  if (layout == null) return;
  if (layout.sceneHash && layout.sceneHash !== hash) return "画布和外部排布的基线不同，已保留两份原件。";
  const positions = layout.elements ?? {};
  const invalid = "外部排布格式异常，已保留原件。";
  if (!isObject(layout) || !isObject(positions) ||
      (layout.order !== undefined && (!Array.isArray(layout.order) || layout.order.some(id => typeof id !== "string")))) return invalid;
  const fields = ["x", "y", "width", "height", "angle"] as const;
  const elements = scene.elements.slice();
  for (const [i, el] of elements.entries()) {
    const pos = positions[el.id];
    if (el.isDeleted || pos === undefined) continue;
    if (!isObject(pos) || !fields.every((f) => Number.isFinite(pos[f])) ||
        Number(pos.width) < 0 || Number(pos.height) < 0 ||
        (pos.fileId !== undefined && pos.fileId !== el.fileId)) return invalid;
    if (!fields.some((f) => pos[f] !== (el[f] ?? 0))) continue;
    elements[i] = {
      ...el,
      ...Object.fromEntries(fields.map((f) => [f, pos[f]])),
      version: (el.version ?? 0) + 1,
      versionNonce: Math.floor(Math.random() * 2_000_000_000),
    };
  }
  scene.elements = elements;
}

const divergence = () => kernelError("CONFLICT", "项目已移动或文件被外部修改，已暂停保存并保留原件。");
const signature = async (file: string) => {
  const stat = await fs.lstat(file, { bigint: true });
  if (!stat.isFile()) throw divergence();
  return [stat.dev, stat.ino, stat.size, stat.mtimeNs, stat.ctimeNs].join(":");
};

export async function readStable(file: string) {
  const revision = await signature(file);
  const text = await fs.readFile(file, "utf8");
  if (await signature(file) !== revision) throw divergence();
  return { text, revision };
}

const commitPath = (root: string) => path.join(root, "cache", "scene-commit.json");
const verify = async (file: string, expected: string) => {
  if (await signature(file).catch(() => null) !== expected) throw divergence();
};

export { verify as verifyRevision };

// Only the room holding the project lease may finish a v1/v2 interrupted save.
// Never replay a marker over an unrelated edit, or follow paths supplied by it.
export async function recoverSceneCommit(root: string) {
  const marker = commitPath(root);
  const pending = await readStable(marker).catch(error => {
    if (error.code !== "ENOENT") throw error;
    return null;
  });
  if (!pending) return;
  const project = path.join(root, "project.json");
  const { text, revision } = await readStable(project);
  const invalid = () => kernelError("CONFLICT", "未完成的保存与项目不一致，已保留原件和恢复记录。");
  let commit;
  try {
    commit = JSON.parse(pending.text);
    const before = JSON.parse(commit.projectBefore);
    const after = JSON.parse(commit.projectAfter);
    if (commit.schemaVersion !== 1 || !before.projectId || before.projectId !== after.projectId ||
        ![commit.projectBefore, commit.projectAfter].includes(text) ||
        (before.sceneFile !== undefined && before.sceneFile !== after.sceneFile) ||
        !validElements(JSON.parse(commit.sceneBefore).elements) ||
        !validElements(JSON.parse(commit.sceneAfter).elements)) throw invalid();
  } catch {
    throw invalid();
  }
  const name = JSON.parse(text).sceneFile ?? DEFAULT_SCENE_FILE;
  if (typeof name !== "string") throw invalid();
  const file = resolveInsideRoot(root, name);
  if (file === project || await fs.realpath(path.dirname(file)) !== path.dirname(file) ||
      await fs.realpath(path.dirname(marker)) !== path.dirname(marker)) throw invalid();
  const scene = await readStable(file);
  if (![commit.sceneBefore, commit.sceneAfter].includes(scene.text)) throw invalid();
  if (scene.text !== commit.sceneAfter) {
    await writeBufferAtomic(file, commit.sceneAfter, async () => {
      await verify(project, revision);
      await verify(file, scene.revision);
    });
  }
  if (text !== commit.projectAfter) {
    await writeBufferAtomic(project, commit.projectAfter, () => verify(project, revision));
  }
  await verify(marker, pending.revision);
  await fs.unlink(marker);
}

export class ProjectStore {
  private readonly revisions = new WeakMap<LoadedProject, {
    dir: string; project: string; scene: string; hash: string; pending?: string;
  }>();

  constructor(private readonly settingsDir: string) {}

  public async canonicalize(projectPath: string): Promise<string> {
    return fs.realpath(projectPath).catch(() => path.resolve(projectPath));
  }

  public async isCoreStudioProject(projectPath: string): Promise<boolean> {
    try {
      const stat = await fs.stat(path.join(projectPath, "project.json"));
      return stat.isFile();
    } catch {
      return false;
    }
  }

  public async recentSummary(entry: RecentProjectEntry, projectPath: string): Promise<ProjectSummary | null> {
    const raw = JSON.parse(await fs.readFile(path.join(projectPath, "project.json"), "utf8"));
    if (!raw?.projectId || (entry.projectId !== entry.projectPath && raw.projectId !== entry.projectId)) return null;
    return {
      projectId: raw.projectId,
      projectPath,
      name: typeof raw.name === "string" ? raw.name : entry.name,
      stableBoardId: raw.stableBoardId ?? raw.projectId,
      isOpen: false,
      updatedAt: raw.updatedAt,
    };
  }

  /**
   * Losslessly loads any v1 or v2 CoreStudio project directory.
   * Preserves all existing elements, crops, imageRecords, agentAccess, and custom fields.
   */
  public async readProject(rawProjectPath: string): Promise<LoadedProject> {
    const projectPath = await this.canonicalize(rawProjectPath);
    const projectFile = path.join(projectPath, "project.json");
    const root = await fs.stat(projectPath);
    let projectRevision: string;
    let rawMeta: Record<string, unknown>;
    try {
      const { text, revision } = await readStable(projectFile);
      projectRevision = revision;
      const parsed = JSON.parse(text);
      if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
        throw new Error("project.json must be a JSON object");
      }
      rawMeta = parsed as Record<string, unknown>;
    } catch (error) {
      if ((error as NodeJS.ErrnoException)?.code === "ENOENT") {
        throw kernelError(
          "NOT_FOUND",
          `Not a CoreStudio project folder (missing project.json): ${projectPath}`,
        );
      }
      throw kernelError(
        "BAD_REQUEST",
        `Failed to parse project.json: ${error instanceof Error ? error.message : String(error)}`,
      );
    }

    const now = new Date().toISOString();
    const sceneFile =
      typeof rawMeta.sceneFile === "string" && rawMeta.sceneFile.trim()
        ? rawMeta.sceneFile
        : DEFAULT_SCENE_FILE;
    const imageRecordsFile =
      typeof rawMeta.imageRecordsFile === "string" && rawMeta.imageRecordsFile.trim()
        ? rawMeta.imageRecordsFile
        : "project.json";
    const assetsDir =
      typeof rawMeta.assetsDir === "string" && rawMeta.assetsDir.trim()
        ? rawMeta.assetsDir
        : "assets";
    const exportsDir =
      typeof rawMeta.exportsDir === "string" && rawMeta.exportsDir.trim()
        ? rawMeta.exportsDir
        : "exports";

    const meta: ProjectMeta = {
      ...rawMeta,
      formatVersion:
        typeof rawMeta.formatVersion === "number" ? rawMeta.formatVersion : 2,
      appVersion:
        typeof rawMeta.appVersion === "string" ? rawMeta.appVersion : "2.0.0",
      projectId:
        typeof rawMeta.projectId === "string" && rawMeta.projectId.trim()
          ? rawMeta.projectId
          : randomUUID(),
      stableBoardId:
        typeof rawMeta.stableBoardId === "string" && rawMeta.stableBoardId.trim()
          ? rawMeta.stableBoardId
          : randomUUID(),
      name:
        typeof rawMeta.name === "string" && rawMeta.name.trim()
          ? rawMeta.name
          : path.basename(projectPath),
      createdAt: typeof rawMeta.createdAt === "string" ? rawMeta.createdAt : now,
      updatedAt: typeof rawMeta.updatedAt === "string" ? rawMeta.updatedAt : now,
      sceneFile,
      imageRecordsFile,
      assetsDir,
      exportsDir,
    };

    // Load imageRecords (v2 & modern v1 store inline in project.json; legacy v1 may use separate file)
    let imageRecords: ImageRecordMap = {};
    if (rawMeta.imageRecords !== undefined && (!rawMeta.imageRecords ||
        typeof rawMeta.imageRecords !== "object" || Array.isArray(rawMeta.imageRecords))) {
      throw kernelError("BAD_REQUEST", "项目图片记录格式异常，已保留原文件。");
    }
    if (
      rawMeta.imageRecords &&
      typeof rawMeta.imageRecords === "object" &&
      !Array.isArray(rawMeta.imageRecords)
    ) {
      imageRecords = { ...(rawMeta.imageRecords as ImageRecordMap) };
    } else if (imageRecordsFile !== "project.json") {
      try {
        const separatePath = resolveInsideRoot(projectPath, imageRecordsFile);
        if (await fs.realpath(separatePath) !== separatePath) throw divergence();
        const raw = JSON.parse((await readStable(separatePath)).text);
        if (!raw || typeof raw !== "object" || Array.isArray(raw)) throw new Error();
        imageRecords = { ...raw };
      } catch {
        throw kernelError("BAD_REQUEST", "无法读取项目图片记录，已保留原文件。");
      }
    }

    if (Object.values(imageRecords).some(record => !isObject(record))) {
      throw kernelError("BAD_REQUEST", "图片记录含无效条目，已保留原件。");
    }
    const { scene, file, hash, revision } = await this.readSceneFile(projectPath, rawMeta.sceneFile ? sceneFile : undefined);
    meta.sceneFile = file;
    if (await fs.lstat(commitPath(projectPath)).catch(() => null)) {
      throw kernelError("CONFLICT", "项目有未完成的保存，请重新打开项目恢复。");
    }
    const readOnlyReason = typeof rawMeta.projectId !== "string" || !rawMeta.projectId.trim()
      ? "项目标识缺失，请先修复项目清单。"
      : applyLayout(scene, meta.layout, hash);
    const loaded = { projectPath, meta, scene, imageRecords, readOnlyReason };
    this.revisions.set(loaded, {
      dir: `${root.dev}:${root.ino}`, project: projectRevision, scene: revision, hash,
    });
    return loaded;
  }

  private async readSceneFile(projectPath: string, declared?: string) {
    // Legacy projects without a declaration may use either name. Never guess over a missing explicit file.
    for (const file of declared ? [declared] : [DEFAULT_SCENE_FILE, "scene.excalidraw"]) {
      const full = resolveInsideRoot(projectPath, file);
      try {
        if (full === path.join(projectPath, "project.json") || await fs.realpath(path.dirname(full)) !== path.dirname(full)) throw divergence();
        const { text, revision } = await readStable(full);
        const raw = JSON.parse(text);
        if (!validElements(raw?.elements) || (raw.appState != null && !isObject(raw.appState)) ||
            (raw.files != null && !isObject(raw.files))) throw new Error("无效的画布元素。");
        const scene: SceneDocument = { ...createEmptyScene(), ...raw, appState: raw.appState ?? {} };
        return { scene, file, hash: sceneHash(text), revision };
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code === "ENOENT") continue;
        throw kernelError("BAD_REQUEST", `画布文件 ${file} 无法读取，已保留原件。`);
      }
    }
    throw kernelError("NOT_FOUND", "项目画布文件缺失，已暂停打开。");
  }

  public async createProject(
    rawProjectPath: string,
    name?: string,
  ): Promise<LoadedProject> {
    await fs.mkdir(rawProjectPath, { recursive: true });
    const projectPath = await this.canonicalize(rawProjectPath);
    if (await this.isCoreStudioProject(projectPath)) {
      return this.readProject(projectPath);
    }
    const entries = await fs.readdir(projectPath);
    if (entries.some(file => ["workspace.json", "board.json", DEFAULT_SCENE_FILE, "scene.excalidraw", "image-records.json"].includes(file))) {
      throw kernelError("CONFLICT", "目录中已有画布或素材记录，请先恢复项目清单。");
    }
    await this.writeNewProject(projectPath, name, createEmptyScene(), {});
    const loaded = await this.readProject(projectPath);
    await this.rememberRecent(loaded);
    return loaded;
  }

  public async saveRecoveryCopy(project: LoadedProject, scene: SceneDocument, parent: string) {
    const root = project.projectPath;
    const stat = await fs.lstat(root);
    if (!stat.isDirectory() || this.revisions.get(project)?.dir !== `${stat.dev}:${stat.ino}` ||
        !validElements(scene.elements)) throw divergence();
    const dir = await fs.realpath(parent);
    if (dir === root || dir.startsWith(root + path.sep)) {
      throw kernelError("BAD_REQUEST", "请选择原项目以外的文件夹。");
    }
    const target = await fs.mkdtemp(path.join(dir, "CoreStudio-Recovery-"));
    try {
      const records: ImageRecordMap = Object.create(null);
      for (const [id, record] of Object.entries(project.imageRecords)) {
        const source = resolveInsideRoot(root, record.assetPath);
        if (await fs.realpath(source) !== source) throw divergence();
        const assetPath = "assets/" + randomUUID() + path.extname(source);
        await copyFileVerifiedNoFollow(source, path.join(target, assetPath), {
          maxBytes: MAX_IMAGE_BYTES, expectedSha256: record.contentHash,
        });
        records[id] = { ...record, assetPath };
      }
      // Preserve relative document links without carrying over grants, caches or locks.
      const assets = resolveInsideRoot(root, project.meta.assetsDir);
      for (const folder of ["document-images", "presentations", "files"]) {
        const source = path.join(assets, folder);
        if (!await fs.lstat(source).catch(err => {
          if (err.code !== "ENOENT") throw err;
          return null;
        })) continue;
        await fs.cp(source, path.join(target, "assets", folder), {
          recursive: true, force: false, errorOnExist: true,
          filter: async file => {
            const entry = await fs.lstat(file);
            if (!(entry.isDirectory() || entry.isFile()) || await fs.realpath(file) !== file) throw divergence();
            return true;
          },
        });
      }
      await this.writeNewProject(target, project.meta.name + " 恢复副本", scene, records);
      return target;
    } catch (error) {
      await fs.rm(target, { recursive: true, force: true });
      throw error;
    }
  }

  private async writeNewProject(projectPath: string, name: string | undefined,
    scene: SceneDocument, imageRecords: ImageRecordMap) {
    const now = new Date().toISOString();
    const meta: ProjectMeta = {
      formatVersion: 2,
      appVersion: "2.0.0",
      projectId: randomUUID(),
      stableBoardId: randomUUID(),
      name: name?.trim() || path.basename(projectPath),
      createdAt: now,
      updatedAt: now,
      sceneFile: DEFAULT_SCENE_FILE,
      imageRecordsFile: "project.json",
      assetsDir: "assets",
      exportsDir: "exports",
      agentAccess: { enabled: true },
    };
    const serialized = JSON.stringify(scene);
    if (scene.elements.length) meta.layout = captureLayout(scene, undefined, serialized);
    await fs.mkdir(path.join(projectPath, meta.assetsDir), { recursive: true });
    await fs.mkdir(path.join(projectPath, meta.exportsDir), { recursive: true });
    await fs.writeFile(path.join(projectPath, meta.sceneFile), serialized, { flag: "wx" });
    await fs.writeFile(path.join(projectPath, "project.json"), JSON.stringify({
      ...meta, imageRecords,
    }, null, 2), { flag: "wx" });
  }

  public async assertCurrent(project: LoadedProject) {
    if (project.readOnlyReason) throw kernelError("CONFLICT", project.readOnlyReason);
    const state = this.revisions.get(project);
    const root = await fs.lstat(project.projectPath).catch(() => null);
    if (!root?.isDirectory() || !state || state.dir !== `${root.dev}:${root.ino}`) throw divergence();
    const file = path.join(project.projectPath, "project.json");
    const scene = resolveInsideRoot(project.projectPath, project.meta.sceneFile);
    const [revision, current] = await Promise.all([signature(file), signature(scene)]).catch(() => []);
    if (!revision || !current) throw divergence();
    if (current !== state.scene) {
      const original = await readStable(scene);
      if (sceneHash(original.text) !== state.hash) throw divergence();
      state.scene = original.revision;
    }
    if (state.project !== revision) {
      const { text, revision: stable } = await readStable(file);
      const latest = JSON.parse(text);
      if (!isObject(latest) || state.pending) throw divergence();
      for (const key of ["projectId", "sceneFile", "assetsDir", "imageRecordsFile", "layout", "imageRecords"]) {
        if (JSON.stringify(latest[key]) !== JSON.stringify(project.meta[key])) throw divergence();
      }
      project.meta = latest as ProjectMeta;
      state.project = stable;
    }
    return state;
  }

  public async saveScene(project: LoadedProject): Promise<void> {
    const state = await this.assertCurrent(project);
    const root = project.projectPath;
    const file = path.join(root, "project.json");
    const scene = resolveInsideRoot(root, project.meta.sceneFile);
    const marker = commitPath(root);
    const cache = path.dirname(marker);
    const [before, original] = await Promise.all([readStable(file), readStable(scene)]);
    if (before.revision !== state.project || original.revision !== state.scene) throw divergence();

    const sceneAfter = JSON.stringify(project.scene);
    const layout = captureLayout(project.scene, project.meta.layout, sceneAfter);
    const next = this.nextMeta(project, layout);
    const projectAfter = JSON.stringify(next, null, 2);
    // One transient v1-compatible commit. A failed save may only replace its own marker.
    await fs.mkdir(cache).catch(error => { if (error.code !== "EEXIST") throw error; });
    if (!(await fs.lstat(cache)).isDirectory()) throw divergence();
    const commit = {
      schemaVersion: 1, projectBefore: before.text, sceneBefore: original.text, projectAfter, sceneAfter,
    };
    await writeBufferAtomic(marker, JSON.stringify(commit), async () => {
      if (state.pending) await verify(marker, state.pending);
      else if (await fs.lstat(marker).catch(() => null)) throw divergence();
      await verify(file, before.revision);
      await verify(scene, original.revision);
    });
    state.pending = await signature(marker);
    await writeBufferAtomic(scene, sceneAfter, () => verify(scene, original.revision));
    state.scene = await signature(scene);
    state.hash = layout.sceneHash;
    await writeBufferAtomic(file, projectAfter, () => verify(file, before.revision));
    state.project = await signature(file);
    project.meta = next;
    await verify(marker, state.pending);
    await fs.unlink(marker);
    state.pending = undefined;
  }

  private nextMeta(project: LoadedProject, layout = project.meta.layout) {
    return { ...project.meta, updatedAt: new Date().toISOString(), layout, imageRecords: { ...project.imageRecords } };
  }

  public async saveMetaAndRecords(project: LoadedProject): Promise<void> {
    const state = await this.assertCurrent(project);
    const file = path.join(project.projectPath, "project.json");
    const next = this.nextMeta(project);
    const expected = state.project;
    await writeBufferAtomic(file, JSON.stringify(next, null, 2), () => verify(file, expected));
    state.project = await signature(file);
    project.meta = next;
  }

  private get recentFilePath(): string {
    return path.join(this.settingsDir, RECENT_PROJECTS_FILE);
  }

  public async listRecent(): Promise<RecentProjectEntry[]> {
    try {
      const raw = JSON.parse(await fs.readFile(this.recentFilePath, "utf8"));
      if (!Array.isArray(raw)) return [];
      const entries: RecentProjectEntry[] = [];
      for (const item of raw) {
        if (
          item &&
          typeof item === "object" &&
          typeof item.projectPath === "string" &&
          typeof item.name === "string"
        ) {
          entries.push({
            projectId:
              typeof item.projectId === "string" ? item.projectId : item.projectPath,
            name: item.name,
            projectPath: item.projectPath,
            lastOpenedAt:
              typeof item.lastOpenedAt === "string"
                ? item.lastOpenedAt
                : new Date(0).toISOString(),
          });
        }
      }
      return entries;
    } catch {
      return [];
    }
  }

  public async rememberRecent(project: LoadedProject): Promise<void> {
    const existing = await this.listRecent();
    const filtered = existing.filter(
      (entry) => entry.projectPath !== project.projectPath,
    );
    filtered.unshift({
      projectId: project.meta.projectId,
      name: project.meta.name,
      projectPath: project.projectPath,
      lastOpenedAt: new Date().toISOString(),
    });
    await writeJsonAtomic(
      this.recentFilePath,
      filtered.slice(0, MAX_RECENT_PROJECTS),
    );
  }

  public async removeRecent(projectPath: string): Promise<void> {
    const canonical = await this.canonicalize(projectPath);
    const existing = await this.listRecent();
    const filtered = existing.filter(
      (entry) => entry.projectPath !== canonical && entry.projectPath !== projectPath,
    );
    await writeJsonAtomic(this.recentFilePath, filtered);
  }
}
