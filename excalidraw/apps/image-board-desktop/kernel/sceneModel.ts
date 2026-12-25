import { cardOf } from "./cards";
import type { ImageCrop, SceneElement } from "./types";

// A projection of placements, never an authoritative list of all drawing elements.
type Box = Pick<SceneElement, "x" | "y" | "width" | "height">;
export type LayoutEdit = Box & { id: string; revision: string };
export type SceneChange =
  | { kind: "complete"; elements: SceneElement[]; appState?: Record<string, unknown> }
  | { kind: "layout"; items: readonly LayoutEdit[] };

export type SceneItem = LayoutEdit & { canEditLayout: boolean } & (
    | { kind: "image"; fileId: string; crop?: ImageCrop | null }
    | (NonNullable<ReturnType<typeof cardOf>> & { size?: number })
  );

function readItem(el: SceneElement): SceneItem | undefined {
  if (el.isDeleted || (el.type !== "image" && el.type !== "embeddable")) return;
  const { id, x, y, width, height } = el;
  const revision = [id, el.version, el.versionNonce, x, y, width, height].join(":");
  const canEditLayout = !(
    el.locked ||
    el.containerId ||
    el.frameId ||
    el.angle ||
    (Array.isArray(el.groupIds) && el.groupIds.length) ||
    (Array.isArray(el.boundElements) && el.boundElements.length)
  );
  const placement = { id, x, y, width, height, revision, canEditLayout };
  if (el.type === "image") {
    if (typeof el.fileId !== "string") return;
    return { ...placement, kind: "image", fileId: el.fileId, crop: el.crop && { ...el.crop } };
  }
  const card = cardOf(el);
  if (!card) return;
  const size = el.customData?.size;
  return { ...placement, ...card, size: typeof size === "number" ? size : undefined };
}

export function readItems(elements: readonly SceneElement[]) {
  const items: SceneItem[] = [];
  for (const el of elements) {
    const item = readItem(el);
    if (item) items.push(item);
  }
  return items;
}

// Geometry edits are explicit and atomic. A partial renderer cannot infer deletion,
// detach groups or rewrite metadata by submitting its own view of the scene.
export function applyLayout(elements: SceneElement[], edits: readonly LayoutEdit[]): SceneElement[] {
  const pending = new Map(edits.map((edit) => [edit.id, edit]));
  if (pending.size !== edits.length) throw new Error("不能重复移动同一个元素。");
  let changed = false;
  const result = elements.map((el) => {
    const edit = pending.get(el.id);
    if (!edit) return el;
    pending.delete(el.id);
    const item = readItem(el);
    if (!item || item.revision !== edit.revision) throw new Error("画布内容已变化，请重新选择。");
    const { x, y, width, height } = edit;
    if (![x, y, width, height].every(Number.isFinite) || width <= 0 || height <= 0) {
      throw new Error("画布位置或尺寸无效。");
    }
    if (el.x === x && el.y === y && el.width === width && el.height === height) return el;
    if (!item.canEditLayout) {
      throw new Error("此元素需要在原画布中调整。");
    }
    changed = true;
    return revise(el, { x, y, width, height });
  });
  if (pending.size) throw new Error("画布元素已不存在。");
  return changed ? result : elements;
}

export function revise(element: SceneElement, changes: Partial<SceneElement>): SceneElement {
  return {
    ...element,
    ...changes,
    version: (element.version ?? 1) + 1,
    versionNonce: Math.floor(Math.random() * 2_000_000_000),
    updated: Date.now(),
  };
}
