import {
  mkdtemp,
  mkdir,
  readFile,
  readdir,
  rm,
  symlink,
  writeFile,
} from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  importHtmlPresentation,
  listHtmlPresentations,
  serveHtmlPresentation,
  presentationPolicy,
} from "./htmlPresentations";

describe("local HTML presentation assets", () => {
  let root: string;
  beforeEach(async () => {
    root = await mkdtemp(path.join(os.tmpdir(), "corestudio-html-"));
    await mkdir(path.join(root, "assets"));
  });
  afterEach(() => rm(root, { recursive: true, force: true }));

  it("keeps two versions of a dropped file as ordinary independent assets", async () => {
    const add = async (html: string) => {
      const source = path.join(root, "版本 A.HTML");
      await writeFile(source, html);
      return importHtmlPresentation(root, source);
    };
    const a = await add("<button>v1</button>");
    const b = await add("<button>v2</button>");
    expect(a).not.toBe(b);
    expect(
      (await listHtmlPresentations(root)).map((item) => item.asset).sort(),
    ).toEqual([a, b].sort());
    expect(await readFile(path.join(root, "assets", a), "utf8")).toBe(
      "<button>v1</button>",
    );
    const response = await serveHtmlPresentation(root, b);
    expect(await response.text()).toBe("<button>v2</button>");
    expect(response.headers.get("Permissions-Policy")).toBe("fullscreen=()");
    expect(response.headers.get("Content-Security-Policy")).toContain(
      "sandbox allow-scripts allow-same-origin;",
    );
    expect(response.headers.get("Content-Security-Policy")).toContain(
      "default-src 'none'",
    );
  });

  it("keeps original searchable filenames and leaves no partial assets on failure", async () => {
    const source = path.join(root, "source #2.htm");
    await writeFile(source, "A");
    const [a, b] = await Promise.all([
      importHtmlPresentation(root, source),
      importHtmlPresentation(root, source),
    ]);
    expect(await listHtmlPresentations(root)).toEqual(
      expect.arrayContaining(
        [a, b].map((asset) =>
          expect.objectContaining({ asset, name: "source #2.htm", size: 1 }),
        ),
      ),
    );
    await writeFile(path.join(root, "html-presentations.json"), "corrupt");
    await expect(importHtmlPresentation(root, source)).rejects.toThrow();
    expect((await readdir(path.join(root, "assets"))).sort()).toEqual(
      [a, b].sort(),
    );
  });

  it("rejects paths outside the HTML asset namespace and linked assets", async () => {
    const source = path.join(root, "demo.html");
    await writeFile(source, "demo");
    const id = await importHtmlPresentation(root, source);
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

it("allows Wasm compilation independently of filesystem, network, and JavaScript eval", () => {
  const grants = { local: false, network: false, wasm: false };
  expect(presentationPolicy({ ...grants, local: true, network: true })).not.toContain("'wasm-unsafe-eval'");
  const policy = presentationPolicy({ ...grants, wasm: true });
  expect(policy.split("; ").find(directive => directive.startsWith("script-src "))).toContain("'wasm-unsafe-eval'");
  expect(policy).not.toContain("'unsafe-eval'");
  expect(policy).not.toMatch(/'self'|https:/);
});
