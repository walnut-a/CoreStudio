import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { afterEach, beforeEach, expect, it } from "vitest";
import { FavoriteDirectories } from "./favoriteDirectories";

let home: string;
const store = () => new FavoriteDirectories(path.join(home, "settings"), home, path.join(home, "codex"));
beforeEach(async () => {
  home = await fs.realpath(await fs.mkdtemp(path.join(os.tmpdir(), "cs-fav-")));
});
afterEach(async () => { await fs.rm(home, { recursive: true, force: true }); });

it("resolves presets lazily and persists hiding, overrides and reset", async () => {
  const dir = path.join(home, "codex/visualizations");
  const favorites = store();
  expect((await favorites.list()).filter(item => item.available)).toHaveLength(0);
  await fs.mkdir(dir, { recursive: true });
  const visible = (await favorites.list()).filter(item => item.available);
  expect(visible).toHaveLength(1);
  const original = visible[0];
  expect(original).toMatchObject({ preset: true, hidden: false, path: dir });
  const { id } = original;
  await favorites.change({ action: "save", id, name: "我的网页", path: "~/codex" });
  await favorites.change({ action: "hide", id, hidden: true });
  expect((await store().list()).find(d => d.id === id)).toMatchObject({
    name: "我的网页", path: path.join(home, "codex"), hidden: true, modified: true,
  });
  expect((await favorites.change({ action: "reset", id })).find(d => d.id === id)).toEqual(original);
  await expect(favorites.change({ action: "remove", id })).rejects.toThrow();
});

it("validates paths, serializes writes and retains offline custom directories", async () => {
  const favorites = store();
  const dir = path.join(home, "设计 稿");
  await fs.mkdir(dir);
  await fs.symlink(dir, path.join(home, "alias"));
  await fs.writeFile(path.join(home, "item"), "");
  const save = (p: string) => favorites.change({ action: "save", name: "资源", path: p });
  await Promise.all([save(pathToFileURL(dir).href), save(home)]);
  const custom = (await store().list()).filter(d => !d.preset);
  expect(custom).toHaveLength(2);
  for (const invalid of ["~/alias", "~/item", "~/missing", "relative", "/etc"]) {
    await expect(save(invalid)).rejects.toThrow();
  }
  await fs.rmdir(dir);
  expect((await favorites.list()).find(d => d.path === dir)).toMatchObject({ available: false });
});

it("uses the decoded folder name when no custom label was entered", async () => {
  const dir = path.join(home, "工业 设计");
  await fs.mkdir(dir);
  const items = await store().change({ action: "save", name: "", path: pathToFileURL(dir).href });
  expect(items.find(item => !item.preset)?.name).toBe("工业 设计");
});

it("does not overwrite a damaged settings file", async () => {
  const settings = path.join(home, "settings");
  await fs.mkdir(settings);
  const file = path.join(settings, "favorite-directories.json");
  await fs.writeFile(file, "invalid");
  await expect(store().change({ action: "save", name: "设计", path: home })).rejects.toThrow();
  expect(await fs.readFile(file, "utf8")).toBe("invalid");
});

it.each(["Claude", "Cursor"])("keeps %s unconfigured until saved and restores that state on reset", async name => {
  const favorites = store();
  const id = name.toLowerCase();
  await fs.mkdir(path.join(home, "Documents", name), { recursive: true });
  const initial = (await favorites.list()).find(item => item.id === id);
  expect(initial).toMatchObject({ name, path: null, preset: true, available: false, modified: false });
  await expect(favorites.change({ action: "hide", id, hidden: true })).rejects.toThrow();
  await favorites.change({ action: "save", id, name, path: "~/Documents" });
  expect((await store().list()).find(item => item.id === id)).toMatchObject({
    name, path: path.join(home, "Documents"), available: true, modified: true,
  });
  const reset = await favorites.change({ action: "reset", id });
  expect(reset.find(item => item.id === id)).toEqual(initial);
});
