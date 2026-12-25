import { build } from "esbuild";
import { readFile } from "node:fs/promises";
import path from "node:path";
import assert from "node:assert/strict";

// Inspect every local transitive input, including files reached through aliases.
// External packages can only enter the bundles explicitly allowed to use them.
const pkg = JSON.parse(await readFile("package.json", "utf8"));
for (const [entry, source] of Object.entries(pkg.exports)) {
  const compiler = entry === "./compiler";
  const server = entry === "./server" || compiler;
  const allowed = server
    ? [
        "node:path",
        ...Object.keys(pkg.dependencies).filter((name) => name !== "@babel/parser"),
        ...(compiler ? ["esbuild", "@babel/parser"] : []),
      ]
    : entry === "./react"
    ? ["react", "react/jsx-runtime"]
    : [];
  const result = await build({
    entryPoints: [source],
    outdir: "dist",
    bundle: true,
    format: "esm",
    platform: server ? "node" : "browser",
    packages: "external",
    metafile: true,
    jsx: "automatic",
    write: true,
  });
  for (const [file, info] of Object.entries(result.metafile.inputs)) {
    assert(file.startsWith("src/"), "Unexpected dependency: " + file);
    for (const dep of info.imports) {
      if (dep.external) assert(allowed.includes(dep.path), file + " imports " + dep.path);
    }
    if (!compiler) assert(!["compiler.ts", "modules.ts"].includes(path.basename(file)));
    if (!server)
      assert(!["resources.ts", "previewStorage.ts", "server.ts"].includes(path.basename(file)));
    const contents = await readFile(file, "utf8");
    assert(!/\.excalidraw__|@excalidraw\//.test(contents), file);
  }
}
