import { kernelError, type SceneElement } from "./types";

export interface ScenePatch {
  upsert: SceneElement[];
  remove: string[];
  order?: string[];
  appState?: Record<string, unknown>;
}

export function validElements(elements: unknown): elements is SceneElement[] {
  if (!Array.isArray(elements)) return false;
  const seen = new Set<string>();
  for (const el of elements) {
    if (!el || typeof el.id !== "string" || !el.id || seen.has(el.id) ||
      typeof el.type !== "string" || !el.type ||
      ![el.x, el.y, el.width, el.height].every(Number.isFinite)) return false;
    seen.add(el.id);
  }
  return true;
}

export function applyPatch(elements: SceneElement[], patch: ScenePatch): SceneElement[] {
  const next = new Map(elements.map(el => [el.id, el]));
  for (const id of patch.remove) next.delete(id);
  for (const el of patch.upsert) next.set(el.id, el);
  if (!patch.order) return [...next.values()];
  const ordered = patch.order.map(id => next.get(id));
  if (ordered.includes(undefined) || new Set(ordered).size !== next.size || ordered.length !== next.size) {
    throw kernelError("BAD_REQUEST", "无效的图层顺序。");
  }
  return ordered as SceneElement[];
}
