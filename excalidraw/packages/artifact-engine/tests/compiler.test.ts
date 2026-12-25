import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { prepareArtifact } from "../src/compiler";

// The workspace runner mixes jsdom typed arrays with Node's TextEncoder.
// esbuild requires both to belong to the same realm. Standalone tests use Node.
beforeAll(() => {
  const bytes = new TextEncoder().encode("");
  if (!(bytes instanceof Uint8Array)) {
    vi.stubGlobal("Uint8Array", Object.getPrototypeOf(bytes).constructor);
  }
});
afterAll(() => vi.unstubAllGlobals());

const doc = '<main>样例</main><script type="module" src="./src/app.js"></script>';
const run = (source: string, files: Record<string, string> = {}, entry = "index.html") =>
  prepareArtifact({ entry, files: new Map(Object.entries({ [entry]: source, ...files })) });

describe("authorized artifact compilation", () => {
  it("keeps ordinary HTML byte-for-byte without loading a compiler", async () => {
    const html = '<!doctype html><script>const x = "import a"</script><h2>页面</h2>';
    const transform = vi.fn();
    const result = await prepareArtifact(
      { entry: "page.html", files: new Map([["page.html", html]]) },
      { transform }
    );
    expect(result).toEqual({ html, dependencies: [], diagnostics: [] });
    expect(transform).not.toHaveBeenCalled();
  });
  it("reports missing resources by safe basename without leaking paths or credentials", async () => {
    const html =
      '<img src="private/photo.png?token=secret"><link rel="stylesheet" href="other/theme.css"><script type="module" src="/Users/secret/app.js"></script>';
    const result = await run(html);
    expect(result.diagnostics).toEqual(
      expect.arrayContaining([
        { code: "missing", name: "photo.png" },
        { code: "missing", name: "theme.css" },
        { code: "denied" },
      ])
    );
    expect(result.html).toBeUndefined();
    expect(JSON.stringify(result)).not.toMatch(/secret|private|other|Users/);
  });
  it("bundles the reachable static graph and JSON without executing or modifying sources", async () => {
    const js = 'import {label} from "./label.mjs"; document.title=label;';
    const result = await run(doc, {
      "src/app.js": js,
      "src/label.mjs": 'import data from "../info.json"; export const label = data.name;',
      "info.json": '{"name":"松石绿"}',
      "unused.js": "broken!!!",
    });
    expect(result.diagnostics).toEqual([]);
    expect(result.dependencies).toEqual(["info.json", "src/app.js", "src/label.mjs"]);
    expect(result.html).toContain("松石绿");
    expect(result.html).not.toContain('src="./src/app.js"');
  });
  it("handles inline modules without changing adjacent markup", async () => {
    const result = await run('<b>前</b><script type="module">import "./app.js"</script><b>后</b>', {
      "app.js": 'document.title="</script><img src=x>"',
    });
    expect(result.html).toMatch(/^<b>前<\/b>.*<b>后<\/b>$/s);
    expect(result.html).not.toContain("</script><img");
  });
  it.each([
    ['import "./absent.js"', "missing"],
    ['import "../%2e%2e/config.js"', "denied"],
    ['import "/Users/test-secret/index.js"', "denied"],
    ['import "node:fs"', "denied"],
    ['import "https://test-secret.invalid/a.js"', "denied"],
    ['import "react-dom/server"', "package"],
    ['import "not-installed"', "package"],
    ['import("./path.js")', "unsupported"],
    ["import(window.name)", "unsupported"],
    ['require("./path.js")', "unsupported"],
    ["const invalid = ; // test-secret", "syntax"],
  ])("rejects %s without partial output", async (source, code) => {
    const result = await run(doc, { "src/app.js": source, "src/path.js": "export default 123" });
    expect(result.html).toBeUndefined();
    expect(result.diagnostics.map((d) => d.code)).toContain(code);
    expect(JSON.stringify(result)).not.toMatch(/test-secret|Users/);
  });
  it("rejects invalid JSON and non-JS entries", async () => {
    expect(
      (
        await run(doc, {
          "src/app.js": 'import x from "./bad.json"; console.log(x)',
          "src/bad.json": "{",
        })
      ).diagnostics
    ).toContainEqual({ code: "invalid-json", name: "bad.json" });
    expect((await run("hello", {}, "app.exe")).diagnostics).toContainEqual({ code: "unsupported" });
  });
  it("bounds input, graph size and duplicate reports", async () => {
    expect(
      (await run(doc, { "src/app.js": " ".repeat(1024 * 1024 + 1) })).diagnostics
    ).toContainEqual({ code: "limit" });
    expect((await run('<img src="a.png">'.repeat(3))).diagnostics).toEqual([
      { code: "missing", name: "a.png" },
    ]);
    expect(
      (await run(doc, Object.fromEntries(Array.from({ length: 66 }, (_, i) => [i + ".js", ""]))))
        .diagnostics
    ).toContainEqual({ code: "limit" });
  });
  it("rejects untrusted package imports, even with an optional React runtime", async () => {
    const source = 'import X from "unknown"; export default ()=><X/>';
    const result = await prepareArtifact(
      { entry: "Card.tsx", files: new Map([["Card.tsx", source]]) },
      { reactRuntime: "/* stub */" }
    );
    expect(result.diagnostics).toContainEqual({ code: "package", name: "unknown" });
    expect((await run("export default () => <p/>", {}, "Card.jsx")).diagnostics).toContainEqual({
      code: "runtime",
    });
  });
});

it("refuses computed imports before any filesystem resolution", async () => {
  const r = await prepareArtifact({
    entry: "index.html",
    files: new Map([
      ["index.html", doc],
      ["src/app.js", 'import("./"+name+".tsx")'],
    ]),
  });
  expect(r.diagnostics).toEqual([{ code: "unsupported", name: "app.js" }]);
  expect(r.html).toBeUndefined();
});

it("reports missing component exports and stops before running a partial graph", async () => {
  const r = await prepareArtifact(
    { entry: "Card.jsx", files: new Map([["Card.jsx", "export const App=()=> <p/>"]]) },
    { reactRuntime: "/* stub */" }
  );
  expect(r.diagnostics).toEqual([{ code: "missing-default", name: "Card.jsx" }]);
  expect(r.html).toBeUndefined();
});

it("keeps the exact approved input while awaiting the transform", async () => {
  const files = new Map([
    ["index.html", doc],
    ["src/app.js", 'document.title="approved";'],
  ]);
  const pending = prepareArtifact({ entry: "index.html", files });
  files.set("src/app.js", 'document.title="replaced";');
  const result = await pending;
  expect(result.html).toContain("approved");
  expect(result.html).not.toContain("replaced");
});

it("walks each module once across cycles, re-exports and JSON import attributes", async () => {
  const files = new Map([
    ["index.html", doc],
    ["src/app.js", 'export {a} from "./lib.js";'],
    [
      "src/lib.js",
      'import "./app.js";import item from "./data.json" with {type:"json"}; export const a = item.name;',
    ],
    ["src/data.json", '{"name":"<abc>"}'],
  ]);
  const transform = vi.fn((_name: string, source: string) => source);
  const result = await prepareArtifact({ entry: "index.html", files }, { transform });
  expect(result.diagnostics).toEqual([]);
  expect(result.dependencies).toEqual(["src/app.js", "src/data.json", "src/lib.js"]);
  expect(transform).toHaveBeenCalledTimes(2);
  expect(result.html).not.toContain("<abc>");
});

it("rejects multiple entry scripts, unsupported hosts and hidden files", async () => {
  for (const html of [
    doc + doc,
    '<script src="legacy.js"></script>',
    '<base href="file:///tmp/">' + doc,
  ]) {
    const result = await prepareArtifact({
      entry: "index.html",
      files: new Map([["index.html", html]]),
    });
    expect(result.diagnostics).toContainEqual({ code: "unsupported" });
    expect(result.html).toBeUndefined();
  }
  const result = await prepareArtifact({
    entry: "index.html",
    files: new Map([
      ["index.html", doc],
      [".env", "private"],
    ]),
  });
  expect(result.diagnostics).toEqual([{ code: "denied" }]);
});
