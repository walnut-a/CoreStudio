import { createHash, randomUUID } from "node:crypto";
import fs from "node:fs/promises";
import path from "node:path";
import { homedir } from "node:os";
import { fileURLToPath } from "node:url";
import { STYLE_MIME_BY_EXT } from "./documentResources";
import {
  ALLOWED_HTML_EXTS,
  ALLOWED_MARKDOWN_EXTS,
  IMAGE_MIME_BY_EXT,
  MAX_MARKDOWN_BYTES,
  isSensitivePath,
  isTempSystemDirectory,
  openRegularFileNoFollow,
  readHandleBounded,
  resolveInsideRoot,
  writeJsonAtomic,
} from "./fsSafe";
import {
  kernelError,
  type LinkedDirectorySnapshot,
  type LinkedFileEntry,
  type LinkedFileKind,
  type LinkedRoot,
} from "./types";

interface StoredManifestRoot {
  id: string;
  name: string;
  linked: boolean;
  paused?: boolean;
  singleFile?: boolean;
  rules?: Partial<typeof defaults>;
  references?: { id: string; relative: string }[];
}

const defaults = { recursive: true, all: false, includeTypes: "", excludeTypes: "", includePaths: "", excludePaths: "" };
interface Grant extends StoredManifestRoot {
  path: string;
  files: { id: string; relative: string; pinned?: boolean }[];
  folders: unknown[];
  status: string;
}

interface StoredManifest {
  version: 1;
  roots: StoredManifestRoot[];
}

function allowedBy(grant: Grant) {
  const rules = { ...defaults, ...grant.rules };
  const split = (value: string) => value.toLowerCase().split(/[,，;\n]/).map(s => s.trim()).filter(Boolean);
  const types = (value: string) => split(value).map(s => s.replace(/^\*?\./, ""));
  const include = types(rules.includeTypes), exclude = types(rules.excludeTypes);
  const patterns = (value: string) => split(value).map(s => s.replaceAll("\\", "/").replace(/\/$/, "/**"));
  const allow = patterns(rules.includePaths), skip = patterns(rules.excludePaths);
  return (relative: string, kind: LinkedFileKind) => {
    const name = relative.toLowerCase();
    const ext = path.extname(name).slice(1);
    const matches = (pattern: string) => /[*?]/.test(pattern)
      ? path.posix.matchesGlob(name, pattern) : name === pattern || name.startsWith(pattern + "/");
    return (!include.length || include.includes(kind) || include.includes(ext)) &&
      !exclude.includes(kind) && !exclude.includes(ext) &&
      (!allow.length || allow.some(matches)) && !skip.some(matches);
  };
}

async function readOptional(file: string) {
  try {
    return JSON.parse(await fs.readFile(file, "utf8"));
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return undefined;
    throw kernelError("BAD_REQUEST", "关联目录记录损坏，已保留原文件。");
  }
}

const MAX_SCAN_DEPTH = 4;
const MAX_FILES_PER_ROOT = 2000;
const IGNORED_NAMES = new Set([
  ".git",
  ".DS_Store",
  "node_modules",
  ".Trash",
  "dist-electron",
]);

function classifyFile(fileName: string): { kind: LinkedFileKind; mimeType: string } | null {
  const ext = path.extname(fileName).toLowerCase();
  if (IMAGE_MIME_BY_EXT[ext]) {
    return { kind: "image", mimeType: IMAGE_MIME_BY_EXT[ext] };
  }
  if (ALLOWED_HTML_EXTS.has(ext)) {
    return { kind: "html", mimeType: "text/html" };
  }
  if (ALLOWED_MARKDOWN_EXTS.has(ext)) {
    return {
      kind: ext === ".txt" ? "text" : "markdown",
      mimeType: ext === ".txt" ? "text/plain" : "text/markdown",
    };
  }
  return null;
}

function stableFileId(rootId: string, relative: string): string {
  return createHash("sha256").update(`${rootId}\0${relative}`).digest("hex").slice(0, 24);
}

/**
 * Pure reference engine for project linked directories.
 * Compatible with v1 `linked-directories.json` and profile grant index.
 * Reads fresh from disk on every mutation / manifest stat change — never clobbers grants.
 */
export class LinkedDirectoryEngine {
  private readonly index = new Map<string, {
    revision: string;
    files: Map<string, { entry: LinkedFileEntry; fullPath: string }>;
    styles: Map<string, string>;
  }>();
  constructor(private readonly settingsDir: string) {}

  private readonly scans = new Set<{ project: string; cancelled: boolean }>();

  public forget(projectPath: string) {
    this.index.delete(projectPath);
    for (const scan of this.scans) {
      if (scan.project === projectPath) scan.cancelled = true;
    }
  }

  private manifestPath(projectPath: string): string {
    return path.join(projectPath, "linked-directories.json");
  }

  private grantIndexPath(projectPath: string, short = false): string {
    const hash = createHash("sha256").update(path.resolve(projectPath)).digest("hex");
    return path.join(this.settingsDir, "linked-directories", (short ? hash.slice(0, 24) : hash) + ".json");
  }

  private async revision(project: string) {
    const files = [this.manifestPath(project), this.grantIndexPath(project), this.grantIndexPath(project, true)];
    return (await Promise.all(files.map(async file => {
      const st = await fs.stat(file).catch(() => null);
      return st ? [st.ino, st.mtimeMs, st.size].join(":") : "-";
    }))).join("|");
  }

  private async loadState(project: string) {
    const manifest: StoredManifest = (await readOptional(this.manifestPath(project))) ?? { version: 1, roots: [] };
    if (manifest.version !== 1 || !Array.isArray(manifest.roots) ||
        !manifest.roots.every(r => r && typeof r.id === "string" && typeof r.name === "string")) {
      throw kernelError("BAD_REQUEST", "关联目录清单无效，已保留原文件。");
    }
    // Only local grants can authorize a scan. Early v2 builds used a short filename and a path map.
    const raw = await readOptional(this.grantIndexPath(project)) ??
      await readOptional(this.grantIndexPath(project, true));
    const grants = new Map<string, Grant>();
    if (Array.isArray(raw)) {
      for (const grant of raw) grants.set(grant.id, grant);
    } else if (raw) {
      const paths = raw.paths ?? (Array.isArray(raw.roots) && Object.fromEntries(raw.roots.map((r: Grant) => [r.id, r.path])));
      if (!paths || typeof paths !== "object") throw kernelError("BAD_REQUEST", "本机关联目录记录无效。");
      for (const { id, name } of manifest.roots) {
        if (typeof paths[id] === "string") grants.set(id, { id, name, path: paths[id], linked: true, paused: false,
          rules: defaults, files: [], folders: [], status: "ready" });
      }
    }
    return { manifest, grants };
  }

  private async saveState(project: string, manifest: StoredManifest, grants: Map<string, Grant>) {
    // Keep the portable manifest free of local paths and preserve v1 references.
    for (const root of manifest.roots) {
      root.rules ??= defaults;
      root.references ??= [];
    }
    await writeJsonAtomic(this.grantIndexPath(project), [...grants.values()]);
    await writeJsonAtomic(this.manifestPath(project), manifest);
    this.forget(project);
  }

  /** A folder drop must not silently bypass the rules of an existing grant. */
  public async assertUnlinkedFolder(project: string, folder: string) {
    const { manifest, grants } = await this.loadState(project);
    for (const root of manifest.roots) {
      const dir = grants.get(root.id)?.path;
      if (!root.linked || !dir) continue;
      if (folder === dir || folder.startsWith(dir + path.sep) || dir.startsWith(folder + path.sep)) {
        throw kernelError("FORBIDDEN", "与已关联目录重叠，请检查关联目录的扫描范围和暂停状态后从素材栏添加。");
      }
    }
  }

  // Every board in a project shares one manifest and one local grant index.
  private readonly writes = new Map<string, Promise<void>>();

  private async mutate<T>(project: string, update: () => Promise<T>) {
    const operation = (this.writes.get(project) ?? Promise.resolve()).then(update);
    const tail = operation.then(() => {}, () => {});
    this.writes.set(project, tail);
    try {
      return await operation;
    } finally {
      if (this.writes.get(project) === tail) this.writes.delete(project);
    }
  }

  public async linkDirectory(
    projectPath: string,
    rawDirPath: string,
    options: { skipIfTempOrProject?: boolean } = {},
  ): Promise<{ root: LinkedRoot; added: boolean } | null> {
    if (/^file:\/\//i.test(rawDirPath)) {
      try {
        const url = new URL(rawDirPath);
        if (url.hostname || url.search || url.hash) throw new Error();
        rawDirPath = fileURLToPath(url);
      } catch {
        throw kernelError("BAD_REQUEST", "请输入本地文件夹的完整路径。");
      }
    }
    if (rawDirPath.startsWith("~/")) rawDirPath = path.join(homedir(), rawDirPath.slice(2));
    if (!path.isAbsolute(rawDirPath)) {
      throw kernelError("BAD_REQUEST", "请输入文件夹的绝对路径。");
    }
    const realDir = await fs.realpath(rawDirPath).catch(() => path.resolve(rawDirPath));
    const realProject = await fs.realpath(projectPath).catch(() => path.resolve(projectPath));

    if (await isSensitivePath(realDir)) {
      if (options.skipIfTempOrProject) return null;
      throw kernelError("FORBIDDEN", "此目录包含系统或凭据数据，无法关联。");
    }
    if (options.skipIfTempOrProject) {
      if (
        isTempSystemDirectory(realDir) ||
        realDir === realProject ||
        realDir.startsWith(realProject + path.sep)
      ) {
        return null;
      }
    }

    const stat = await fs.stat(realDir).catch(() => null);
    if (!stat || !stat.isDirectory()) {
      if (options.skipIfTempOrProject) return null;
      throw kernelError("BAD_REQUEST", stat ? "请选择文件夹，不能关联单个文件。" : "找不到文件夹，请检查路径和访问权限。");
    }

    return this.mutate(realProject, async () => {
      const { manifest, grants } = await this.loadState(realProject);
      // Deduplicate by canonical path
      for (const existing of manifest.roots) {
        const grant = grants.get(existing.id);
        if (!grant?.path || grant.singleFile) continue;
        const granted = grant.path;
        const realGranted = await fs.realpath(granted).catch(() => path.resolve(granted));
        if (realGranted === realDir) {
          if (!existing.linked) {
            existing.linked = true;
            grant.linked = true;
            await this.saveState(realProject, manifest, grants);
          }
          return {
            root: {
              id: existing.id,
              name: existing.name,
              path: realDir,
              status: "ready",
              linked: true,
              fileCount: 0,
            },
            added: false,
          };
        }
      }

      const id = randomUUID();
      const name = path.basename(realDir) || realDir;
      const root = { id, name, linked: true, paused: false, rules: defaults };
      manifest.roots.push(root);
      grants.set(id, { ...root, path: realDir, files: [], folders: [], status: "ready" });
      await this.saveState(realProject, manifest, grants);
      return {
        root: { id, name, path: realDir, status: "ready", linked: true, fileCount: 0 },
        added: true,
      };
    });
  }

  public async pauseDirectory(projectPath: string, rootId: string, paused: boolean) {
    const project = await fs.realpath(projectPath);
    return this.mutate(project, async () => {
      const { manifest, grants } = await this.loadState(project);
      const grant = grants.get(rootId);
      if (!grant?.linked || grant.singleFile || !manifest.roots.some(root => root.linked && root.id === rootId)) {
        throw kernelError("NOT_FOUND", "该目录未在本机关联");
      }
      // Scanning is a local preference, never propagate it to other devices.
      grant.paused = paused;
      await writeJsonAtomic(this.grantIndexPath(project), [...grants.values()]);
      this.forget(project);
    });
  }

  public async unlinkDirectory(projectPath: string, rootId: string): Promise<boolean> {
    const realProject = await fs.realpath(projectPath).catch(() => path.resolve(projectPath));
    return this.mutate(realProject, async () => {
      const { manifest, grants } = await this.loadState(realProject);
      const root = manifest.roots.find(r => r.id === rootId);
      if (!root) return false;
      const grant = grants.get(rootId);
      if (root.references?.length) {
        root.linked = false;
        if (grant) grant.linked = false;
      } else {
        manifest.roots = manifest.roots.filter(r => r.id !== rootId);
        grants.delete(rootId);
      }
      await this.saveState(realProject, manifest, grants);
      return true;
    });
  }

  public async getSnapshot(
    projectPath: string,
    options: { includeHostPaths: boolean },
  ): Promise<LinkedDirectorySnapshot> {
    // Register before the first await: close or grant changes can race even
    // with realpath. A reopened room gets a new, independent scan.
    const scan = { project: path.resolve(projectPath), cancelled: false };
    this.scans.add(scan);
    try {
      scan.project = await fs.realpath(projectPath).catch(() => path.resolve(projectPath));
      return await this.scanDirectory(scan.project, options, scan);
    } finally {
      this.scans.delete(scan);
    }
  }

  private async scanDirectory(
    realProject: string, options: { includeHostPaths: boolean }, scan: { cancelled: boolean },
  ): Promise<LinkedDirectorySnapshot> {
    // A cancelled response must not replace the current snapshot with an empty list.
    const ensureActive = () => {
      if (scan.cancelled) throw kernelError("CONFLICT", "项目已关闭或目录设置已变更，已停止旧扫描。");
    };
    ensureActive();
    const revision = await this.revision(realProject);
    const { manifest, grants } = await this.loadState(realProject);
    const lookup = new Map<string, { entry: LinkedFileEntry; fullPath: string }>();
    const styles = new Map<string, string>();
    const roots: LinkedRoot[] = [];
    const files: LinkedFileEntry[] = [];

    for (const root of manifest.roots) {
      ensureActive();
      if (!root.linked) continue;
      const grant = grants.get(root.id);
      const grantedPath = grant?.path;
      if (!grantedPath) {
        roots.push({
          id: root.id,
          name: root.name,
          status: "unbound",
          linked: true,
          fileCount: 0,
        });
        continue;
      }
      const real = await fs.realpath(grantedPath).catch(() => null);
      if (real !== grantedPath || await isSensitivePath(grantedPath)) {
        roots.push({
          id: root.id,
          name: root.name,
          ...(options.includeHostPaths ? { path: grantedPath } : {}),
          status: "missing",
          linked: true,
          fileCount: 0,
        });
        continue;
      }

      const rootFiles: LinkedFileEntry[] = [];
      if (grant.linked && !grant.singleFile && !grant.paused) {
        const ids = new Map(grant.files.map(file => [file.relative, file.id]));
        const resources = new Map<string, string>();
        await this.walkRoot(grant, grantedPath, 0, rootFiles, ids, allowedBy(grant), ensureActive, resources);
        for (const [relative, full] of resources) styles.set(`${root.id}\0${relative}`, full);
      }
      for (const entry of rootFiles) {
        lookup.set(entry.id, { entry, fullPath: resolveInsideRoot(grantedPath, entry.relative) });
      }
      rootFiles.sort((a, b) => b.modifiedAt - a.modifiedAt);
      files.push(...rootFiles);
      roots.push({
        id: root.id,
        name: root.name,
        ...(options.includeHostPaths ? { path: grantedPath } : {}),
        status: "ready",
        linked: true,
        paused: grant.paused,
        fileCount: rootFiles.length,
      });
    }

    ensureActive();
    this.index.set(realProject, { revision, files: lookup, styles });
    return { roots, files };
  }

  private async walkRoot(
    grant: Grant, currentDir: string, depth: number, out: LinkedFileEntry[],
    ids: Map<string, string>, allowed: ReturnType<typeof allowedBy>, ensureActive: () => void,
    resources: Map<string, string>,
  ): Promise<void> {
    ensureActive();
    if (depth > MAX_SCAN_DEPTH || out.length >= MAX_FILES_PER_ROOT) return;
    const entries = await fs.readdir(currentDir, { withFileTypes: true }).catch(() => []);
    for (const entry of entries) {
      ensureActive();
      if (out.length >= MAX_FILES_PER_ROOT) break;
      if (IGNORED_NAMES.has(entry.name) || entry.name.startsWith(".")) continue;
      const full = path.join(currentDir, entry.name);
      if (entry.isSymbolicLink()) continue;
      if (entry.isDirectory()) {
        if (grant.rules?.recursive !== false) await this.walkRoot(grant, full, depth + 1, out, ids, allowed, ensureActive, resources);
        continue;
      }
      if (!entry.isFile()) continue;
      const classified = classifyFile(entry.name);
      const relative = path.relative(grant.path, full).replace(/\\/g, "/");
      if (!classified) {
        // Preview dependencies are not standalone materials or raw-file IDs.
        if (resources.size < MAX_FILES_PER_ROOT && STYLE_MIME_BY_EXT[path.extname(entry.name).toLowerCase()] &&
            allowed(relative, "other")) resources.set(relative, full);
        continue;
      }
      if (!allowed(relative, classified.kind)) continue;
      const stat = await fs.stat(full).catch(() => null);
      if (!stat) continue;
      out.push({
        id: ids.get(relative) ?? stableFileId(grant.id, relative),
        rootId: grant.id,
        relative,
        name: entry.name,
        kind: classified.kind,
        mimeType: classified.mimeType,
        size: stat.size,
        modifiedAt: Math.trunc(stat.mtimeMs),
        revision: `${stat.size}:${Math.trunc(stat.mtimeMs)}`,
        listed: true,
        status: "ready",
      });
    }
  }

  /** Resolves a linked file ID back to its safe host path for zero-copy placement onto canvas. */
  public async resolveLinkedFile(
    projectPath: string,
    fileId: string,
  ): Promise<{ entry: LinkedFileEntry; fullPath: string }> {
    if (this.index.get(projectPath)?.revision !== await this.revision(projectPath)) {
      await this.getSnapshot(projectPath, { includeHostPaths: false });
    }
    const cached = this.index.get(projectPath)?.files.get(fileId);
    if (!cached) throw kernelError("NOT_FOUND", "关联文件已不可用，请刷新目录。");
    const { entry, fullPath } = cached;
    if (await fs.realpath(fullPath).catch(() => null) !== fullPath || await isSensitivePath(fullPath)) {
      throw kernelError("FORBIDDEN", "关联文件已更改或无法读取。");
    }
    return { entry, fullPath };
  }

  /** Only files admitted by the same live grant and its scan rules are eligible. */
  public async resolveDocumentResource(projectPath: string, documentId: string, relative: string) {
    const { entry: doc } = await this.resolveLinkedFile(projectPath, documentId);
    if (doc.kind !== "markdown" && doc.kind !== "text" && doc.kind !== "html") {
      throw kernelError("BAD_REQUEST", "Expected a document.");
    }
    const target = doc.relative.slice(0, doc.relative.lastIndexOf("/") + 1) + relative;
    const index = this.index.get(projectPath);
    if (index?.files.get(documentId)?.entry === doc) {
      const mimeType = STYLE_MIME_BY_EXT[path.extname(target).toLowerCase()];
      if (mimeType && doc.kind === "html") {
        const fullPath = index.styles.get(`${doc.rootId}\0${target}`);
        if (!fullPath || await fs.realpath(fullPath).catch(() => null) !== fullPath ||
            await isSensitivePath(fullPath) || this.index.get(projectPath) !== index) {
          throw kernelError("NOT_FOUND", "未授权或不可用的样式资源。");
        }
        return { entry: { mimeType }, fullPath };
      }
      // Most IDs are deterministic, but V1 grants can retain UUIDs.
      let image = index.files.get(stableFileId(doc.rootId, target))?.entry;
      if (!image) {
        for (const { entry } of index.files.values()) {
          if (entry.rootId === doc.rootId && entry.relative === target) { image = entry; break; }
        }
      }
      if (image?.kind === "image" && image.rootId === doc.rootId && image.relative === target) {
        const result = await this.resolveLinkedFile(projectPath, image.id);
        if (result.entry === image && this.index.get(projectPath) === index) return result;
      }
    }
    throw kernelError("NOT_FOUND", "图片未列入文档所在的关联目录。");
  }

  /** Safely reads a linked Markdown/text file up to 16 MiB. */
  public async readLinkedText(projectPath: string, fileId: string): Promise<{
    entry: LinkedFileEntry;
    text: string;
  }> {
    const { entry, fullPath } = await this.resolveLinkedFile(projectPath, fileId);
    const { handle } = await openRegularFileNoFollow(fullPath);
    try {
      const buf = await readHandleBounded(handle, MAX_MARKDOWN_BYTES, "Markdown");
      const text = new TextDecoder("utf-8", { fatal: true }).decode(buf);
      return { entry, text };
    } finally {
      await handle.close().catch(() => {});
    }
  }
}
