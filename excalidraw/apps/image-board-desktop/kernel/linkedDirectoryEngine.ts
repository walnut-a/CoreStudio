import { createHash, randomUUID } from "node:crypto";
import fs from "node:fs/promises";
import path from "node:path";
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
}

interface StoredManifest {
  version: 1;
  roots: StoredManifestRoot[];
}

interface StoredGrantIndex {
  version: 1;
  paths: Record<string, string>;
}

const MAX_SCAN_DEPTH = 4;
const MAX_FILES_PER_ROOT = 2000;
const IGNORED_NAMES = new Set([
  ".git",
  ".DS_Store",
  "node_modules",
  ".Trash",
  "dist",
  "dist-electron",
  "build",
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
  constructor(private readonly settingsDir: string) {}

  private manifestPath(projectPath: string): string {
    return path.join(projectPath, "linked-directories.json");
  }

  private grantIndexPath(projectPath: string): string {
    const hash = createHash("sha256").update(path.resolve(projectPath)).digest("hex").slice(0, 24);
    return path.join(this.settingsDir, "linked-directories", `${hash}.json`);
  }

  private async loadState(projectPath: string): Promise<{
    manifest: StoredManifest;
    grants: StoredGrantIndex;
  }> {
    const manifest: StoredManifest = { version: 1, roots: [] };
    try {
      const raw = JSON.parse(await fs.readFile(this.manifestPath(projectPath), "utf8"));
      if (raw && Array.isArray(raw.roots)) {
        for (const r of raw.roots) {
          if (r && typeof r.id === "string" && typeof r.name === "string") {
            manifest.roots.push({
              id: r.id,
              name: r.name,
              linked: r.linked !== false,
              ...(r.paused ? { paused: true } : {}),
            });
          }
        }
      }
    } catch {
      // No linked directories yet.
    }

    const grants: StoredGrantIndex = { version: 1, paths: {} };
    try {
      const raw = JSON.parse(await fs.readFile(this.grantIndexPath(projectPath), "utf8"));
      if (raw && raw.paths && typeof raw.paths === "object") {
        for (const [id, p] of Object.entries(raw.paths)) {
          if (typeof p === "string") grants.paths[id] = p;
        }
      } else if (raw && Array.isArray(raw.roots)) {
        // Legacy v1 index format stored `{ roots: [{ id, path }] }`
        for (const r of raw.roots) {
          if (r && typeof r.id === "string" && typeof r.path === "string") {
            grants.paths[r.id] = r.path;
          }
        }
      }
    } catch {
      // No local grants yet.
    }
    return { manifest, grants };
  }

  private async saveState(
    projectPath: string,
    manifest: StoredManifest,
    grants: StoredGrantIndex,
  ): Promise<void> {
    await writeJsonAtomic(this.manifestPath(projectPath), manifest);
    await writeJsonAtomic(this.grantIndexPath(projectPath), grants);
  }

  public async linkDirectory(
    projectPath: string,
    rawDirPath: string,
    options: { skipIfTempOrProject?: boolean } = {},
  ): Promise<{ root: LinkedRoot; added: boolean } | null> {
    if (!path.isAbsolute(rawDirPath)) {
      throw kernelError("BAD_REQUEST", `Linked directory must be an absolute path: ${rawDirPath}`);
    }
    const realDir = await fs.realpath(rawDirPath).catch(() => path.resolve(rawDirPath));
    const realProject = await fs.realpath(projectPath).catch(() => path.resolve(projectPath));

    if (await isSensitivePath(realDir)) {
      if (options.skipIfTempOrProject) return null;
      throw kernelError("FORBIDDEN", "Cannot link sensitive system or credential directories.");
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
      throw kernelError("BAD_REQUEST", `Path is not a readable directory: ${realDir}`);
    }

    const { manifest, grants } = await this.loadState(realProject);
    // Deduplicate by canonical path
    for (const existing of manifest.roots) {
      const granted = grants.paths[existing.id];
      if (!granted) continue;
      const realGranted = await fs.realpath(granted).catch(() => path.resolve(granted));
      if (realGranted === realDir) {
        if (!existing.linked) {
          existing.linked = true;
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
    manifest.roots.push({ id, name, linked: true });
    grants.paths[id] = realDir;
    await this.saveState(realProject, manifest, grants);
    return {
      root: { id, name, path: realDir, status: "ready", linked: true, fileCount: 0 },
      added: true,
    };
  }

  public async unlinkDirectory(projectPath: string, rootId: string): Promise<boolean> {
    const realProject = await fs.realpath(projectPath).catch(() => path.resolve(projectPath));
    const { manifest, grants } = await this.loadState(realProject);
    const before = manifest.roots.length;
    manifest.roots = manifest.roots.filter((r) => r.id !== rootId);
    delete grants.paths[rootId];
    if (manifest.roots.length === before) return false;
    await this.saveState(realProject, manifest, grants);
    return true;
  }

  public async getSnapshot(
    projectPath: string,
    options: { includeHostPaths: boolean },
  ): Promise<LinkedDirectorySnapshot> {
    const realProject = await fs.realpath(projectPath).catch(() => path.resolve(projectPath));
    const { manifest, grants } = await this.loadState(realProject);
    const roots: LinkedRoot[] = [];
    const files: LinkedFileEntry[] = [];

    for (const root of manifest.roots) {
      if (!root.linked) continue;
      const grantedPath = grants.paths[root.id];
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
      const stat = await fs.stat(grantedPath).catch(() => null);
      if (!stat || !stat.isDirectory()) {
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
      await this.walkRoot(grantedPath, grantedPath, root.id, 0, rootFiles);
      rootFiles.sort((a, b) => b.modifiedAt - a.modifiedAt);
      files.push(...rootFiles);
      roots.push({
        id: root.id,
        name: root.name,
        ...(options.includeHostPaths ? { path: grantedPath } : {}),
        status: "ready",
        linked: true,
        fileCount: rootFiles.length,
      });
    }

    return { roots, files };
  }

  private async walkRoot(
    rootDir: string,
    currentDir: string,
    rootId: string,
    depth: number,
    out: LinkedFileEntry[],
  ): Promise<void> {
    if (depth > MAX_SCAN_DEPTH || out.length >= MAX_FILES_PER_ROOT) return;
    const entries = await fs.readdir(currentDir, { withFileTypes: true }).catch(() => []);
    for (const entry of entries) {
      if (out.length >= MAX_FILES_PER_ROOT) break;
      if (IGNORED_NAMES.has(entry.name) || entry.name.startsWith(".")) continue;
      const full = path.join(currentDir, entry.name);
      if (entry.isSymbolicLink()) continue;
      if (entry.isDirectory()) {
        await this.walkRoot(rootDir, full, rootId, depth + 1, out);
        continue;
      }
      if (!entry.isFile()) continue;
      const classified = classifyFile(entry.name);
      if (!classified) continue;
      const stat = await fs.stat(full).catch(() => null);
      if (!stat) continue;
      const relative = path.relative(rootDir, full).replace(/\\/g, "/");
      out.push({
        id: stableFileId(rootId, relative),
        rootId,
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
    const snapshot = await this.getSnapshot(projectPath, { includeHostPaths: true });
    const entry = snapshot.files.find((f) => f.id === fileId);
    if (!entry) {
      throw kernelError("NOT_FOUND", `Linked file not found: ${fileId}`);
    }
    const root = snapshot.roots.find((r) => r.id === entry.rootId);
    if (!root?.path) {
      throw kernelError("NOT_FOUND", `Linked directory is not available: ${entry.rootId}`);
    }
    const fullPath = resolveInsideRoot(root.path, entry.relative);
    if (await isSensitivePath(fullPath)) {
      throw kernelError("FORBIDDEN", "Cannot read from sensitive directory.");
    }
    return { entry, fullPath };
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
