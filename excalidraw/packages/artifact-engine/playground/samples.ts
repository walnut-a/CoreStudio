import { componentSource } from "./component.mjs";
import { fileURLToPath } from "node:url";
import { prepareArtifact, type ArtifactResult, type CompilerOptions } from "../src/compiler";

// This host builds only its own fixed dependencies. No user name or source is
// passed to the filesystem-backed build, even when an import is unavailable.
let runtime: Promise<string> | undefined;
async function reactRuntime() {
  const { build } = await import("esbuild");
  const result = await build({
    stdin: {
      contents:
        'export * as React from "react";export * as jsx from "react/jsx-runtime";export * as client from "react-dom/client";',
      resolveDir: fileURLToPath(new URL(".", import.meta.url)),
    },
    bundle: true,
    write: false,
    minify: true,
    platform: "browser",
    format: "iife",
    globalName: "__artifactReact",
    define: { "process.env.NODE_ENV": '"production"' },
    legalComments: "none",
  });
  return result.outputFiles[0].text;
}

const palette = JSON.stringify([
  { name: "松石绿", color: "#567e73", base: "#e1e8df", id: "01" },
  { name: "雾蓝", color: "#526f8c", base: "#dfe6ec", id: "02" },
]);
const modulePage = `<link rel="stylesheet" href="style.css">
<small>ES MODULES / JSON</small><h1></h1><img src="radio.svg" alt="收音机"><button>下一款</button>
<script type="module" src="./src/main.js"></script>`;
const main = `import {next} from "./palette.mjs";
const image=document.querySelector("img");
function render(){const item=next();document.querySelector("h1").textContent=item.name+" · "+item.id;
image.style.filter=item.id==="02"?"hue-rotate(47deg)":"none";}
document.querySelector("button").onclick=render;render();`;

export function createSamples(
  bundle: string,
  single: string,
  transform?: CompilerOptions["transform"]
) {
  const fixtures = new Map<string, Record<string, string>>([
    ["bundle", { "index.html": bundle }],
    ["single", { "index.html": single }],
    ["missing", { "index.html": '<img src="missing.svg">' }],
    [
      "blocked",
      { "index.html": '<script type="module" src="../secret.js?token=secret"></script>' },
    ],
    [
      "modules",
      {
        "index.html": modulePage,
        "src/main.js": main,
        "src/palette.mjs":
          'import colors from "../palette.json";let i=0; export const next=()=>colors[i++%colors.length]',
        "palette.json": palette,
      },
    ],
    ["jsx", { "Radio.jsx": componentSource(false), "palette.json": palette }],
    ["tsx", { "Radio.tsx": componentSource(true), "palette.json": palette }],
  ]);
  const pages = new Map<string, Promise<ArtifactResult>>();
  return (id: string) => {
    const files = fixtures.get(id);
    if (!files) return;
    const compile = async () => {
      const component = id === "jsx" || id === "tsx";
      return prepareArtifact(
        {
          entry: component ? "Radio." + id : "index.html",
          files: new Map(Object.entries(files)),
          assets: new Set(["style.css", "radio.svg"]),
        },
        {
          transform,
          reactRuntime: component ? await (runtime ??= reactRuntime()) : undefined,
        }
      );
    };
    if (!pages.has(id)) pages.set(id, compile());
    return pages.get(id);
  };
}
