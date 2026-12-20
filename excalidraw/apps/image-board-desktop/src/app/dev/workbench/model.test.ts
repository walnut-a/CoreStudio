import { describe, expect, it } from "vitest";
import { initialLab, reduceLab, selectFiles } from "./model";
import type { Slide } from "../../components/PresentationDeck";

const files: Slide[] = ["a", "b", "c"].map((id) => ({
  id,
  kind: "image",
  name: id + ".webp",
  asset: id,
}));

describe("workbench preview on top of the desktop workspace", () => {
  const start = initialLab();
  const panel = (
    state: typeof start,
    action: import("../../workspace").WorkspaceAction,
  ) => reduceLab(state, { type: "panel", action });
  const gallery = reduceLab(start, { type: "toggleView" });
  it("切换视图只改变素材栏宽度，不产生新分栏", () => {
    expect(start.layout.order).toEqual(["canvas", "materials"]);
    expect(gallery.layout.order).toEqual(start.layout.order);
    expect(gallery.layout.panes[1].weight).toBeGreaterThan(
      start.layout.panes[1].weight,
    );
    expect(reduceLab(gallery, { type: "toggleView" }).layout).toEqual(
      start.layout,
    );
  });
  it("拖到左侧后切换、收起、恢复，保留顺序和宽度", () => {
    const moved = panel(gallery, {
      type: "move",
      id: "materials",
      before: "canvas",
    });
    const sized = panel(moved, {
      type: "size",
      left: "materials",
      right: "canvas",
      share: 0.6,
    });
    const restored = panel(panel(sized, { type: "hide", id: "materials" }), {
      type: "restore",
      id: "materials",
    });
    expect(restored.layout.order).toEqual(["materials", "canvas"]);
    expect(restored.layout.panes[1]).toMatchObject({ gallery: true });
    expect(restored.layout.panes[1].weight).toBe(sized.layout.panes[1].weight);
    expect(
      reduceLab(reduceLab(restored, { type: "toggleView" }), {
        type: "toggleView",
      }).layout,
    ).toEqual(restored.layout);
  });
  it("打开文件保留素材栏，重复打开复用原文件", () => {
    const open = { type: "alongside" as const, files, ids: ["a"] };
    const next = reduceLab(gallery, open);
    expect(next.layout.order).toEqual(["canvas", "file-1", "materials"]);
    expect(reduceLab(next, open).layout.order).toEqual(next.layout.order);
    expect(next.layout.panes[2]).toMatchObject({ file: files[0] });
  });
  it("素材浏览器可最小化，不能误删或重复创建", () => {
    const hidden = panel(start, { type: "close", id: "materials" });
    expect(hidden.layout.panes[1].hidden).toBe(true);
    expect(
      panel(hidden, { type: "restore", id: "materials" }).layout.order,
    ).toEqual(start.layout.order);
  });
  it("从素材栏并排打开两个文件保留画布", () => {
    const next = reduceLab(start, {
      type: "alongside",
      files,
      ids: ["a", "b"],
      origin: "materials",
    });
    expect(next.layout.panes.filter((p) => p.hidden).map((p) => p.id)).toEqual([
      "materials",
    ]);
  });
  it("selects ranges and toggles individual items", () => {
    const order = ["b", "a", "c"];
    expect(selectFiles(order, ["a"], "c", { shiftKey: true })).toEqual([
      "a",
      "c",
    ]);
    expect(selectFiles(order, ["b", "a"], "b", { metaKey: true })).toEqual([
      "a",
    ]);
    expect(selectFiles(order, ["b", "a"], "c", {})).toEqual(["c"]);
  });
});
