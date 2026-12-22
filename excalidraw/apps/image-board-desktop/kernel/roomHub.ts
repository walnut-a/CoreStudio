import type { ProjectStore } from "./projectStore";
import {
  kernelError,
  type ClientViewportState,
  type ImageRecordMap,
  type LoadedProject,
  type ProjectSummary,
  type RoomEvent,
  type SceneElement,
} from "./types";

type RoomListener = (event: RoomEvent) => void;

const PERSIST_DEBOUNCE_MS = 500;

export class ProjectRoom {
  public seq = 0;
  public closed = false;

  private readonly listeners = new Set<RoomListener>();
  private readonly viewports = new Map<string, ClientViewportState>();
  private sceneDirty = false;
  private metaDirty = false;
  private persistTimer: ReturnType<typeof setTimeout> | null = null;
  private persistChain: Promise<void> = Promise.resolve();

  constructor(
    public readonly data: LoadedProject,
    private readonly store: ProjectStore,
    private readonly persistDebounceMs = PERSIST_DEBOUNCE_MS,
  ) {}

  public get projectId(): string {
    return this.data.meta.projectId;
  }

  public get projectPath(): string {
    return this.data.projectPath;
  }

  public subscribe(listener: RoomListener): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  public emit(event: RoomEvent): void {
    for (const listener of this.listeners) {
      try {
        listener(event);
      } catch {
        // Isolate subscriber errors.
      }
    }
  }

  public setClientViewport(clientId: string, viewport: ClientViewportState): void {
    this.viewports.set(clientId, viewport);
  }

  public removeClientViewport(clientId: string): void {
    this.viewports.delete(clientId);
  }

  public getPrimaryViewport(): ClientViewportState | null {
    let latest: ClientViewportState | null = null;
    for (const vp of this.viewports.values()) {
      latest = vp;
    }
    return latest;
  }

  /** Updates scene elements (and optional appState), increments seq, broadcasts, and schedules atomic save. */
  public updateScene(input: {
    elements: SceneElement[];
    appState?: Record<string, unknown>;
    origin: string;
  }): number {
    if (this.closed) {
      throw kernelError("CONFLICT", "Project room is closed.");
    }
    this.data.scene.elements = input.elements;
    if (input.appState) {
      this.data.scene.appState = {
        ...this.data.scene.appState,
        ...input.appState,
      };
    }
    this.seq += 1;
    this.sceneDirty = true;
    this.schedulePersist();
    this.emit({
      type: "scene.updated",
      projectId: this.projectId,
      seq: this.seq,
      origin: input.origin,
      elements: this.data.scene.elements,
      ...(input.appState ? { appState: this.data.scene.appState } : {}),
    });
    return this.seq;
  }

  /** Appends new elements atomically (used by Agent deliveries, linked placements, and image generation). */
  public appendElements(
    newElements: SceneElement[],
    origin: string,
    replaceIds?: Set<string>,
  ): number {
    const existing = replaceIds?.size
      ? this.data.scene.elements.filter((el) => !replaceIds.has(el.id))
      : this.data.scene.elements;
    return this.updateScene({
      elements: [...existing, ...newElements],
      origin,
    });
  }

  /** Merges imageRecords immediately into room state, persists project.json, and notifies clients. */
  public async mergeImageRecords(records: ImageRecordMap): Promise<void> {
    if (this.closed) {
      throw kernelError("CONFLICT", "Project room is closed.");
    }
    Object.assign(this.data.imageRecords, records);
    this.metaDirty = true;
    await this.flush();
    this.emit({
      type: "assets.updated",
      projectId: this.projectId,
      imageRecords: { ...records },
    });
  }

  private schedulePersist(): void {
    if (this.persistTimer) return;
    this.persistTimer = setTimeout(() => {
      this.persistTimer = null;
      void this.flush().catch((error) => {
        console.error(`[kernel:persist-failed:${this.projectId}]`, error);
      });
    }, this.persistDebounceMs);
  }

  public async flush(): Promise<void> {
    if (this.persistTimer) {
      clearTimeout(this.persistTimer);
      this.persistTimer = null;
    }
    const work = this.persistChain.then(async () => {
      const writeScene = this.sceneDirty;
      const writeMeta = this.metaDirty;
      if (!writeScene && !writeMeta) return;
      this.sceneDirty = false;
      this.metaDirty = false;
      try {
        if (writeScene) {
          await this.store.saveScene(this.data);
        }
        if (writeMeta) {
          await this.store.saveMetaAndRecords(this.data);
        }
      } catch (error) {
        this.sceneDirty = this.sceneDirty || writeScene;
        this.metaDirty = this.metaDirty || writeMeta;
        throw error;
      }
    });
    this.persistChain = work.catch(() => {});
    await work;
  }

  public async close(reason: string): Promise<void> {
    if (this.closed) return;
    try {
      await this.flush();
    } finally {
      this.closed = true;
      this.emit({ type: "room.closed", projectId: this.projectId, reason });
      this.listeners.clear();
      this.viewports.clear();
    }
  }
}

export class RoomHub {
  private readonly roomsById = new Map<string, ProjectRoom>();
  private readonly idByPath = new Map<string, string>();
  private readonly openingByPath = new Map<string, Promise<ProjectRoom>>();

  constructor(
    private readonly store: ProjectStore,
    private readonly options: { persistDebounceMs?: number } = {},
  ) {}

  public get(projectId: string): ProjectRoom | null {
    return this.roomsById.get(projectId) ?? null;
  }

  public getByPath(projectPath: string): ProjectRoom | null {
    const id = this.idByPath.get(projectPath);
    return id ? this.roomsById.get(id) ?? null : null;
  }

  public listOpen(): ProjectRoom[] {
    return [...this.roomsById.values()];
  }

  public async open(rawProjectPath: string): Promise<ProjectRoom> {
    const canonical = await this.store.canonicalize(rawProjectPath);
    const existing = this.getByPath(canonical);
    if (existing && !existing.closed) {
      return existing;
    }
    const inflight = this.openingByPath.get(canonical);
    if (inflight) {
      return inflight;
    }
    const promise = (async () => {
      const loaded = await this.store.readProject(canonical);
      const existingById = this.roomsById.get(loaded.meta.projectId);
      if (existingById && !existingById.closed) {
        this.idByPath.set(canonical, existingById.projectId);
        return existingById;
      }
      const room = new ProjectRoom(
        loaded,
        this.store,
        this.options.persistDebounceMs,
      );
      this.roomsById.set(room.projectId, room);
      this.idByPath.set(room.projectPath, room.projectId);
      await this.store.rememberRecent(loaded).catch(() => {});
      return room;
    })().finally(() => {
      if (this.openingByPath.get(canonical) === promise) {
        this.openingByPath.delete(canonical);
      }
    });
    this.openingByPath.set(canonical, promise);
    return promise;
  }

  public async createAndOpen(
    rawProjectPath: string,
    name?: string,
  ): Promise<ProjectRoom> {
    const created = await this.store.createProject(rawProjectPath, name);
    return this.open(created.projectPath);
  }

  public async close(projectId: string, reason = "closed"): Promise<void> {
    const room = this.roomsById.get(projectId);
    if (!room) return;
    this.roomsById.delete(projectId);
    for (const [p, id] of this.idByPath) {
      if (id === projectId) this.idByPath.delete(p);
    }
    await room.close(reason);
  }

  public async closeAll(reason = "app-closed"): Promise<void> {
    const ids = [...this.roomsById.keys()];
    await Promise.allSettled(ids.map((id) => this.close(id, reason)));
  }

  /** Lists all open projects plus known recent projects (deduped by canonical path). */
  public async listAvailableProjects(): Promise<ProjectSummary[]> {
    const byPath = new Map<string, ProjectSummary>();
    for (const room of this.roomsById.values()) {
      byPath.set(room.projectPath, {
        projectId: room.projectId,
        name: room.data.meta.name,
        projectPath: room.projectPath,
        stableBoardId: room.data.meta.stableBoardId,
        isOpen: true,
        updatedAt: room.data.meta.updatedAt,
      });
    }
    const recent = await this.store.listRecent();
    for (const entry of recent) {
      const canonical = await this.store.canonicalize(entry.projectPath);
      if (byPath.has(canonical)) continue;
      if (!(await this.store.isCoreStudioProject(canonical))) continue;
      try {
        const loaded = await this.store.readProject(canonical);
        byPath.set(canonical, {
          projectId: loaded.meta.projectId,
          name: loaded.meta.name,
          projectPath: canonical,
          stableBoardId: loaded.meta.stableBoardId,
          isOpen: false,
          updatedAt: loaded.meta.updatedAt,
        });
      } catch {
        // Skip unreadable recent projects cleanly.
      }
    }
    return [...byPath.values()];
  }

  /** Resolves a project by projectId, stableBoardId, exact/canonical path, or case-insensitive name. */
  public async resolveProjectPath(selector?: string): Promise<string> {
    const available = await this.listAvailableProjects();
    if (!selector || !selector.trim()) {
      const open = available.filter((p) => p.isOpen);
      if (open.length === 1) return open[0].projectPath;
      if (open.length === 0 && available.length === 1) {
        return available[0].projectPath;
      }
      throw kernelError(
        "BAD_REQUEST",
        open.length > 1
          ? `Multiple projects are open (${open.map((p) => p.name).join(", ")}). Pass \`project\` name or absolute path.`
          : "No active project found. Pass `project` name or absolute path (call `list_projects` first).",
      );
    }

    const trimmed = selector.trim();
    const byId = available.find(
      (p) => p.projectId === trimmed || p.stableBoardId === trimmed,
    );
    if (byId) return byId.projectPath;

    const byName = available.filter(
      (p) => p.name.toLocaleLowerCase() === trimmed.toLocaleLowerCase(),
    );
    if (byName.length === 1) return byName[0].projectPath;
    if (byName.length > 1) {
      throw kernelError(
        "BAD_REQUEST",
        `Ambiguous project name "${trimmed}". Specify its absolute path instead.`,
      );
    }

    // Check direct filesystem path
    if (trimmed.startsWith("/") || /^[A-Za-z]:[\\/]/.test(trimmed)) {
      const canonical = await this.store.canonicalize(trimmed);
      if (await this.store.isCoreStudioProject(canonical)) {
        return canonical;
      }
      throw kernelError(
        "BAD_REQUEST",
        `Directory is not a valid CoreStudio project (missing project.json): ${trimmed}`,
      );
    }

    throw kernelError("NOT_FOUND", `Project not found: ${trimmed}`);
  }
}
