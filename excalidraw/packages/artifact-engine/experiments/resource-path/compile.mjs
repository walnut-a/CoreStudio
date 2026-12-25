// Swap the path implementation only in a temporary copy of the M4 compiler.
// Only repository sources enter esbuild. The fixture is passed to prepareArtifact.
import { build, version } from "esbuild";
import { mkdtempSync, rmSync } from "node:fs";
import { pathToFileURL } from "node:url";
import { join } from "node:path";
import assert from "node:assert/strict";

export async function compilerProbe() {
  const { oxcTransform } = await import("../../playground/oxc.mts");
  const transform = process.env.ARTIFACT_TRANSFORM === "oxc" ? oxcTransform() : undefined;
  console.log("M4 transform", transform ? "Oxc" : "esbuild " + version);
  const dir = mkdtempSync(join(import.meta.dirname, ".measure-"));
  const outfile = join(dir, "compiler.mjs");
  try {
    await build({
      stdin: {
        contents: 'export {prepareArtifact} from "./compiler";export {use} from "./resources";',
        resolveDir: join(import.meta.dirname, "../../src"),
      },
      bundle: true,
      platform: "node",
      format: "esm",
      packages: "external",
      outfile,
      plugins: [
        {
          name: "inject-path-probe",
          setup(builder) {
            builder.onLoad({ filter: /[/\\]resources\.ts$/ }, () => ({
              contents:
                "export let localResourcePath;export function use(fn){localResourcePath=fn}",
            }));
          },
        },
      ],
    });
    const { prepareArtifact, use } = await import(pathToFileURL(outfile));
    const files = new Map([
      ["index.html", '<script type="module" src="./src/main.js"></script>'],
      [
        "src/main.js",
        Array.from({ length: 20 }, (_, i) => 'import "./parts/' + i + '.js"').join(";"),
      ],
      ["palette.json", '{"label":"松石绿"}'],
    ]);
    for (let i = 0; i < 20; i++) {
      files.set(
        "src/parts/" + i + ".js",
        'import item from "../../palette.json";console.log(item.label)'
      );
    }
    let expected;
    return async (resolve) => {
      use(resolve);
      const start = performance.now();
      const result = await prepareArtifact({ entry: "index.html", files }, { transform });
      const ms = performance.now() - start;
      assert.deepEqual(result.diagnostics, []);
      assert.equal(result.dependencies.length, 22);
      assert.ok(result.html.includes("松石绿"));
      expected ??= result;
      assert.deepEqual(result, expected);
      return ms;
    };
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}
