import {
  mkdtemp,
  mkdir,
  readFile,
  rm,
  symlink,
  writeFile,
} from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  importHtmlPresentation,
  serveHtmlPresentation,
} from "./htmlPresentations";

describe("local HTML presentation assets", () => {
  let root: string;
  beforeEach(async () => {
    root = await mkdtemp(path.join(os.tmpdir(), "corestudio-html-"));
    await mkdir(path.join(root, "assets"));
  });
  afterEach(() => rm(root, { recursive: true, force: true }));

  it("keeps two versions of a dropped file as ordinary independent assets", async () => {
    const add = (html: string) =>
      importHtmlPresentation(
        root,
        "版本 A.HTML",
        new TextEncoder().encode(html),
      );
    const a = await add("<button>v1</button>");
    const b = await add("<button>v2</button>");
    expect(a).not.toBe(b);
    expect(await readFile(path.join(root, "assets", a), "utf8")).toBe(
      "<button>v1</button>",
    );
    const response = await serveHtmlPresentation(root, b);
    expect(await response.text()).toBe("<button>v2</button>");
    expect(response.headers.get("Content-Security-Policy")).toContain(
      "sandbox allow-scripts",
    );
    expect(response.headers.get("Content-Security-Policy")).toContain(
      "default-src 'none'",
    );
  });

  it("rejects paths outside the HTML asset namespace and linked assets", async () => {
    const id = await importHtmlPresentation(
      root,
      "demo.html",
      Uint8Array.of(1),
    );
    await expect(
      serveHtmlPresentation(root, "../secret.html"),
    ).rejects.toThrow();
    await expect(serveHtmlPresentation(root, "image.png")).rejects.toThrow();
    await rm(path.join(root, "assets", id));
    await writeFile(path.join(root, "other"), "private");
    await symlink(path.join(root, "other"), path.join(root, "assets", id));
    await expect(serveHtmlPresentation(root, id)).rejects.toThrow();
  });
});
