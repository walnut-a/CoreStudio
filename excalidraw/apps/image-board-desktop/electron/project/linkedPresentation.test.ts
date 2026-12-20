import { beforeEach, afterEach, it, expect } from "vitest";
import fs from "node:fs/promises";
import path from "node:path";
import os from "node:os";
import { linkedAsset } from "../../src/shared/linkedDirectories";
import { LinkedDirectoryStore, registerLinkedStore } from "./linkedDirectories";
import {
  presentationAccess,
  readPresentationResource,
} from "./presentationPermissions";
import {
  serveHtmlPresentation,
  resolvePresentationAsset,
} from "./htmlPresentations";
import { collectPresentation } from "./linkedPresentation";

let tmp: string,
  profile: string,
  project: string,
  source: string,
  asset: string,
  entry: string,
  stop: () => void,
  store: LinkedDirectoryStore;
beforeEach(async () => {
  tmp = await fs.realpath(
    await fs.mkdtemp(path.join(os.tmpdir(), "cs-linked-html-")),
  );
  profile = path.join(tmp, "profile");
  project = path.join(tmp, "project");
  source = path.join(tmp, "source");
  entry = path.join(source, "slides", "index.html");
  await fs.mkdir(path.join(project, "assets"), { recursive: true });
  await fs.mkdir(path.dirname(entry), { recursive: true });
  await fs.writeFile(
    entry,
    '<link href="slide.css" rel="stylesheet"><script src="./main.js"></script><img src="https://cdn.example/online.png">',
  );
  await fs.writeFile(
    path.join(source, "slides", "slide.css"),
    "header{background:url('../cover.png')}",
  );
  await fs.writeFile(
    path.join(source, "slides", "main.js"),
    'import "./plot.mjs"; fetch("model.gltf");',
  );
  await fs.writeFile(path.join(source, "slides", "plot.mjs"), "let a=1;");
  await fs.writeFile(
    path.join(source, "slides", "model.gltf"),
    '{"buffers":[{"uri":"model.bin"}]}',
  );
  await fs.writeFile(path.join(source, "slides", "model.bin"), "bin");
  await fs.writeFile(path.join(source, "cover.png"), "image");
  await fs.writeFile(path.join(source, "private.txt"), "unrelated");
  store = await LinkedDirectoryStore.open(project, profile);
  await store.link(source);
  const id = store.snapshot().files.find((f) => f.kind === "html")!.id;
  await store.pin([id]);
  asset = linkedAsset(id);
  stop = registerLinkedStore(store);
});
afterEach(async () => {
  stop?.();
  await fs.rm(tmp, { recursive: true, force: true });
});
it("reads an external entry only through the player, with previous grants closed and no writes to source or project", async () => {
  expect(() => resolvePresentationAsset(project, asset)).toThrow();
  expect(await (await serveHtmlPresentation(project, asset)).text()).toContain(
    "slide.css",
  );
  expect(await presentationAccess(profile, project, asset)).toMatchObject({
    local: false,
    network: false,
    wasm: false,
  });
  const resource = () =>
    readPresentationResource(project, asset, "/slides/main.js", profile);
  await expect(resource()).rejects.toThrow();
  await presentationAccess(
    profile,
    project,
    asset,
    { permission: "local", enabled: true },
    source,
  );
  expect(await (await resource()).text()).toContain("plot");
  expect(await fs.readdir(path.join(project, "assets"))).toEqual([]);
  expect((await fs.readdir(source)).sort()).toEqual([
    "cover.png",
    "private.txt",
    "slides",
  ]);
  await fs.writeFile(path.join(source, "slides", "main.js"), "changed");
  await expect(resource()).rejects.toThrow();
  expect((await presentationAccess(profile, project, asset)).local).toBe(false);
  await presentationAccess(profile, project, asset, {
    permission: "network",
    enabled: true,
  });
  await fs.writeFile(entry, "modified");
  expect(await presentationAccess(profile, project, asset)).toMatchObject({
    local: false,
    network: false,
  });
  stop();
  await expect(serveHtmlPresentation(project, asset)).rejects.toThrow();
});
it("collects only transitive local dependencies and keeps the new copy offline until explicitly enabled", async () => {
  const result = await collectPresentation(store, asset);
  expect(result.needsNetwork).toBe(true);
  const bundle = path.join(project, "assets", "." + result.asset + ".files");
  expect((await fs.readdir(bundle)).sort()).toEqual([
    ".entry-directory",
    "cover.png",
    "slides",
  ]);
  expect((await fs.readdir(path.join(bundle, "slides"))).sort()).toEqual([
    "main.js",
    "model.bin",
    "model.gltf",
    "plot.mjs",
    "slide.css",
  ]);
  expect(await fs.readFile(path.join(bundle, ".entry-directory"), "utf8")).toBe(
    "slides",
  );
  expect(
    await presentationAccess(profile, project, result.asset),
  ).toMatchObject({ bundled: true, local: false, network: false });
  await fs.rm(source, { recursive: true });
  expect(
    await (await serveHtmlPresentation(project, result.asset)).text(),
  ).toContain("main.js");
  expect(
    await (
      await readPresentationResource(project, result.asset, "/slides/model.bin")
    ).text(),
  ).toBe("bin");
});
it("refuses missing, escaped or symlinked dependencies without leaving an imported asset", async () => {
  for (const src of ["missing.js", "../../profile/foo.js", "secret.js"]) {
    await fs.writeFile(entry, '<script src="' + src + '"></script>');
    if (src === "secret.js")
      await fs.symlink(
        path.join(source, "private.txt"),
        path.join(source, "slides", src),
      );
    await expect(collectPresentation(store, asset)).rejects.toThrow();
    expect(await fs.readdir(path.join(project, "assets"))).toEqual([]);
  }
});

it("notices changes to actually loaded CSS or scripts without treating unrelated siblings as HTML updates", async () => {
  const file = () =>
    store.snapshot().files.find((f) => linkedAsset(f.id) === asset)!;
  const initial = file().revision;
  await presentationAccess(
    profile,
    project,
    asset,
    { permission: "local", enabled: true },
    source,
  );
  await (
    await readPresentationResource(project, asset, "/slides/slide.css", profile)
  ).text();
  await fs.writeFile(path.join(source, "slides", "not-used.js"), "skip");
  await store.scan();
  expect(file().revision).toBe(initial);
  expect(file().change).toBeUndefined();
  await fs.writeFile(
    path.join(source, "slides", "slide.css"),
    "header{background:black}",
  );
  await store.scan();
  expect(file().revision).not.toBe(initial);
  expect(file().change).toBe("modified");
  await store.markRead();
  const after = file().revision;
  await store.scan();
  expect(file().revision).toBe(after);
  expect(file().change).toBeUndefined();
  expect((await presentationAccess(profile, project, asset)).local).toBe(false);
  await expect(
    readPresentationResource(project, asset, "/slides/slide.css", profile),
  ).rejects.toThrow();
});
it("collects unquoted and space-containing URLs, ignores commented-out resources and does not mistake an SVG namespace for the network", async () => {
  await fs.writeFile(
    entry,
    '<!-- <img src="removed.png"> --><img src=../cover.png><link rel=stylesheet href="new.css"><svg xmlns="http://www.w3.org/2000/svg"></svg>',
  );
  await fs.writeFile(
    path.join(source, "slides", "new.css"),
    '/*url(missing.png)*/ body{background: url("hero 1.svg")}',
  );
  await fs.writeFile(
    path.join(source, "slides", "hero 1.svg"),
    '<svg xmlns="http://www.w3.org/2000/svg"/>',
  );
  const result = await collectPresentation(store, asset);
  expect(result.needsNetwork).toBe(false);
  const files = await fs.readdir(
    path.join(project, "assets", "." + result.asset + ".files"),
    { recursive: true },
  );
  expect(files).toEqual(
    expect.arrayContaining([
      "slides/hero 1.svg",
      "cover.png",
      "slides/new.css",
    ]),
  );
});

it("collects literal and played resources against the folder chosen in the player, without copying its other files", async () => {
  const slides = path.dirname(entry);
  await fs.writeFile(
    entry,
    '<img src="/cover.png"><script>fetch("page-" + n + ".bin")</script>',
  );
  await fs.writeFile(path.join(slides, "cover.png"), "correct cover");
  await fs.writeFile(path.join(slides, "page-2.bin"), "page 2");
  await store.scan();
  await presentationAccess(
    profile,
    project,
    asset,
    { permission: "local", enabled: true },
    slides,
  );
  await (
    await readPresentationResource(project, asset, "/page-2.bin", profile)
  ).text();
  const result = await collectPresentation(store, asset);
  const bundle = path.join(project, "assets", "." + result.asset + ".files");
  expect((await fs.readdir(bundle)).sort()).toEqual([
    "cover.png",
    "page-2.bin",
  ]);
  expect(await fs.readFile(path.join(bundle, "cover.png"), "utf8")).toBe(
    "correct cover",
  );
  expect(
    await (
      await readPresentationResource(project, result.asset, "/page-2.bin")
    ).text(),
  ).toBe("page 2");
});
