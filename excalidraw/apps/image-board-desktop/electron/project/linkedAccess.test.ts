import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { EventEmitter } from "node:events";
import http from "node:http";
import os from "node:os";
import fs from "node:fs/promises";
import path from "node:path";
import type { WebContents } from "electron";
import { LinkedDirectoryStore, registerLinkedStore } from "./linkedDirectories";
import {
  readLinkedText,
  linkedPreview,
  collectLinkedFile,
} from "./linkedAccess";
import { openProjectMediaUrl } from "../projectMediaProtocol";
import { linkedAsset } from "../../src/shared/linkedDirectories";
import { readMarkdown } from "./documentAssets";
let root: string,
  source: string,
  project: string,
  store: LinkedDirectoryStore,
  stop: () => void;
const pick = (name: string) =>
  store.snapshot().files.find((f) => f.relative === name)!.id;
beforeEach(async () => {
  root = await fs.realpath(
    await fs.mkdtemp(path.join(os.tmpdir(), "linked-access-")),
  );
  project = path.join(root, "p");
  source = path.join(root, "s");
  await fs.mkdir(path.join(project, "assets"), { recursive: true });
  await fs.mkdir(source);
  for (const name of ["a.md", "a.pdf", "a.png"])
    await fs.writeFile(path.join(source, name), "original");
  store = await LinkedDirectoryStore.open(project, path.join(root, "profile"));
  await store.link(source);
  stop = registerLinkedStore(store);
});
afterEach(async () => {
  stop();
  await fs.rm(root, { recursive: true, force: true });
});
it("requires a placed reference to collect, serving the real source until a successful copy", async () => {
  const id = pick("a.md");
  const deps = { copyImage: vi.fn(), confirmLarge: async () => true };
  expect(await readLinkedText(store, id)).toEqual("original");
  await expect(collectLinkedFile(store, id, deps)).rejects.toThrow();
  await store.pin([id]);
  const copy = await collectLinkedFile(store, id, deps);
  if (copy.kind !== "document") throw Error("expected a document");
  await fs.writeFile(path.join(source, "a.md"), "new");
  expect(await readLinkedText(store, id)).toBe("new");
  expect(await readMarkdown(project, copy.asset)).toBe("original");
  expect(await fs.readdir(source)).toHaveLength(3);
  await expect(readLinkedText(store, pick("a.png"))).rejects.toThrow();
});
it("keeps a private last preview but does not substitute it for a missing original", async () => {
  const id = pick("a.png");
  await store.pin([id]);
  const render = vi.fn(async () => "data:image/png;base64,YQ==");
  expect(await linkedPreview(store, id, render)).toBe(
    "data:image/png;base64,YQ==",
  );
  await fs.rm(path.join(source, "a.png"));
  await store.scan();
  expect(await linkedPreview(store, id, render)).toBe(
    "data:image/png;base64,YQ==",
  );
  expect(render).toHaveBeenCalledOnce();
  await expect(
    collectLinkedFile(store, id, {
      copyImage: vi.fn(),
      confirmLarge: async () => true,
    }),
  ).rejects.toThrow();
  expect(await fs.readdir(path.join(project, "assets"))).toEqual([]);
});
it("streams authorized linked media and revokes the URL when its project closes", async () => {
  const owner = Object.assign(new EventEmitter(), { id: 69661 });
  const asset = linkedAsset(pick("a.pdf"));
  const url = await openProjectMediaUrl(
    owner as unknown as WebContents,
    project,
    asset,
  );
  const get = () =>
    new Promise<string>((resolve, reject) =>
      http
        .get(url, { headers: { Range: "bytes=1-3" } }, (res) => {
          let data = "";
          res.on("data", (chunk) => (data += chunk));
          res.on("end", () => resolve(res.statusCode + " " + data));
        })
        .on("error", reject),
    );
  expect(await get()).toBe("206 rig");
  stop();
  expect(await get()).toBe("404 ");
  owner.emit("destroyed");
});
