import { applyPatch, type ScenePatch } from "../../kernel/scenePatch";
import type { SceneDocument, SceneElement } from "./types";

type Revision = { seq: number; scene: SceneDocument };
type Save = (change: ScenePatch & { baseSeq: number }) => Promise<{ seq: number }>;

function same(a?: SceneElement, b?: SceneElement) {
  return a === b || (!!a && !!b && a.version === b.version &&
    a.versionNonce === b.versionNonce && !!a.isDeleted === !!b.isDeleted);
}

export function diffScene(before: SceneDocument, after: SceneDocument): ScenePatch {
  const prev = new Map(before.elements.map(el => [el.id, el]));
  const upsert: SceneElement[] = [];
  let cursor = 0, reordered = false;
  for (const el of after.elements) {
    if (!same(prev.get(el.id), el)) upsert.push(el);
    if (before.elements[cursor]?.id === el.id) cursor++;
    else if (cursor < before.elements.length) reordered = true;
    prev.delete(el.id);
  }
  const patch: ScenePatch = { upsert, remove: [...prev.keys()] };
  if (reordered) {
    const order = after.elements.map(el => el.id);
    if (applyPatch(before.elements, patch).some((el, i) => el.id !== order[i])) patch.order = order;
  }
  for (const key of ["viewBackgroundColor", "gridModeEnabled"]) {
    if (before.appState[key] !== after.appState[key]) (patch.appState ??= {})[key] = after.appState[key];
  }
  return patch;
}

const merge = (scene: SceneDocument, patch: ScenePatch): SceneDocument => ({
  ...scene, elements: applyPatch(scene.elements, patch),
  appState: { ...scene.appState, ...patch.appState },
});

// One server revision and one editable view. No operation log or second scene store.
export class SceneSync {
  public scene: SceneDocument;
  public dirty = false;
  private edits = 0;
  private saving?: Promise<void>;
  private readonly conflicts = new Set<string>();

  constructor(
    private base: Revision,
    private readonly save: Save,
    private readonly reload: () => Promise<Revision>,
    private readonly display: (next: Revision, remote: boolean) => void,
  ) {
    this.scene = base.scene;
  }

  get seq() { return this.base.seq; }
  get conflicted() { return this.conflicts.size > 0; }

  edit(elements: SceneElement[], appState?: Record<string, unknown>) {
    // Keep intermediate pointer moves inside the canvas. The shell needs the
    // first change, structural edits and the final position.
    const publish = !this.dirty || this.scene.elements.length !== elements.length;
    this.scene = { ...this.scene, elements, appState: { ...this.scene.appState, ...appState } };
    this.edits++;
    this.dirty = true;
    if (publish) this.display({ seq: this.seq, scene: this.scene }, false);
  }

  async refresh() {
    this.receive(await this.reload());
  }

  async receivePatch(seq: number, patch: ScenePatch, own: boolean) {
    if (seq <= this.seq) return;
    if (seq !== this.seq + 1) return this.receive(await this.reload());
    const revision = { seq, scene: merge(this.base.scene, patch) };
    if (own) this.base = revision;
    else this.receive(revision);
  }

  receive(next: Revision) {
    if (next.seq <= this.seq) return;
    let scene = next.scene;
    if (this.dirty) {
      const local = diffScene(this.base.scene, this.scene);
      const changes = diffScene(this.base.scene, next.scene);
      const touched = new Set([...changes.remove, ...changes.upsert.map(el => el.id)]);
      const disk = new Map(next.scene.elements.map(el => [el.id, el]));
      for (const el of local.upsert) {
        if (touched.has(el.id) && !same(disk.get(el.id), el)) this.conflicts.add(el.id);
      }
      for (const id of local.remove) {
        if (touched.has(id) && disk.has(id)) this.conflicts.add(id);
      }
      if (local.order) {
        const ids = new Set(applyPatch(scene.elements, { ...local, order: undefined }).map(el => el.id));
        local.order = [...local.order.filter(id => ids.delete(id)), ...ids];
      }
      scene = merge(scene, local);
    }
    this.base = next;
    this.scene = scene;
    this.display({ seq: this.seq, scene }, true);
  }

  resolve(keepLocal: boolean) {
    if (!keepLocal) {
      const local = diffScene(this.base.scene, this.scene);
      local.upsert = local.upsert.filter(el => !this.conflicts.has(el.id));
      local.remove = local.remove.filter(id => !this.conflicts.has(id));
      if (local.order) {
        // A rejected deletion restores an element in its remote slot; a rejected
        // edit of a remotely deleted element must not put its ID back in order.
        const remaining = applyPatch(this.base.scene.elements, { ...local, order: undefined });
        const ids = new Set(remaining.map(el => el.id));
        const ordered = local.order.filter(id => ids.has(id));
        const present = new Set(ordered);
        let index = 0;
        local.order = remaining.map(el => present.has(el.id) ? ordered[index++] : el.id);
      }
      this.scene = merge(this.base.scene, local);
      this.display({ seq: this.seq, scene: this.scene }, true);
    }
    this.conflicts.clear();
  }

  flush(): Promise<void> {
    if (!this.dirty) return Promise.resolve();
    return this.saving ??= this.drain().finally(() => { this.saving = undefined; });
  }

  private async drain() {
    let retries = 0;
    while (this.dirty) {
      if (this.conflicted) throw new Error("另一窗口也修改了同一元素，请选择保留哪一版。");
      const edits = this.edits;
      const change = diffScene(this.base.scene, this.scene);
      // Excalidraw can mutate a live element while this request is in flight.
      change.upsert = structuredClone(change.upsert);
      try {
        const { seq } = await this.save({ ...change, baseSeq: this.seq });
        await this.receivePatch(seq, change, true);
        this.dirty = this.edits !== edits || this.conflicted;
        if (!this.dirty) this.display({ seq: this.seq, scene: this.scene }, false);
      } catch (error) {
        if (!(error as { stale?: boolean }).stale || ++retries > 3) throw error;
        this.receive(await this.reload());
      }
    }
  }
}
