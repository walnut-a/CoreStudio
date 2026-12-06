import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { expect, it } from "vitest";
import { importHtmlPresentation } from "./htmlPresentations";
import {
  presentationAccess,
  readPresentationResource,
} from "./presentationPermissions";

it("defaults each import to closed, snapshots the chosen folder and revokes access independently", async () => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), "presentation-grants-"));
  try {
    const settings = path.join(root, "profile");
    const folder = path.join(root, "source");
    await fs.mkdir(path.join(root, "assets"));
    await fs.mkdir(path.join(folder, "sub"), { recursive: true });
    const entry = path.join(folder, "demo.html");
    await fs.writeFile(entry, "<main/>");
    await fs.symlink(entry, path.join(folder, "linked.js"));
    await fs.writeFile(path.join(folder, ".private.json"), "private");
    await fs.writeFile(path.join(folder, "sub", "a.js"), "original");
    const asset = await importHtmlPresentation(root, entry);
    const other = await importHtmlPresentation(root, entry);
    const access = (
      change?: Parameters<typeof presentationAccess>[3],
      source?: string,
    ) => presentationAccess(settings, root, asset, change, source);
    expect(await access()).toMatchObject({ local: false, network: false });
    expect((await access()).wasm).toBe(false);
    await access({ permission: "wasm", enabled: true });
    expect(await access()).toMatchObject({ wasm: true, local: false, network: false });
    expect((await presentationAccess(settings, root, other)).wasm).toBe(false);
    await access({ permission: "local", enabled: true }, folder);
    expect(await access({ permission: "wasm", enabled: false })).toMatchObject({ wasm: false, local: true });
    await fs.writeFile(path.join(folder, "sub", "a.js"), "updated");
    const resource = () => readPresentationResource(root, asset, "/sub/a.js");
    expect(await (await resource()).text()).toBe("original");
    await access({ permission: "local", enabled: true }, folder);
    expect(await(await resource()).text()).toBe("updated");
    for (const unavailable of ["/linked.js", "/.private.json"]) {
      await expect(
        readPresentationResource(root, asset, unavailable),
      ).rejects.toThrow();
    }
    expect(
      await presentationAccess(path.join(root, "another-profile"), root, asset),
    ).toMatchObject({
      local: false,
      network: false,
      bundled: true,
    });
    await access({ permission: "network", enabled: true });
    expect(await access({ permission: "local", enabled: false })).toMatchObject(
      { local: false, network: true },
    );
    expect(await presentationAccess(settings, root, other)).toMatchObject({
      local: false,
      network: false,
    });
    await fs.writeFile(path.join(root, "assets", asset), "replacement");
    expect(await access()).toMatchObject({ local: false, network: false });
    await expect(
      readPresentationResource(root, asset, "/../demo.html"),
    ).rejects.toThrow();
  } finally {
    await fs.rm(root, { recursive: true, force: true });
  }
});
