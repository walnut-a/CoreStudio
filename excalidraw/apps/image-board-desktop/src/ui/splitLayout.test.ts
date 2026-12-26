import { describe, expect, it } from "vitest";
import { createWorkspace, updateWorkspace, workspaceLayout, type WorkspaceState } from "./workspaceState";
import { dropEdge, geometry, ids } from "./splitLayout";
import type { Slide } from "./uiTypes";

const file = (id: string): Slide => ({ id, kind: "image", asset: id, name: id });
const open = (state: WorkspaceState, id: string) => updateWorkspace(state, { type: "open", ids: [id], files: [file(id)] });
const start = () => open(open(createWorkspace(), "a"), "b");
const stack = () => updateWorkspace(start(), { type: "dock", id: "file-2", placement: { target: "file-1", edge: "bottom" } });
function layout(state: WorkspaceState, width = 1600, height = 800) {
  const visible = workspaceLayout(state).panes.filter(p => !p.hidden);
  return geometry(state.layout, new Set(visible.map(p => p.id)), width, height);
}

describe("workspace docking", () => {
  it("定位和放置恢复收起的画布，保留分屏布局和已在全屏的画布", () => {
    const state = stack();
    const minimized = updateWorkspace(state, { type: "hide", id: "canvas" });
    const solo = updateWorkspace(minimized, { type: "solo", id: "file-1" });
    const revealed = updateWorkspace(solo, { type: "revealCanvas" });
    expect(revealed.focus).toBe("canvas");
    expect(revealed.solo).toBeNull();
    expect(revealed.layout).toBe(state.layout);
    expect(revealed.panes).toEqual(state.panes);
    const full = updateWorkspace(state, { type: "solo", id: "canvas" });
    expect(updateWorkspace(full, { type: "revealCanvas" })).toBe(full);
  });

  it("单击浏览只更新一栏，显式分屏保留基准，再点已打开素材不会覆盖基准", () => {
    const browse = (state: WorkspaceState, id: string) => updateWorkspace(state, {
      type: "open", files: [file(id)], ids: [id], preview: true,
    });
    const names = (state: WorkspaceState) => state.panes.flatMap(p => p.kind === "file" ? [p.file.name] : []);
    const first = browse(createWorkspace(), "a");
    const next = browse(first, "b");
    expect(names(first)).toEqual(["a"]);
    expect(names(next)).toEqual(["b"]);
    expect(next.order).toEqual(first.order);
    expect(next.layout).toBe(first.layout);
    const pair = browse(open(next, "b"), "c");
    expect(names(pair)).toEqual(["b", "c"]);
    const changed = browse(browse(pair, "b"), "d");
    expect(names(changed)).toEqual(["b", "d"]);
    const minimized = updateWorkspace(changed, { type: "hide", id: changed.focus });
    expect(names(browse(minimized, "e"))).toEqual(["b", "d", "e"]);
  });

  it("picks four edge zones and leaves the center alone", () => {
    const r = { left: 100, top: 50, width: 800, height: 200 };
    expect(dropEdge(r, 110, 120)).toBe("left");
    expect(dropEdge(r, 890, 120)).toBe("right");
    expect(dropEdge(r, 500, 70)).toBe("top");
    expect(dropEdge(r, 500, 230)).toBe("bottom");
    expect(dropEdge(r, 500, 150)).toBeUndefined();
    expect(dropEdge(r, 500, 100, true)).toBeUndefined();
  });
  it("splits only the target and preserves mount order", () => {
    const s = stack();
    const { boxes, dividers } = layout(s);
    const canvas = boxes.get("canvas")!;
    const photo = boxes.get("file-1")!;
    const materials = boxes.get("materials")!;
    expect(canvas).toMatchObject({ left: 8, top: 8, height: 784 });
    expect(materials.left + materials.width).toBe(1592);
    expect(materials.height).toBe(784);
    expect(photo.left - canvas.left - canvas.width).toBe(6);
    expect(materials.left - photo.left - photo.width).toBe(6);
    expect(boxes.get("file-2")).toEqual({ ...photo, top: 403, height: 389 });
    const divider = dividers.find(d => d.axis === "y")!;
    expect(divider.top + divider.height / 2).toBe(400);
    expect(divider.total).toBe(778);
    expect(dividers.map(d => d.axis).sort()).toEqual(["x", "x", "y"]);
    const swapped = updateWorkspace(s, { type: "dock", id: "file-2", placement: { target: "file-1", edge: "top" } });
    expect(swapped.panes).toBe(s.panes);
    expect(layout(swapped).boxes.get("file-2")?.top).toBe(8);
    expect(layout(swapped).boxes.get("file-1")?.top).toBe(403);
  });
  it("restores ratios after hide, solo and close", () => {
    const s = updateWorkspace(stack(), { type: "size", left: "file-1", right: "file-2", share: .625 });
    expect(layout(s).boxes.get("file-1")?.height).toBe(486);
    const hidden = updateWorkspace(s, { type: "hide", id: "file-1" });
    expect(layout(hidden).boxes.get("file-2")?.height).toBe(784);
    expect(layout(updateWorkspace(hidden, { type: "restore", id: "file-1" })).boxes).toEqual(layout(s).boxes);
    const full = updateWorkspace(s, { type: "solo", id: "canvas" });
    expect(layout(full).boxes.get("canvas")).toEqual({ left: 8, top: 8, width: 1584, height: 784 });
    expect(geometry(s.layout, new Set(["canvas"]), 1600, 800).boxes).toEqual(layout(full).boxes);
    expect(geometry(s.layout, new Set(["materials"]), 1600, 800).boxes.get("materials"))
      .toEqual({ left: 0, top: 0, width: 1600, height: 800 });
    expect(layout(updateWorkspace(full, { type: "solo", id: null })).boxes).toEqual(layout(s).boxes);
    const closed = updateWorkspace(s, { type: "close", id: "file-1" });
    expect(layout(closed).dividers.every(d => d.axis === "x")).toBe(true);
    expect(ids(closed.layout)).toEqual(["canvas", "file-2", "materials"]);
  });
  it("opens below, reuses existing panes, and supports nested left/right splits", () => {
    const s = updateWorkspace(stack(), { type: "open", files: [file("c")], ids: ["c"], placement: { target: "file-1", edge: "right" } });
    const { boxes } = layout(s);
    expect(boxes.get("file-3")?.top).toBe(8);
    expect(boxes.get("file-3")?.height).toBe(389);
    expect(boxes.get("file-3")!.left).toBeGreaterThan(boxes.get("file-1")!.left);
    const moved = updateWorkspace(s, { type: "open", files: [file("c")], ids: ["c"], placement: { target: "canvas", edge: "bottom" } });
    expect(moved.panes.length).toBe(s.panes.length);
    expect(layout(moved).boxes.get("file-3")?.top).toBe(403);
    expect(new Set(ids(moved.layout)).size).toBe(moved.panes.length);
  });
  it("resizes a minimum-width neighbor without shifting another column", () => {
    const s = stack();
    const before = layout(s, 1232);
    const d = before.dividers.find(item => item.b === "materials")!;
    const resized = updateWorkspace(s, { type: "size", left: d.a, right: d.b,
      share: (d.start - 40) / d.total, lengths: d.lengths });
    const after = layout(resized, 1232);
    expect(after.boxes.get("canvas")).toEqual(before.boxes.get("canvas"));
    expect(after.boxes.get("materials")?.width).toBe(328);
    expect(after.boxes.get("file-1")?.height).toBe(389);
  });
  it("retains toolbar visibility per pane across minimize and restore", () => {
    const hidden = updateWorkspace(stack(), { type: "toolbar", id: "file-1", hidden: true });
    const minimized = updateWorkspace(hidden, { type: "hide", id: "file-1" });
    const restored = updateWorkspace(minimized, { type: "restore", id: "file-1" });
    const visibility = (state: WorkspaceState) => state.panes.filter(p => p.kind === "file").map(p => !!p.toolbarHidden);
    expect(visibility(restored)).toEqual([true, false]);
    expect(visibility(updateWorkspace(restored, { type: "toolbar", id: "file-1", hidden: false }))).toEqual([false, false]);
  });
  it("keeps minimum heights and widths on narrow windows", () => {
    const s = stack();
    const { boxes, minHeight, overflows } = layout(s, 500, 280);
    expect(overflows).toBe(true);
    expect(layout(s, 500, 800).overflows).toBe(true);
    expect(layout(s, 1600, 280).overflows).toBe(true);
    expect(layout(s, 1600, 800).overflows).toBe(false);
    expect(minHeight).toBe(382);
    expect(boxes.get("file-1")?.width).toBe(484);
    expect(boxes.get("file-2")?.height).toBe(180);
  });
});
