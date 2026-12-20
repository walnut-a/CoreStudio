import { expect, it } from "vitest";
import type { Slide } from "./components/PresentationDeck";

import {
  createWorkspace,
  updateWorkspace,
  type WorkspaceAction,
  type WorkspaceState,
} from "./workspace";

const files: Slide[] = ["a", "b", "c", "d"].map((asset) => ({
  id: asset,
  name: "same.png",
  kind: "image",
  asset,
}));
const open = (...ids: string[]): WorkspaceAction => ({
  type: "open",
  files,
  ids,
});
function run(...actions: WorkspaceAction[]) {
  return actions.reduce(updateWorkspace, createWorkspace());
}
function visible(state: WorkspaceState) {
  return state.order.flatMap((id) => {
    const p = state.panes.find((pane) => pane.id === id)!;
    return p.hidden ? [] : [p.kind === "file" ? p.file.asset : id];
  });
}

it("keeps one material pane across list, gallery, reordering and restore", () => {
  const state = run();
  expect(visible(state)).toEqual(["canvas", "materials"]);
  const moved = run(
    { type: "move", id: "materials", before: "canvas" },
    { type: "toggleView" },
    { type: "size", left: "materials", right: "canvas", share: 0.6 },
    { type: "hide", id: "materials" },
    { type: "restore", id: "materials" },
  );
  expect(visible(moved)).toEqual(["materials", "canvas"]);
  expect(moved.panes[1]).toMatchObject({ gallery: true });
  const list = updateWorkspace(moved, { type: "toggleView" });
  expect(list.panes[1].weight).toBe(state.panes[1].weight);
  expect(updateWorkspace(list, { type: "toggleView" })).toEqual(moved);
  expect(
    updateWorkspace(moved, { type: "close", id: "materials" }).panes,
  ).toHaveLength(2);
});

it("opens files by source, restores in place, and leaves one canvas after closing", () => {
  const state = run(
    open("a"),
    open("b"),
    { type: "hide", id: "file-1" },
    {
      type: "open",
      files: [{ ...files[0], id: "other-card" }],
      ids: ["other-card"],
    },
  );
  expect(visible(state)).toEqual(["canvas", "a", "b", "materials"]);
  expect(state.focus).toBe("file-1");
  expect(state.panes).toHaveLength(4);
  const remaining = [
    { type: "hide", id: "materials" },
    { type: "hide", id: "canvas" },
    { type: "close", id: "file-1" },
    { type: "close", id: "file-2" },
    { type: "close", id: "canvas" },
    { type: "hide", id: "canvas" },
  ] as const;
  expect(visible(remaining.reduce(updateWorkspace, state))).toEqual(["canvas"]);
});

it("keeps inline notes distinct and never opens invalid items", () => {
  const notes: Slide[] = files.map((s) => ({
    ...s,
    kind: "markdown",
    asset: "",
    inline: "同名",
  }));
  const state = run(
    { type: "open", files: notes, ids: ["a", "b"], replace: "canvas" },
    open("missing"),
  );
  expect(state.panes).toHaveLength(4);
  expect(state.panes.slice(2)).toMatchObject([
    { file: notes[0] },
    { file: notes[1] },
  ]);
  expect(state.panes[0].hidden).toBe(true);
});

it("opens a pair from the browser without hiding the canvas or retaining a sequence", () => {
  const state = run(
    { type: "toggleView" },
    { type: "open", ids: ["c", "a"], files, replace: "materials" },
  );
  expect(visible(state)).toEqual(["canvas", "a", "c"]);
  expect(state.panes[1]).toMatchObject({ hidden: true, gallery: true });
  expect(state.panes[2]).not.toHaveProperty("files");
  expect(
    visible(updateWorkspace(state, { type: "restore", id: "materials" })),
  ).toEqual(["canvas", "a", "c", "materials"]);
});

it("pairs in browse order when the second file is already open, keeping other panes mounted", () => {
  const before = run(open("b"), open("d"), {
    type: "hide",
    id: "file-1",
  });
  const pair = updateWorkspace(before, {
    type: "open",
    files,
    ids: ["b", "a"],
    replace: "materials",
  });
  expect(visible(pair)).toEqual(["canvas", "a", "b", "d"]);
  expect(pair.panes.map((p) => p.id)).toEqual([
    "canvas",
    "materials",
    "file-1",
    "file-2",
    "file-3",
  ]);
  expect(pair.panes[3]).toBe(before.panes[3]);
  expect(pair.focus).toBe("file-1");
  expect(updateWorkspace(pair, open("a", "b")).order).toEqual(pair.order);
});

it("resizes neighbors only and changes visual order without moving mounted views", () => {
  const state = run(
    open("a"),
    open("b"),
    { type: "size", left: "canvas", right: "file-1", share: 0.6 },
    { type: "move", id: "file-2", before: "canvas" },
  );
  expect(visible(state)).toEqual(["b", "canvas", "a", "materials"]);
  expect(state.panes.map((pane) => pane.id)).toEqual([
    "canvas",
    "materials",
    "file-1",
    "file-2",
  ]);
  expect(state.panes.map((pane) => pane.weight)).toEqual([1.2, 0.28, 0.8, 1]);
});

it("keeps a manually placed browser on the left when opening and pairing from canvas", () => {
  const state = run(
    { type: "move", id: "materials", before: "canvas" },
    open("d"),
    { type: "open", files, ids: ["b", "a"], replace: "canvas" },
  );
  expect(visible(state)).toEqual(["materials", "d", "a", "b"]);
  expect(state.panes[0].hidden).toBe(true);
});

it("keeps the actual list width after dragging the gallery divider, and vice versa", () => {
  const toggle = { type: "toggleView" } as const;
  const size = (share: number): WorkspaceAction => ({
    type: "size",
    left: "file-1",
    right: "materials",
    share,
  });
  const list = run(open("a"), size(0.64));
  const gallery = updateWorkspace(updateWorkspace(list, toggle), size(0.42));
  const ratios = (state: WorkspaceState) =>
    state.panes.map(
      (p) => p.weight / state.panes.reduce((sum, x) => sum + x.weight, 0),
    );
  const back = updateWorkspace(gallery, toggle);
  expect(ratios(back)).toEqual(ratios(list));
  expect(ratios(updateWorkspace(back, toggle))).toEqual(ratios(gallery));
  // A resize between canvas and a file stays shared across browser views.
  const edit = updateWorkspace(back, {
    type: "size",
    left: "canvas",
    right: "file-1",
    share: 0.63,
  });
  const next = updateWorkspace(edit, toggle);
  expect(
    next.panes[0].weight / (next.panes[0].weight + next.panes[2].weight),
  ).toBeCloseTo(0.63);
  expect(ratios(next)[1]).toBeCloseTo(ratios(gallery)[1]);
});
