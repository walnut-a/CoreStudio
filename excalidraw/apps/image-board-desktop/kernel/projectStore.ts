import { randomUUID } from "node:crypto";
import fs from "node:fs/promises";
import path from "node:path";
import { resolveInsideRoot, writeJsonAtomic } from "./fsSafe";
import {
  kernelError,
  type ImageRecordMap,
  type LoadedProject,
  type ProjectMeta,
  type RecentProjectEntry,
  type SceneDocument,
} from "./types";

const DEFAULT_SCENE_FILE = "scene.excalidraw.json";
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

export class ProjectStore {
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

  /**
   * Losslessly loads any v1 or v2 CoreStudio project directory.
   * Preserves all existing elements, crops, imageRecords, agentAccess, and custom fields.
   */
  public async readProject(rawProjectPath: string): Promise<LoadedProject> {
    const projectPath = await this.canonicalize(rawProjectPath);
    const projectFile = path.join(projectPath, "project.json");
    let rawMeta: Record<string, unknown>;
    try {
      const content = await fs.readFile(projectFile, "utf8");
      const parsed = JSON.parse(content);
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
    if (
      rawMeta.imageRecords &&
      typeof rawMeta.imageRecords === "object" &&
      !Array.isArray(rawMeta.imageRecords)
    ) {
      imageRecords = { ...(rawMeta.imageRecords as ImageRecordMap) };
    } else if (imageRecordsFile !== "project.json") {
      try {
        const separatePath = resolveInsideRoot(projectPath, imageRecordsFile);
        const raw = JSON.parse(await fs.readFile(separatePath, "utf8"));
        if (raw && typeof raw === "object" && !Array.isArray(raw)) {
          imageRecords = { ...(raw as ImageRecordMap) };
        }
      } catch {
        // Ignore missing legacy separate file if empty.
      }
    }

    // Load scene file (prefer declared sceneFile, fallback to scene.excalidraw.json / scene.excalidraw)
    const scene = await this.readSceneFile(projectPath, sceneFile);

    return {
      projectPath,
      meta,
      scene,
      imageRecords,
    };
  }

  private async readSceneFile(
    projectPath: string,
    declaredSceneFile: string,
  ): Promise<SceneDocument> {
    const candidates = [
      declaredSceneFile,
      DEFAULT_SCENE_FILE,
      "scene.excalidraw",
    ];
    for (const candidate of new Set(candidates)) {
      const fullPath = resolveInsideRoot(projectPath, candidate);
      try {
        const raw = JSON.parse(await fs.readFile(fullPath, "utf8"));
        if (raw && typeof raw === "object" && Array.isArray(raw.elements)) {
          return {
            ...createEmptyScene(),
            ...raw,
            type: "excalidraw",
            elements: raw.elements,
            appState:
              raw.appState && typeof raw.appState === "object"
                ? raw.appState
                : {},
            files: {},
          };
        }
      } catch (error) {
        if ((error as NodeJS.ErrnoException)?.code === "ENOENT") continue;
        throw kernelError(
          "BAD_REQUEST",
          `Failed to parse scene file ${candidate}: ${
            error instanceof Error ? error.message : String(error)
          }`,
        );
      }
    }
    return createEmptyScene();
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
    const scene = createEmptyScene();
    await fs.mkdir(path.join(projectPath, meta.assetsDir), { recursive: true });
    await fs.mkdir(path.join(projectPath, meta.exportsDir), { recursive: true });
    await writeJsonAtomic(path.join(projectPath, meta.sceneFile), scene);
    await writeJsonAtomic(path.join(projectPath, "project.json"), {
      ...meta,
      imageRecords: {},
    });
    const loaded: LoadedProject = {
      projectPath,
      meta,
      scene,
      imageRecords: {},
    };
    await this.rememberRecent(loaded);
    return loaded;
  }

  /** Atomically persists scene.excalidraw.json without embedding binary dataURLs in `files`. */
  public async saveScene(project: LoadedProject): Promise<void> {
    const scenePath = resolveInsideRoot(project.projectPath, project.meta.sceneFile);
    const toPersist: SceneDocument = {
      ...project.scene,
      files: {},
    };
    await writeJsonAtomic(scenePath, toPersist);
  }

  /** Atomically persists project.json (including imageRecords and updated timestamp). */
  public async saveMetaAndRecords(project: LoadedProject): Promise<void> {
    project.meta.updatedAt = new Date().toISOString();
    const projectFile = path.join(project.projectPath, "project.json");
    await writeJsonAtomic(projectFile, {
      ...project.meta,
      imageRecords: project.imageRecords,
    });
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
