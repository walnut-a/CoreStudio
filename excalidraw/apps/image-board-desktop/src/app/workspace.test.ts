import { expect, it } from "vitest";
import type { Slide } from "./components/PresentationDeck";
import { initialDirectoryView } from "./linkedBrowserModel";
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
    return p.hidden ? [] : [p.kind === "file" ? p.files[p.index].asset : id];
  });
}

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
  expect(visible(state)).toEqual(["canvas", "a", "b"]);
  expect(state.focus).toBe("file-1");
  expect(state.panes).toHaveLength(3);
  const remaining = [
    { type: "hide", id: "canvas" },
    { type: "close", id: "file-1" },
    { type: "close", id: "file-2" },
    { type: "close", id: "canvas" },
    { type: "hide", id: "canvas" },
  ] as const;
  expect(visible(remaining.reduce(updateWorkspace, state))).toEqual(["canvas"]);
});

it("keeps inline notes distinct, remembers recently viewed files, and never opens invalid items", () => {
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
  expect(state.panes).toHaveLength(3);
  expect(state.recent.map((f) => f.id)).toEqual(["b", "a"]);
  expect(state.panes[0].hidden).toBe(true);
});

it("browses a fixed sequence independently and preserves the source grid when opening a pair", () => {
  const view = { ...initialDirectoryView, query: "支架", scope: "recent" };
  const state = run(
    { type: "grid", view, replaceCanvas: true },
    { type: "open", ids: ["c", "a"], files, replace: "grid-1" },
    { type: "step", id: "file-2", delta: 1 },
    { type: "step", id: "file-2", delta: 1 },
    { type: "restore", id: "grid-1" },
  );
  expect(visible(state)).toEqual(["grid-1", "a", "d"]);
  expect(state.panes[1]).toMatchObject({ view, hidden: false });
  expect(state.recent[0]).toBe(files[3]);
  expect(state.panes[0].hidden).toBe(true);
});

it("resizes neighbors only and changes visual order without moving mounted views", () => {
  const state = run(
    open("a"),
    open("b"),
    { type: "size", left: "canvas", right: "file-1", share: 0.6 },
    { type: "move", id: "file-2", before: "canvas" },
  );
  expect(visible(state)).toEqual(["b", "canvas", "a"]);
  expect(state.panes.map((pane) => pane.id)).toEqual([
    "canvas",
    "file-1",
    "file-2",
  ]);
  expect(state.panes.map((pane) => pane.weight)).toEqual([1.2, 0.8, 1]);
});

it("restores hidden grids with their own filters without replacing another open grid", () => {
  const view = { ...initialDirectoryView, scope: "root" };
  const state = run(
    { type: "grid", view },
    { type: "grid", view: { ...view, scope: "recent" } },
    { type: "directory", id: "grid-1", patch: { query: "coffee" } },
    { type: "hide", id: "grid-1" },
    { type: "grid", view },
  );
  expect(visible(state)).toEqual(["canvas", "grid-1", "grid-2"]);
  expect(state.panes[1]).toMatchObject({ view: { query: "coffee" } });
  expect(state.panes[2]).toMatchObject({ view: { query: "" } });
});
