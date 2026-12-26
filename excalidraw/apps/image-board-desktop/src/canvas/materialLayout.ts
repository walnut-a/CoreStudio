import { applyLayout, readItems } from "../../kernel/sceneModel";
import type { SceneElement } from "../../kernel/types";

type Size = { width: number; height: number };
export type Arrangement = "grid" | "row" | "column" | "width";
const gap = 32;
const labelGap = 30;
export const batchInsets = { top: 80, bottom: 80, left: 24, right: 24 };

// Compare candidate row lengths in screen pixels. Titles keep their screen
// height while documents scale, so reserve room for them before fitting.
export function layoutBatch(items: readonly Size[], view: Size, mode: Arrangement = "grid") {
  const count = items.length;
  const availableW = Math.max(1, view.width - batchInsets.left - batchInsets.right);
  const availableH = Math.max(1, view.height - batchInsets.top - batchInsets.bottom);
  let columns = mode === "column" ? 1 : count;
  let scale = 0;
  const automatic = (mode === "grid" || mode === "width") && count > 3;
  for (let n = automatic ? 1 : columns; n <= count && n > 0; n++) {
    let width = 0,
      height = 0,
      rowWidth = 0,
      rowHeight = 0;
    for (let i = 0; i < count; i++) {
      rowWidth += items[i].width + (i % n ? gap : 0);
      rowHeight = Math.max(rowHeight, items[i].height);
      if (i % n === n - 1 || i === count - 1) {
        width = Math.max(width, rowWidth);
        height += rowHeight;
        rowWidth = rowHeight = 0;
      }
    }
    const breaks = Math.ceil(count / n) - 1;
    const reserved = Math.min(availableH * 0.4, labelGap * breaks);
    const zoom = Math.min(
      availableW / width,
      (availableH - reserved) / height,
      availableH / (height + gap * breaks),
    );
    if (zoom > scale) {
      scale = zoom;
      columns = n;
    }
    if (!automatic || (availableW / width < scale && n >= columns + 2)) break;
  }
  const rowGap = Math.max(gap, Math.ceil(labelGap / Math.max(0.05, scale)));
  let x = 0,
    y = 0,
    height = 0;
  return items.map((item, i) => {
    if (i && i % columns === 0) {
      y += height + rowGap;
      x = height = 0;
    }
    const position = { x, y };
    x += item.width + gap;
    height = Math.max(height, item.height);
    return position;
  });
}

export function arrangeMaterials(scene: SceneElement[], ids: readonly string[], view: Size, mode: Arrangement) {
  const selection = new Set(ids);
  const items = readItems(scene.filter((el) => selection.has(el.id)));
  if (items.length !== ids.length || items.length < 2 || items.some((item) => !item.canEditLayout)) {
    throw new Error("请选择可以独立移动的素材。");
  }
  items.sort((a, b) => a.y - b.y || a.x - b.x);
  const left = Math.min(...items.map((item) => item.x));
  const top = items[0].y;
  const sized =
    mode === "width"
      ? items.map((item) => ({
          ...item,
          width: items[0].width,
          height: (item.height * items[0].width) / item.width,
        }))
      : items;
  const positions = layoutBatch(sized, view, mode);
  return applyLayout(
    scene,
    sized.map(({ id, revision, width, height }, i) => ({
      id,
      revision,
      width,
      height,
      x: left + positions[i].x,
      y: top + positions[i].y,
    })),
  );
}

// A label can occupy only the visible part of its own card. In overview
// mode omit it instead of clamping many hit targets to the same edge.
export function labelBounds(x: number, width: number, viewportWidth: number) {
  const left = Math.max(8, x);
  const maxWidth = Math.min(280, Math.min(x + width, viewportWidth - 8) - left);
  return maxWidth >= 60 ? { left, maxWidth } : null;
}
