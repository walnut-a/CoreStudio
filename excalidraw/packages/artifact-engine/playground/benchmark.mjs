// Run after the independent build. Timings exclude React runtime packaging and
// browser execution. Alternate backends to reduce bias from warm-up and order.
import assert from "node:assert/strict";
import { prepareArtifact } from "../dist/compiler.js";
import { componentSource } from "./component.mts";
import { oxcTransform } from "./oxc.mts";
import { version } from "esbuild";

const rust = oxcTransform();
const variants = [
  ["esbuild", undefined],
  ["oxc", rust],
];
console.log(process.version, process.platform, process.arch, "esbuild", version);
const graph = new Map([["index.html", '<script type="module" src="start.js"></script>']]);
graph.set(
  "start.js",
  Array.from({ length: 20 }, (_, i) => 'import "./parts/' + i + '.js"').join(";")
);
for (let i = 0; i < 20; i++)
  graph.set("parts/" + i + ".js", 'import data from "../shared.json"; console.log(data.label);');
graph.set("shared.json", '{"label":"test"}');
const examples = [
  ["jsx", "Radio.jsx", componentSource(false)],
  ["tsx", "Radio.tsx", componentSource(true)],
  [
    "large",
    "Radio.tsx",
    componentSource(true) +
      "\nexport const items = " +
      JSON.stringify(
        Array.from({ length: 5000 }, (_, i) => ({ id: i, title: "Finish " + i, enabled: true }))
      ),
  ],
  ["modules", "index.html", null],
];
for (const [name, entry, code] of examples) {
  const files = code
    ? new Map([
        [entry, code],
        ["palette.json", '[{"name":"蓝","id":"02"}]'],
      ])
    : graph;
  const times = { esbuild: [], oxc: [] };
  let expected;
  for (let i = 0; i < 14; i++) {
    for (const [backend, transform] of i % 2 ? variants : [...variants].reverse()) {
      const start = performance.now();
      const result = await prepareArtifact(
        { entry, files },
        { transform, reactRuntime: "/* excluded */" }
      );
      const elapsed = performance.now() - start;
      assert.deepEqual(result.diagnostics, []);
      assert.ok(result.html);
      expected ??= result.dependencies;
      assert.deepEqual(result.dependencies, expected);
      if (i >= 2) times[backend].push(elapsed);
    }
  }
  const stats = {};
  for (const [backend, measurements] of Object.entries(times)) {
    measurements.sort((a, b) => a - b);
    stats[backend] = +((measurements[5] + measurements[6]) / 2).toFixed(2);
  }
  console.log(
    name,
    Array.from(files.values()).reduce((sum, s) => sum + Buffer.byteLength(s), 0),
    "bytes",
    stats,
    "ms (median of 12)"
  );
}
