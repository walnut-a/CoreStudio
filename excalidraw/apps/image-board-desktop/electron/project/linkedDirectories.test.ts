import { afterEach, beforeEach, expect, it, vi } from "vitest";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { LinkedDirectoryStore } from "./linkedDirectories";

let tmp: string,
  project: string,
  profile: string,
  a: string,
  b: string,
  store: LinkedDirectoryStore;
const file = (name: string) =>
  store.snapshot().files.find((f) => f.relative === name)!;
const visible = () =>
  store
    .snapshot()
    .files.filter((f) => f.listed)
    .map((f) => f.relative)
    .sort();
beforeEach(async () => {
  tmp = await fs.realpath(
    await fs.mkdtemp(path.join(os.tmpdir(), "linked-sources-")),
  );
  project = path.join(tmp, "project");
  profile = path.join(tmp, "profile");
  a = path.join(tmp, "方案 A");
  b = path.join(tmp, "方案 B");
  for (const dir of [
    project,
    profile,
    a,
    b,
    path.join(a, "图"),
    path.join(a, "node_modules"),
    path.join(a, ".git"),
  ])
    await fs.mkdir(dir);
  for (const name of [
    "讲稿.md",
    "图/图.svg",
    "页面.html",
    "demo.unknown",
    "node_modules/lib.md",
    ".git/data.txt",
  ])
    await fs.writeFile(path.join(a, name), "v1");
  await fs.writeFile(path.join(b, "讲稿.md"), "v2");
  store = await LinkedDirectoryStore.open(project, profile);
});
afterEach(async () => {
  await fs.rm(tmp, { recursive: true, force: true });
});
it("lists multiple independent local sources, with no project copy and no initial unread files", async () => {
  expect(await fs.readdir(project)).toEqual([]);
  const first = await store.link(a);
  await store.link(b);
  await store.link(a);
  expect(store.snapshot().roots).toHaveLength(2);
  expect(visible()).toEqual(
    ["讲稿.md", "讲稿.md", "图/图.svg", "页面.html"].sort(),
  );
  expect(store.snapshot().files.every((f) => !f.change && !f.pinned)).toBe(
    true,
  );
  expect(store.snapshot().folders.map((f) => f.relative)).toContain("图");
  expect(await fs.readdir(project)).toEqual(["linked-directories.json"]);
  const manifest = await fs.readFile(
    path.join(project, "linked-directories.json"),
    "utf8",
  );
  expect(manifest).not.toContain(tmp);
  expect(manifest).not.toContain("讲稿.md");
  const other = await LinkedDirectoryStore.open(project, profile);
  expect(other.snapshot().roots.find((d) => d.id === first)?.path).toBe(a);
  expect(other.snapshot().files).toHaveLength(4);
});
it("persists per-directory filters and supports hierarchy, opt-in all files and exclusion precedence", async () => {
  const id = await store.link(a);
  await store.configure(id, {
    name: "设计文件",
    rules: { recursive: false, all: true },
  });
  expect(visible()).toEqual(["demo.unknown", "讲稿.md", "页面.html"].sort());
  await store.configure(id, {
    rules: { recursive: true, includeTypes: "md,svg", excludePaths: "图/**" },
  });
  expect(visible()).toEqual(["讲稿.md"]);
  await store.configure(id, {
    rules: {
      includeTypes: "",
      includePaths: "图/**,*.html",
      excludePaths: "",
      excludeTypes: "html",
    },
  });
  store = await LinkedDirectoryStore.open(project, profile);
  expect(visible()).toEqual(["图/图.svg"]);
  expect(file("图/图.svg").change).toBeUndefined();
  expect(store.snapshot().roots[0].name).toBe("设计文件");
});
it("tracks only new and modified files, retains unread across pause/reopen and never pins new arrivals", async () => {
  const id = await store.link(a);
  const original = file("讲稿.md").id;
  await store.pin([original]);
  await store.configure(id, { paused: true });
  await fs.writeFile(path.join(a, "图", "新增.md"), "new");
  await fs.writeFile(path.join(a, "讲稿.md"), "version two");
  await store.scan();
  expect(file("图/新增.md")).toBeUndefined();
  expect(file("讲稿.md").change).toBeUndefined();
  await store.configure(id, { paused: false });
  expect(file("图/新增.md")).toMatchObject({ pinned: false, change: "added" });
  expect(file("讲稿.md")).toMatchObject({
    id: original,
    pinned: true,
    change: "modified",
  });
  await fs.writeFile(path.join(a, "图", "新增.md"), "new revision");
  store = await LinkedDirectoryStore.open(project, profile);
  expect(file("图/新增.md").change).toBe("added");
  expect(file("讲稿.md").change).toBe("modified");
  await store.markRead([original]);
  expect(file("讲稿.md").change).toBeUndefined();
  expect(file("图/新增.md").change).toBe("added");
  await store.markRead();
  expect(store.snapshot().files.some((f) => f.change)).toBe(false);
  await fs.unlink(path.join(a, "图", "新增.md"));
  await store.scan();
  expect(visible()).not.toContain("图/新增.md");
});
it("follows an unambiguous move and atomic saves, keeps references live after unlink without indexing new files", async () => {
  const root = await store.link(a);
  const id = file("讲稿.md").id;
  await store.pin([id, id]);
  await fs.rename(path.join(a, "讲稿.md"), path.join(a, "图", "文稿.md"));
  await store.scan();
  expect(file("图/文稿.md").id).toEqual(id);
  await store.unlink(root);
  expect(visible()).toEqual([]);
  await fs.writeFile(path.join(a, "new.md"), "new");
  await fs.rename(path.join(a, "new.md"), path.join(a, "图", "文稿.md"));
  await fs.writeFile(path.join(a, "unrelated.md"), "another");
  const prior = file("图/文稿.md").revision;
  await store.scan();
  expect(store.snapshot().files).toHaveLength(1);
  expect(file("图/文稿.md").revision).not.toEqual(prior);
  expect(await fs.readFile(await store.resolve(id), "utf8")).toBe("new");
  store = await LinkedDirectoryStore.open(project, profile);
  expect(visible()).toEqual([]);
  expect(await store.resolve(id)).toBe(path.join(a, "图", "文稿.md"));
  expect(store.snapshot().roots.filter((r) => r.linked)).toHaveLength(0);
});
it("distinguishes missing files and offline volumes, restores and relocates roots, and needs fresh grants for a moved project", async () => {
  const root = await store.link(a);
  const id = file("讲稿.md").id;
  await store.pin([id]);
  await fs.unlink(path.join(a, "讲稿.md"));
  await store.scan();
  expect(file("讲稿.md")).toMatchObject({
    status: "missing",
    pinned: true,
    listed: false,
  });
  await fs.rename(a, a + "-old");
  await store.scan();
  expect(file("讲稿.md").status).toEqual("offline");
  await store.relocate(root, b);
  expect(await store.resolve(id)).toEqual(path.join(b, "讲稿.md"));
  const moved = project + "-moved";
  await fs.rename(project, moved);
  store = await LinkedDirectoryStore.open(moved, profile);
  expect(file("讲稿.md").status).toEqual("unbound");
  await expect(store.resolve(id)).rejects.toThrow();
  await store.relocate(root, b);
  expect(await store.resolve(id)).toEqual(path.join(b, "讲稿.md"));
});
it("does not follow unregistered paths, symlinks, or replacements of a directory with a symlink", async () => {
  await fs.symlink(b, path.join(a, "elsewhere"));
  await fs.symlink(path.join(b, "讲稿.md"), path.join(a, "secret.md"));
  await store.link(a);
  expect(visible()).not.toContain("secret.md");
  expect(visible()).not.toContain("elsewhere/讲稿.md");
  await expect(store.resolve("../讲稿.md")).rejects.toThrow();
  const id = file("图/图.svg").id;
  await fs.rename(path.join(a, "图"), path.join(a, "back"));
  await fs.symlink(b, path.join(a, "图"));
  await fs.writeFile(path.join(b, "图.svg"), "outside");
  await expect(store.resolve(id)).rejects.toThrow();
});
it("a file-level reconnection authorizes one file, never its siblings", async () => {
  const id = await store.linkFile(path.join(a, "讲稿.md"));
  expect(await store.resolve(id)).toBe(path.join(a, "讲稿.md"));
  expect(visible()).toEqual([]);
  expect(store.snapshot().files).toHaveLength(1);
  await expect(store.pin([path.join(b, "讲稿.md")])).rejects.toThrow();
  await fs.writeFile(path.join(a, "another.md"), "ignored");
  await store.scan();
  expect(store.snapshot().files).toHaveLength(1);
});

it("retires unused reference paths from the portable project and stops following detached originals, but undo can restore this session's grants", async () => {
  const root = await store.link(a);
  const id = file("讲稿.md").id,
    other = file("页面.html").id;
  await store.pin([id, other]);
  await store.syncPlacements(new Set([id]), new Set([id, other]));
  expect(file("页面.html").pinned).toBe(false);
  const readManifest = () =>
    fs.readFile(path.join(project, "linked-directories.json"), "utf8");
  expect(await readManifest()).not.toContain(other);
  await store.unlink(root);
  await store.syncPlacements(new Set(), new Set([id]));
  expect(store.snapshot().roots).toEqual([]);
  await expect(store.resolve(id)).rejects.toThrow();
  expect(await readManifest()).not.toContain(id);
  await store.syncPlacements(new Set([id, crypto.randomUUID()]), new Set());
  expect(await store.resolve(id)).toBe(path.join(a, "讲稿.md"));
  expect(store.snapshot().roots[0].linked).toBe(false);
  expect(store.snapshot().files).toHaveLength(1);
  await store.syncPlacements(new Set(), new Set([id]));
  store = await LinkedDirectoryStore.open(project, profile);
  await store.syncPlacements(new Set([id]), new Set());
  await expect(store.resolve(id)).rejects.toThrow();
});
it("does not discard a just-pinned source while the placement is on its way to the room", async () => {
  await store.link(a);
  const id = file("讲稿.md").id;
  await store.pin([id]);
  await store.syncPlacements(new Set(), new Set());
  expect(file("讲稿.md").pinned).toBe(true);
});

it("does not mark a later save as read when an earlier preview finishes", async () => {
  await store.link(a);
  await fs.writeFile(path.join(a, "讲稿.md"), "v2");
  await store.scan();
  const first = file("讲稿.md");
  expect(first.change).toBe("modified");
  await fs.writeFile(path.join(a, "讲稿.md"), "version 3");
  await store.scan();
  await store.markRead([first.id], { [first.id]: first.revision });
  expect(file("讲稿.md").change).toBe("modified");
  await store.markRead([first.id], { [first.id]: file("讲稿.md").revision });
  expect(file("讲稿.md").change).toBeUndefined();
});

it("keeps excluded directories out of the tree and skips reading their contents without breaking placed files", async () => {
  const folder = path.join(a, "图");
  await fs.mkdir(path.join(a, "项目", "dist"), { recursive: true });
  await fs.mkdir(path.join(a, "空文件夹"));
  await fs.writeFile(path.join(a, "项目", "dist", "page.html"), "excluded");
  const root = await store.link(a);
  const graphic = file("图/图.svg").id;
  await store.pin([graphic]);
  const reads = vi.spyOn(fs, "readdir");
  try {
    await store.configure(root, {
      rules: { excludePaths: "图/**, **/dist/**" },
    });
    expect(reads.mock.calls.map(([name]) => name)).not.toContain(folder);
    expect(reads.mock.calls.map(([name]) => name)).not.toContain(
      path.join(a, "项目", "dist"),
    );
    expect(store.snapshot().folders).toEqual([]);
    const before = file("图/图.svg").revision;
    await fs.writeFile(path.join(folder, "图.svg"), "v2 changed");
    await store.scan();
    expect(file("图/图.svg")).toMatchObject({
      id: graphic,
      pinned: true,
      listed: false,
      status: "ready",
    });
    expect(file("图/图.svg").revision).not.toBe(before);
    expect(visible()).toEqual(["讲稿.md", "页面.html"].sort());
  } finally {
    reads.mockRestore();
  }
});
it("refreshes only the changed file on an edit and falls back for moves or new files", async () => {
  const rootId = await store.link(a);
  await store.link(b);
  const id = file("讲稿.md").id;
  await store.pin([id]);
  const rescan = (name: string) =>
    store.scan({ changes: new Map([[rootId, new Set([name])]]) });
  const listing = vi.spyOn(fs, "readdir"),
    stat = vi.spyOn(fs, "lstat");
  try {
    await fs.writeFile(path.join(a, "讲稿.md"), "update 2");
    await rescan("讲稿.md");
    expect(file("讲稿.md")).toMatchObject({
      change: "modified",
      pinned: true,
      id,
    });
    expect(listing).not.toHaveBeenCalled();
    expect(stat.mock.calls.map(([name]) => name)).not.toContain(
      path.join(a, "页面.html"),
    );
    await fs.rename(path.join(a, "讲稿.md"), path.join(a, "图", "新位置.md"));
    await rescan("讲稿.md");
    expect(file("图/新位置.md")).toMatchObject({
      id,
      pinned: true,
      status: "ready",
    });
    await fs.writeFile(path.join(a, "新稿.md"), "new");
    await rescan("新稿.md");
    expect(file("新稿.md")).toMatchObject({ change: "added", pinned: false });
    expect(listing.mock.calls.map(([name]) => name)).not.toContain(b);
  } finally {
    listing.mockRestore();
    stat.mockRestore();
  }
});

it("restores a missing pinned file in the listing as soon as its path changes again", async () => {
  const rootId = await store.link(a);
  const name = "讲稿.md",
    id = file(name).id;
  await store.pin([id]);
  const rescan = () =>
    store.scan({ changes: new Map([[rootId, new Set([name])]]) });
  await fs.unlink(path.join(a, name));
  await rescan();
  expect(file(name)).toMatchObject({ id, status: "missing", listed: false });
  await fs.writeFile(path.join(a, name), "recovered");
  await rescan();
  expect(file(name)).toMatchObject({
    id,
    pinned: true,
    status: "ready",
    listed: true,
    change: "modified",
  });
});

it("indexes new files in existing folders without a walk, respecting directory rules and ambiguous moves", async () => {
  const rootId = await store.link(a);
  const refresh = (...paths: string[]) =>
    store.scan({ changes: new Map([[rootId, new Set(paths)]]) });
  const listing = vi.spyOn(fs, "readdir");
  try {
    const oldId = file("讲稿.md").id;
    await fs.writeFile(path.join(a, "排版.css"), "body {}");
    await fs.writeFile(path.join(a, "效果图.png"), "new");
    await fs.writeFile(path.join(a, "图/新图.svg"), "<svg/>");
    await refresh("效果图.png", "图/新图.svg", "排版.css");
    expect(visible()).not.toContain("排版.css");
    expect(file("效果图.png")).toMatchObject({
      change: "added",
      pinned: false,
    });
    expect(file("图/新图.svg")).toMatchObject({
      change: "added",
      pinned: false,
    });
    expect(listing).not.toHaveBeenCalled();
    await fs.rename(path.join(a, "讲稿.md"), path.join(a, "改名.md"));
    await refresh("改名.md");
    expect(file("改名.md").id).toBe(oldId);
    expect(file("讲稿.md")).toBeUndefined();
    await fs.mkdir(path.join(a, "重做"));
    await fs.writeFile(path.join(a, "重做/图.md"), "1");
    await refresh("重做/图.md");
    expect(store.snapshot().folders).toContainEqual({
      rootId,
      relative: "重做",
    });
    await fs.writeFile(path.join(a, ".秘密.md"), "1");
    await refresh(".秘密.md");
    expect(visible()).not.toContain(".秘密.md");
  } finally {
    listing.mockRestore();
  }
});
