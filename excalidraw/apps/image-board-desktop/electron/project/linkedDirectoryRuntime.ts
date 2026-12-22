import { watch, type FSWatcher } from "node:fs";
import { LinkedDirectoryStore, registerLinkedStore } from "./linkedDirectories";
import {
  sourceIdFromLink,
  type LinkedDirectorySnapshot,
} from "../../src/shared/linkedDirectories";
import type { ProjectRoom } from "../room/projectRoom";

const activeRuntimes = new Map<string, LinkedDirectoryRuntime>();
export function findLinkedDirectoryRuntime(project: string) {
  return activeRuntimes.get(project) ?? null;
}

export class LinkedDirectoryRuntime {
  private stopped = false;
  private listeners = new Map<string, { folder: string; watcher: FSWatcher }>();
  private pending: Promise<unknown> = Promise.resolve();
  private refreshTimer?: ReturnType<typeof setTimeout>;
  private pendingChanges = new Map<string, Set<string> | null>();
  private firstChangeAt = 0;
  private refreshQueued = false;
  private pollMs = 0;
  private reconcileTimer?: ReturnType<typeof setInterval>;
  private running = false;
  private unbind: () => void;
  private detachRoom?: () => void;
  private previous: LinkedDirectorySnapshot;
  get isClosed() {
    return this.stopped;
  }
  get store() {
    return this.activeStore;
  }
  private bindStore(store: LinkedDirectoryStore) {
    const unbindStore = registerLinkedStore(store);
    activeRuntimes.set(store.project, this);
    return () => {
      unbindStore();
      if (activeRuntimes.get(store.project) === this) {
        activeRuntimes.delete(store.project);
      }
    };
  }
  private constructor(
    private activeStore: LinkedDirectoryStore,
    private changed: (
      snapshot: LinkedDirectorySnapshot,
      updated: string[],
    ) => void,
    private report: (error: unknown) => void,
  ) {
    this.unbind = this.bindStore(activeStore);
    this.previous = activeStore.snapshot();
    this.watchRoots();
  }
  static async open(
    project: string,
    profile: string,
    changed: (snapshot: LinkedDirectorySnapshot, updated: string[]) => void,
    report: (error: unknown) => void = () => {},
  ) {
    return new LinkedDirectoryRuntime(
      await LinkedDirectoryStore.open(project, profile),
      changed,
      report,
    );
  }
  run<T>(operation: (store: LinkedDirectoryStore) => Promise<T>): Promise<T> {
    const result = this.pending.then(async () => {
      if (this.stopped) throw new Error("项目已关闭");
      const store = this.store;
      const version = store.version;
      try {
        return await operation(store);
      } finally {
        if (
          !this.stopped &&
          (store !== this.store || version !== store.version)
        ) {
          const previous = new Map(
            this.previous.files.map((file) => [file.id, file]),
          );
          this.previous = this.store.snapshot();
          this.watchRoots();
          const updated = this.previous.files
            .filter((file) => {
              const prior = previous.get(file.id);
              return (
                !!prior &&
                (prior.revision !== file.revision ||
                  prior.status !== file.status ||
                  prior.relative !== file.relative)
              );
            })
            .map((f) => f.id);
          this.changed(this.previous, updated);
        }
      }
    });
    this.pending = result.catch(() => {});
    return result;
  }
  bindRoom(room: Pick<ProjectRoom, "subscribe" | "getSnapshot">) {
    if (this.stopped || this.detachRoom) return;
    let previous = new Set(
      this.previous.files.filter((f) => f.pinned).map((f) => f.id),
    );
    const reconcile = () => {
      if (this.stopped || !this.store.needsPlacementSync) return;
      const snapshot = room.getSnapshot();
      if (snapshot.persistedSequence !== snapshot.sequence) return;
      const ids = new Set<string>();
      for (const element of snapshot.scene.elements) {
        if (
          element.isDeleted ||
          element.type !== "embeddable" ||
          typeof element.link !== "string"
        )
          continue;
        const id = sourceIdFromLink(element.link);
        if (id) ids.add(id);
      }
      // A pin can precede the first saved scene that contains it. Release
      // only placements known to have been present in the previous scene.
      void this.run(async (store) => {
        await store.syncPlacements(ids, previous);
        previous = ids;
      }).catch(this.report);
    };
    this.detachRoom = room.subscribe((event) => {
      if (event.type === "scene.persisted") reconcile();
      if (event.type === "participants.changed") {
        const project = event.identity.canonicalProjectPath;
        if (project === this.store.project) return;
        // The room verified a rename. Keep portable placements but reload
        // the read grants for this exact location, just like a cold open.
        void this.run(async (store) => {
          if (project === store.project) return;
          const next = await LinkedDirectoryStore.open(project, store.profile);
          if (this.stopped) return;
          this.unbind();
          this.activeStore = next;
          this.unbind = this.bindStore(next);
          this.pendingChanges.clear();
        }).catch((error) => {
          this.report(error);
          this.close();
        });
      }
    });
    reconcile();
  }
  private watchRoots() {
    const roots = this.previous.roots;
    const desired = new Map(
      roots
        .filter((r) => r.linked && r.path && !r.paused && r.status === "ready")
        .map((r) => [r.id, r.path!]),
    );
    for (const [id, record] of this.listeners)
      if (desired.get(id) !== record.folder) {
        record.watcher.close();
        this.listeners.delete(id);
      }
    for (const [id, folder] of desired) {
      if (this.listeners.has(id)) continue;
      try {
        const watcher = watch(
          folder,
          { recursive: true, persistent: false },
          (_, name) => {
            if (
              name &&
              name
                .split(/[/\\]/)
                .some((part) => part.startsWith(".") || part === "node_modules")
            )
              return;
            this.schedule(id, name || undefined);
          },
        );
        this.listeners.set(id, { folder, watcher });
        // fs.watch has no ready event. Reconcile once after it settles so
        // writes between the initial scan and subscription are not lost.
        this.schedule(id);
        watcher.on("error", () => {
          watcher.close();
          this.listeners.delete(id);
          this.schedule(id);
        });
      } catch {
        /* Removable volumes may not support notifications. Reconcile below. */
      }
    }
    // Avoid postponing fallback checks whenever another root changes.
    const inactive = roots.some(
      (root) => root.path && !this.listeners.has(root.id),
    );
    const ms = inactive ? 2000 : this.listeners.size ? 45000 : 0;
    if (this.pollMs === ms) return;
    this.pollMs = ms;
    clearInterval(this.reconcileTimer);
    if (!ms) return;
    let iteration = 0;
    this.reconcileTimer = setInterval(() => {
      if (this.running || this.stopped) return;
      this.running = true;
      const onlyInactive = inactive && ++iteration % 20 !== 0;
      void this.run(async (store) => {
        if (!onlyInactive) return store.scan();
        const changes = new Map<string, null>();
        for (const root of this.previous.roots) {
          if (root.path && !this.listeners.has(root.id))
            changes.set(root.id, null);
        }
        if (changes.size) await store.scan({ changes });
      })
        .catch(this.report)
        .finally(() => {
          this.running = false;
        });
    }, ms);
    this.reconcileTimer.unref?.();
  }
  private schedule(id: string, path?: string) {
    if (this.stopped) return;
    const changed = this.pendingChanges.get(id);
    if (changed !== null) {
      if (!path || (changed && changed.size >= 64))
        this.pendingChanges.set(id, null);
      else
        this.pendingChanges.set(id, (changed ?? new Set<string>()).add(path));
    }
    if (this.refreshQueued) return;
    // Give an atomic save time to settle, but do not wait for a busy Agent
    // to finish its whole batch before reporting the first completed files.
    if (!this.refreshTimer) this.firstChangeAt = Date.now();
    clearTimeout(this.refreshTimer);
    const delay = Math.min(
      350,
      Math.max(0, this.firstChangeAt + 1800 - Date.now()),
    );
    this.refreshTimer = setTimeout(() => {
      this.refreshTimer = undefined;
      this.refreshQueued = true;
      void this.run(async (store) => {
        this.refreshQueued = false;
        const changes = this.pendingChanges;
        this.pendingChanges = new Map();
        await store.scan({ changes });
      }).catch(this.report);
    }, delay);
  }
  close() {
    this.stopped = true;
    this.detachRoom?.();
    this.unbind();
    clearInterval(this.reconcileTimer);
    clearTimeout(this.refreshTimer);
    for (const { watcher } of this.listeners.values()) watcher.close();
    this.listeners.clear();
    this.pendingChanges.clear();
  }
}
