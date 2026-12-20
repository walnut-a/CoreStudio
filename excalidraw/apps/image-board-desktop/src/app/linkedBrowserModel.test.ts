import { expect, it } from "vitest";
import {
  defaultDirectoryRules,
  type LinkedDirectorySnapshot,
  type LinkedFile,
} from "../shared/linkedDirectories";
import {
  linkedListing,
  initialDirectoryView,
  linkedCounts,
} from "./linkedBrowserModel";
const file: LinkedFile = {
  id: "1",
  rootId: "a",
  relative: "子目录/说明.md",
  kind: "markdown",
  modifiedAt: 7,
  size: 10,
  pinned: false,
  status: "ready",
  listed: true,
  revision: "1",
  change: "added",
  changedAt: 12,
};
export const snapshot: LinkedDirectorySnapshot = {
  roots: ["a", "b"].map((id) => ({
    id,
    name: "项目 " + id,
    path: "/test/" + id,
    status: "ready",
    rules: defaultDirectoryRules,
    linked: true,
    paused: false,
  })),
  folders: [{ rootId: "a", relative: "子目录" }],
  files: [
    file,
    {
      ...file,
      id: "2",
      rootId: "b",
      relative: "说明.md",
      modifiedAt: 9,
      change: "modified",
      changedAt: 10,
    },
    {
      ...file,
      id: "3",
      relative: "封面.jpg",
      kind: "image",
      change: undefined,
    },
    { ...file, id: "4", listed: false, pinned: true },
  ],
};
it("counts each listed source once and shows unread changes newest first across roots", () => {
  expect(linkedCounts(snapshot)).toEqual({
    total: 2,
    byRoot: new Map([
      ["a", 1],
      ["b", 1],
    ]),
  });
  expect(
    linkedListing(
      snapshot,
      { ...initialDirectoryView, scope: "recent" },
      "tree",
    ).map((r) => r.key),
  ).toEqual(["1", "2"]);
});
it("keeps side tree, flat search, type filter and hierarchical grid scoped and independent of the saved rules", () => {
  const rows = (
    patch: Partial<typeof initialDirectoryView>,
    mode: "tree" | "grid" | "flat",
    expanded?: Set<string>,
  ) =>
    linkedListing(
      snapshot,
      { ...initialDirectoryView, ...patch },
      mode,
      expanded,
    ).map((r) => r.key);
  expect(rows({}, "tree")).toEqual(["a/", "a/子目录", "3", "b/", "2"]);
  expect(rows({ scope: "a" }, "tree", new Set(["a/子目录"]))).toEqual([
    "a/",
    "a/子目录",
    "1",
    "3",
  ]);
  expect(rows({ scope: "a", query: "子目录" }, "flat")).toEqual(["1"]);
  expect(rows({ kind: "markdown" }, "flat")).toEqual(["2", "1"]);
  expect(rows({ query: "/test/b" }, "flat")).toEqual(["2"]);
  expect(rows({}, "grid")).toEqual(["a/", "b/"]);
  expect(rows({ scope: "a", relative: "子目录" }, "grid")).toEqual(["1"]);
  expect(snapshot.files.every((f) => f.status === "ready")).toBe(true);
});
