import { RoomActivity } from "./roomActivity";
import { randomUUID } from "node:crypto";
import { applyPatch, type ScenePatch } from "./scenePatch";
import { acquireProjectLease } from "./projectLease";
import { recoverSceneCommit, type ProjectStore } from "./projectStore";
import {
  kernelError,
  type ClientViewportState,
  type ImageRecordMap,
  type LoadedProject,
  type ProjectSummary,
  type RoomEvent,
  type SceneElement,
  type SceneDocument,
} from "./types";

type RoomListener = (event: RoomEvent) => void;

const PERSIST_DEBOUNCE_MS = 500;

/** Shared lifecycle for V2 projects and workspace boards. No directory intake or Agent access here. */
export abstract class SceneRoom<T extends { scene: SceneDocument; readOnlyReason?: string }, Media = never> {
  // A project can be closed and reopened (or a copy opened) at the same sequence.
  public readonly roomId = randomUUID();
  public seq = 0;
  public closed = false;
  // Only navigation requests that created a new room may abandon it. Any
  // normal open (including MCP) or attached view permanently adopts the room.
  private pendingOpens?: Set<string>;

  reserve(attempt?: string, created = false) {
    if (!attempt) this.pendingOpens = undefined;
    else if (created) this.pendingOpens = new Set([attempt]);
    else this.pendingOpens?.add(attempt);
  }

  abandon(attempt: string) {
    return this.pendingOpens?.delete(attempt) && !this.pendingOpens.size;
  }

  private readonly listeners = new Map<RoomListener, string | undefined>();
  private readonly viewports = new Map<string, ClientViewportState>();
  protected closing: Promise<void> | null = null;
  private sceneDirty = false;
  protected metaDirty = false;
  private persistTimer: ReturnType<typeof setTimeout> | null = null;
  private persistChain: Promise<void> = Promise.resolve();

  constructor(
    public readonly data: T,
    private readonly persistDebounceMs = PERSIST_DEBOUNCE_MS,
    private readonly release?: () => void,
  ) {}

  // RoomEvent retains the legacy field name. A board supplies its own stable ID.
  public abstract get projectId(): string;
  protected abstract assertCurrent(): Promise<unknown>;
  protected abstract persist(writeScene: boolean): Promise<void>;

  private serialize(task: () => Promise<void>) {
    const work = this.persistChain.then(task);
    this.persistChain = work.catch(() => {});
    return work;
  }

  public assertWritable(): Promise<void> {
    return this.serialize(async () => {
      if (this.closed || this.closing) throw kernelError("CONFLICT", "项目正在关闭。");
      await this.assertCurrent();
    });
  }

  public hasOtherViews(clientId: string) {
    return [...this.listeners.values()].some(id => id && id !== clientId);
  }

  public subscribe(listener: RoomListener, clientId?: string): () => void {
    if (clientId) this.reserve();
    this.listeners.set(listener, clientId);
    return () => {
      this.listeners.delete(listener);
    };
  }

  public emit(event: RoomEvent): void {
    for (const listener of this.listeners.keys()) {
      try {
        listener(event);
      } catch {
        // Isolate subscriber errors.
      }
    }
  }

  public setClientViewport(clientId: string, viewport: ClientViewportState): void {
    this.viewports.delete(clientId);
    this.viewports.set(clientId, viewport);
  }

  public removeClientViewport(clientId: string): void {
    this.viewports.delete(clientId);
  }

  public viewportFor(clientId:string) {return this.viewports.get(clientId);}
  public getPrimaryViewport(): ClientViewportState | null {
    let latest: ClientViewportState | null = null;
    for (const vp of this.viewports.values()) {
      latest = vp;
    }
    return latest;
  }

  protected publishMedia?(media: Media): void;

  public updateScene(patch: ScenePatch, origin: string, baseSeq = this.seq, media?: Media): number {
    if (this.data.readOnlyReason) throw kernelError("CONFLICT", this.data.readOnlyReason);
    if (this.closed || this.closing || baseSeq !== this.seq) {
      throw kernelError("CONFLICT", "画布已更新，请同步最新内容。", { seq: this.seq });
    }
    if (!patch.upsert.length && !patch.remove.length && !patch.order && !patch.appState) return this.seq;
    const scene = this.data.scene;
    scene.elements = applyPatch(scene.elements, patch);
    if (patch.appState) scene.appState = { ...scene.appState, ...patch.appState };
    this.seq += 1;
    this.sceneDirty = true;
    this.schedulePersist();
    if (media) this.publishMedia?.(media);
    this.emit({ type: "scene.updated", projectId: this.projectId, seq: this.seq, origin, patch });
    return this.seq;
  }

  public appendElements(upsert: SceneElement[], origin: string, replaceIds?: Set<string>, media?: Media): number {
    const remove = replaceIds ? [...replaceIds].filter(id => !upsert.some(el => el.id === id)) : [];
    return this.updateScene({ upsert, remove }, origin, this.seq, media);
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
    return this.serialize(async () => {
      const writeScene = this.sceneDirty;
      const writeMeta = this.metaDirty;
      if (!writeScene && !writeMeta) return;
      this.sceneDirty = false;
      this.metaDirty = false;
      try {
        await this.persist(writeScene);
      } catch (error) {
        this.sceneDirty = this.sceneDirty || writeScene;
        this.metaDirty = this.metaDirty || writeMeta;
        throw error;
      }
    });
  }

  public async close(reason: string): Promise<void> {
    if (this.closed) return;
    if (this.closing) return this.closing;
    this.closing = this.flush().then(() => {
      this.closed = true;
      this.emit({ type: "room.closed", projectId: this.projectId, reason });
      this.listeners.clear();
      this.viewports.clear();
      this.release?.();
    }).finally(() => { this.closing = null; });
    return this.closing;
  }
}

export class ProjectRoom extends SceneRoom<LoadedProject, ImageRecordMap> {
  readonly activity = new RoomActivity();
  readonly library?: import("./workspaceLibrary").WorkspaceLibrary;
  constructor(data: LoadedProject, private readonly store: ProjectStore | null, debounceMs?: number, release?: () => void) {
    super(data, debounceMs, release);
    this.subscribe(event => { if (event.type === "room.closed") this.activity.close(); });
  }

  public get projectId(): string {
    return this.data.meta.projectId;
  }

  public get projectPath(): string {
    return this.data.projectPath;
  }

  protected assertCurrent():Promise<unknown> {
    return this.store!.assertCurrent(this.data);
  }

  protected persist(writeScene: boolean) {
    return writeScene ? this.store!.saveScene(this.data) : this.store!.saveMetaAndRecords(this.data);
  }

  public agentEpoch = 0;

  public agentWriter(beforeAppend?: () => void, images?: ImageRecordMap) {
    const epoch = this.agentEpoch;
    return (elements: SceneElement[], origin: string, replaceIds?: Set<string>) => {
      beforeAppend?.();
      if (epoch !== this.agentEpoch || this.data.meta.agentAccess?.enabled === false) {
        throw kernelError("FORBIDDEN", "项目已停止接收 Agent 投递。");
      }
      return this.appendElements(elements, origin, replaceIds, images);
    };
  }

  public async setAgentAccess(enabled: boolean) {
    await this.assertWritable();
    if (this.closed || this.closing || this.data.readOnlyReason) throw kernelError("CONFLICT", "项目不可写。");
    this.data.meta.agentAccess = { ...this.data.meta.agentAccess, enabled };
    if (!enabled) this.agentEpoch++;
    this.metaDirty = true;
    this.emit({ type: "agent.access", projectId: this.projectId, enabled });
    await this.flush();
  }

  // Publish prepared media with the same scene revision.
  protected publishMedia(images: ImageRecordMap) {
    if (!Object.keys(images).length) return;
    Object.assign(this.data.imageRecords, images);
    this.emit({ type: "assets.updated", projectId: this.projectId, imageRecords: { ...images } });
  }

  /** Merges imageRecords immediately into room state, persists project.json, and notifies clients. */
  public async mergeImageRecords(records: ImageRecordMap): Promise<void> {
    if (this.data.readOnlyReason) throw kernelError("CONFLICT", this.data.readOnlyReason);
    if (this.closed || this.closing) {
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
}

export class RoomHub {
  private readonly roomsById = new Map<string, ProjectRoom>();
  private readonly idByPath = new Map<string, string>();
  private readonly openingByPath = new Map<string, Promise<ProjectRoom>>();

  constructor(
    private readonly store: ProjectStore,
    private readonly options: { persistDebounceMs?: number; afterOpen?: (room: ProjectRoom) => void; beforeClose?: (room: ProjectRoom) => void } = {},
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

  public async open(rawProjectPath: string, markVisited = false, attempt?: string): Promise<ProjectRoom> {
    const canonical = await this.store.canonicalize(rawProjectPath);
    const existing = this.getByPath(canonical);
    if (existing && !existing.closed) {
      existing.reserve(attempt);
      if (!existing.data.readOnlyReason) await existing.assertWritable();
      if (markVisited) await this.store.rememberRecent(existing.data);
      return existing;
    }
    const inflight = this.openingByPath.get(canonical);
    if (inflight) {
      const room = await inflight;
      room.reserve(attempt);
      return room;
    }
    const promise = (async () => {
      const release = await acquireProjectLease(canonical);
      try {
        await recoverSceneCommit(canonical);
        const loaded = await this.store.readProject(canonical);
        if (this.roomsById.has(loaded.meta.projectId)) {
          throw kernelError("CONFLICT", "同一项目的另一份副本已经打开，请先关闭它。");
        }
        const room = new ProjectRoom(loaded, this.store, this.options.persistDebounceMs, release);
        room.reserve(attempt, true);
        this.roomsById.set(room.projectId, room);
        this.idByPath.set(room.projectPath, room.projectId);
        this.options.afterOpen?.(room);
        await this.store.rememberRecent(loaded).catch(() => {});
        return room;
      } catch (error) {
        release();
        throw error;
      }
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
    name?: string, attempt?: string,
  ): Promise<ProjectRoom> {
    const created = await this.store.createProject(rawProjectPath, name);
    return this.open(created.projectPath, false, attempt);
  }

  public async close(projectId: string, reason = "closed"): Promise<void> {
    const room = this.roomsById.get(projectId);
    if (!room) return;
    this.options.beforeClose?.(room);
    await room.close(reason);
    if (this.roomsById.get(projectId) !== room) return;
    this.roomsById.delete(projectId);
    this.idByPath.delete(room.projectPath);
  }

  public async closeAll(reason = "app-closed"): Promise<void> {
    const ids = [...this.roomsById.keys()];
    await Promise.all(ids.map((id) => this.close(id, reason)));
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
      try {
        const summary = await this.store.recentSummary(entry, canonical);
        if (summary) byPath.set(canonical, summary);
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
    const byId = available.filter(
      (p) => p.projectId === trimmed || p.stableBoardId === trimmed,
    );
    if (byId.length > 1) throw kernelError("CONFLICT", "发现同一项目的多个副本，请指定绝对路径。");
    if (byId.length === 1) return byId[0].projectPath;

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
