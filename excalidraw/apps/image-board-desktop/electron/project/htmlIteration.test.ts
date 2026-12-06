import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { randomUUID } from "node:crypto";
import { afterEach, beforeEach, expect, it } from "vitest";
import { applyHtmlWrite, htmlVersion } from "./agentHtmlWrite";
import { inspectPresentationDirectory } from "./presentationDirectory";
import {
  presentationAccess,
  readPresentationResource,
} from "./presentationPermissions";
import {
  importHtmlPresentation,
  listHtmlPresentations,
  presentationEntryPrefix,
  resolvePresentationAsset,
} from "./htmlPresentations";
let root: string;
beforeEach(async () => {
  root = await fs.mkdtemp(path.join(os.tmpdir(), "html-iteration-"));
  await fs.mkdir(path.join(root, "assets"));
});
afterEach(() => fs.rm(root, { recursive: true, force: true }));
it("identifies a folder entry and counts supported bytes, skipping hidden and linked files", async () => {
  const folder = path.join(root, "site");
  await fs.mkdir(folder);
  for (const name of [
    "index.html",
    "B.html",
    "boot.js",
    ".private.js",
    "secret.log",
  ])
    await fs.writeFile(path.join(folder, name), "abc");
  await fs.symlink(path.join(folder, "boot.js"), path.join(folder, "link.js"));
  const listing = await inspectPresentationDirectory(folder);
  expect(listing.entries).toHaveLength(2);
  expect(listing.preferred).toBe(
    path.join(await fs.realpath(folder), "index.html"),
  );
  expect(listing.bytes).toBe(9);
});
it("rejects stale and concurrent HTML edits and rolls back when scene write fails", async () => {
  const asset = "draft-" + randomUUID() + ".html";
  await applyHtmlWrite(root, { asset, source: "first" }, () => true);
  const changes = await Promise.allSettled(
    ["second", "third"].map((source) =>
      applyHtmlWrite(
        root,
        { asset, source, expectedVersion: htmlVersion("first") },
        () => true,
      ),
    ),
  );
  expect(changes.filter((c) => c.status === "fulfilled")).toHaveLength(1);
  const current = await fs.readFile(path.join(root, "assets", asset), "utf8");
  await expect(
    applyHtmlWrite(
      root,
      { asset, source: "discard", expectedVersion: htmlVersion(current) },
      () => {
        throw Error("scene moved");
      },
    ),
  ).rejects.toThrow();
  expect(await fs.readFile(path.join(root, "assets", asset), "utf8")).toBe(
    current,
  );
});
it("invalidates local script access after an archived executable is edited", async () => {
  const site = path.join(root, "site");
  await fs.mkdir(site);
  await fs.writeFile(path.join(site, "index.html"), "page");
  await fs.writeFile(path.join(site, "boot.js"), "first");
  const asset = await importHtmlPresentation(
    root,
    path.join(site, "index.html"),
  );
  const profile = path.join(root, "profile");
  await presentationAccess(
    profile,
    root,
    asset,
    { permission: "local", enabled: true },
    site,
  );
  await fs.writeFile(
    path.join(root, "assets", "." + asset + ".files", "boot.js"),
    "updated",
  );
  expect((await presentationAccess(profile, root, asset)).local).toBe(false);
});
it("retains image grants only for registered IDs in the same project and entry revision", async () => {
  const { createProjectStructure, persistImageAssets } = await import(
    "../projectFs"
  );
  const { projectPath } = await createProjectStructure(root, "Images");
  const png =
    "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+a3ioAAAAASUVORK5CYII=";
  await persistImageAssets({
    projectPath,
    files: [
      {
        fileId: "photo",
        mimeType: "image/png",
        width: 1,
        height: 1,
        dataBase64: png,
        sourceType: "imported",
        createdAt: new Date().toISOString(),
      },
    ],
  });
  const entry = path.join(root, "gallery.html");
  await fs.writeFile(entry, "page");
  const asset = await importHtmlPresentation(projectPath, entry);
  const profile = path.join(root, "settings");
  await expect(
    presentationAccess(profile, projectPath, asset, {
      permission: "images",
      imageIds: ["missing"],
    }),
  ).rejects.toThrow();
  expect(
    await presentationAccess(profile, projectPath, asset, {
      permission: "images",
      imageIds: ["photo"],
    }),
  ).toMatchObject({
    imageIds: ["photo"],
    network: false,
    local: false,
    wasm: false,
  });
  await fs.writeFile(path.join(projectPath, "assets", asset), "changed");
  expect(
    (await presentationAccess(profile, projectPath, asset)).imageIds,
  ).toEqual([]);
});

it("keeps an explicitly selected nested entry relative to the archived folder", async () => {
  const folder = path.join(root, "demo"),
    subdir = "mobile view";
  await fs.mkdir(path.join(folder, subdir), { recursive: true });
  const source = path.join(folder, subdir, "review.html");
  await fs.writeFile(source, "page");
  await fs.writeFile(path.join(folder, subdir, "theme.css"), "local theme");
  await fs.writeFile(path.join(folder, "boot.js"), "shared script");
  const asset = await importHtmlPresentation(root, source, async (asset) => {
    await presentationAccess(
      path.join(root, "settings"),
      root,
      asset,
      { permission: "local", enabled: true },
      folder,
      undefined,
      subdir,
    );
  });
  const prefix = await presentationEntryPrefix(
    await resolvePresentationAsset(root, asset),
    asset,
  );
  const base = "https://example.test/" + prefix + "ticket";
  for (const [ref, expected] of [
    ["theme.css", "local theme"],
    ["../boot.js", "shared script"],
  ]) {
    const result = await readPresentationResource(
      root,
      asset,
      new URL(ref, base).pathname,
    );
    expect(await result.text()).toBe(expected);
  }
});

it("skips node_modules and guards corrupted permission files and malformed paths", async () => {
  const folder = path.join(root, "app");
  await fs.mkdir(path.join(folder, "node_modules", "pkg"), { recursive: true });
  await fs.writeFile(path.join(folder, "index.html"), "<h1>App</h1>");
  await fs.writeFile(
    path.join(folder, "node_modules", "pkg", "huge.js"),
    "x".repeat(4096),
  );
  const listing = await inspectPresentationDirectory(folder);
  expect(listing.bytes).toBe(Buffer.byteLength("<h1>App</h1>"));

  const asset = "named-" + randomUUID() + ".html";
  await applyHtmlWrite(
    root,
    { asset, source: "<p>hello</p>", name: "Hero Demo.html" },
    () => true,
  );
  const listed = await listHtmlPresentations(root);
  expect(listed.find((item) => item.asset === asset)?.name).toBe(
    "Hero Demo.html",
  );

  const profile = path.join(root, "corrupt-profile");
  await presentationAccess(profile, root, asset, {
    permission: "network",
    enabled: true,
  });
  const permDir = path.join(profile, "html-permissions");
  const [grantFile] = await fs.readdir(permDir);
  await fs.writeFile(path.join(permDir, grantFile), "{corrupted-json");
  expect(await presentationAccess(profile, root, asset)).toEqual({
    local: false,
    network: false,
    wasm: false,
    bundled: false,
    imageIds: [],
  });
  await expect(
    readPresentationResource(root, asset, "/%E0%A4%A"),
  ).rejects.toThrow("无效的配套文件路径");
});
