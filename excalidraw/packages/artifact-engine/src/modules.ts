import type { Loader } from "esbuild";
import type { ArtifactInput, CompilerOptions, Diagnostic } from "./compiler";
import { localResourcePath } from "./resources";

const loaders = new Map<string, Loader>([
  ["js", "js"],
  ["mjs", "js"],
  ["jsx", "jsx"],
  ["ts", "ts"],
  ["tsx", "tsx"],
  ["json", "json"],
]);
const reactModules = new Map([
  [
    "react",
    "const React=globalThis.__artifactReact.React; export default React; export const {Children,Component,Fragment,Profiler,PureComponent,StrictMode,Suspense,cloneElement,createContext,createElement,createRef,forwardRef,isValidElement,lazy,memo,startTransition,use,useActionState,useCallback,useContext,useDebugValue,useDeferredValue,useEffect,useId,useImperativeHandle,useInsertionEffect,useLayoutEffect,useMemo,useOptimistic,useReducer,useRef,useState,useSyncExternalStore,useTransition,version}=React;",
  ],
  ["react/jsx-runtime", "export const {jsx,jsxs,Fragment}=globalThis.__artifactReact.jsx;"],
  ["react-dom/client", "export const {createRoot,hydrateRoot}=globalThis.__artifactReact.client;"],
]);

export async function linkModules(
  {
    entry,
    files,
    component,
    rootPath,
    inlineSource,
  }: ArtifactInput & {
    component: boolean;
    rootPath: string;
    inlineSource?: string;
  },
  options: CompilerOptions,
  dependencies: Set<string>,
  report: (code: Diagnostic["code"], path?: string) => void
) {
  const maxBytes = 1024 * 1024;
  // Never give a bundler a user entry point. Even a virtual build may enumerate
  // disk paths for glob imports. Transform one string at a time and let native
  // browser ESM link a closed graph of blob URLs in the isolated document.
  // Map iteration visits newly enqueued imports and handles cycles once.
  const paths = new Map<string, string>();
  const modules: Record<string, string> = Object.create(null);
  function enqueue(path: string) {
    if (!paths.has(path)) paths.set(path, "artifact-" + paths.size);
    return paths.get(path)!;
  }
  const root = enqueue(rootPath);
  const parser = await import("@babel/parser").catch(() => null);
  const esbuild = options.transform ? null : await import("esbuild").catch(() => null);
  if (!parser || (!options.transform && !esbuild)) {
    report("compiler");
    return;
  }
  let bytes = 0;
  for (const [path, id] of paths) {
    if (path === "#mount") {
      modules[id] =
        'import React from "react"; import {createRoot} from "react-dom/client"; import App from "' +
        enqueue(entry) +
        '"; createRoot(document.getElementById("root")).render(React.createElement(App));';
      continue;
    }
    const source = path === "#inline" ? inlineSource : files.get(path);
    const loader = path === "#inline" ? "js" : loaders.get(path.match(/\.([a-z]+)$/)?.[1] ?? "");
    if (!loader || (path === rootPath && loader === "json")) {
      report("unsupported", path);
      continue;
    }
    if (source === undefined) {
      report("missing", path);
      continue;
    }
    if (path !== entry && path !== "#inline") dependencies.add(path);
    if (loader === "json") {
      try {
        JSON.parse(source);
        modules[id] = "export default JSON.parse(" + JSON.stringify(source) + ");";
      } catch {
        report("invalid-json", path);
      }
      continue;
    }

    try {
      const code = options.transform
        ? options.transform(path === "#inline" ? "inline.js" : path, source)
        : (
            await esbuild!.transform(source, {
              loader,
              jsx: "automatic",
              charset: "utf8",
              legalComments: "none",
            })
          ).code;
      bytes += Buffer.byteLength(code);
      if (bytes > 8 * maxBytes) {
        report("limit");
        break;
      }
      const { program } = parser.parse(code, {
        sourceType: "module",
        createImportExpressions: true,
      });
      if (containsUnsupportedImport(program)) {
        report("unsupported", path);
        continue;
      }
      if (
        component &&
        path === entry &&
        !program.body.some(
          (n) =>
            n.type === "ExportDefaultDeclaration" ||
            (n.type === "ExportNamedDeclaration" &&
              n.specifiers.some(
                (s) => s.exported.type === "Identifier" && s.exported.name === "default"
              ))
        )
      ) {
        report("missing-default", path);
        continue;
      }
      const parts: string[] = [];
      let offset = 0;
      for (const node of program.body) {
        if (
          node.type !== "ImportDeclaration" &&
          node.type !== "ExportNamedDeclaration" &&
          node.type !== "ExportAllDeclaration"
        )
          continue;
        if (!node.source) continue;
        const spec = node.source.value;
        if (component && reactModules.has(spec)) continue;
        if (!spec.startsWith("./") && !spec.startsWith("../")) {
          if (/^(?:@[\w.-]+\/)?[\w-][\w.-]*(?:\/[\w.-]+)*$/.test(spec)) report("package", spec);
          else report("denied");
          continue;
        }
        const dep = localResourcePath(spec, path);
        if (!dep) {
          report("denied");
          continue;
        }
        if (!files.has(dep)) {
          report("missing", dep);
          continue;
        }
        if (
          node.attributes?.length &&
          !(
            dep.endsWith(".json") &&
            node.attributes.length === 1 &&
            node.attributes[0].key.type === "Identifier" &&
            node.attributes[0].key.name === "type" &&
            node.attributes[0].value.value === "json"
          )
        ) {
          report("unsupported", path);
          continue;
        }
        parts.push(code.slice(offset, node.source.start!), JSON.stringify(enqueue(dep)) + ";");
        offset = node.end!;
      }
      modules[id] = parts.join("") + code.slice(offset);
    } catch {
      report("syntax", path);
    }
  }

  if (component) for (const [id, source] of reactModules) modules[id] = source;
  const payload = JSON.stringify(modules).replaceAll("<", "\\u003c");
  if (Buffer.byteLength(payload) > 8 * maxBytes) {
    report("limit");
    return;
  }
  const script =
    (component ? "<script>" + options.reactRuntime + "</script>" : "") +
    `<script>(()=>{const imports=Object.create(null);
    for(const [id,code] of Object.entries(${payload})){
      imports[id]=URL.createObjectURL(new Blob([code],{type:"text/javascript"}));
    }
    const map=document.createElement("script");
    map.type="importmap";map.textContent=JSON.stringify({imports});
    document.head.append(map);
    })()</script><script type="module">import "${root}";</script>`;
  return script;
}

// Skip runtime resolution entirely, including computed import paths. CSP and
// the host's per-origin allowlist still apply to arbitrary page scripts.
function containsUnsupportedImport(program: object) {
  const stack: unknown[] = [program];
  while (stack.length) {
    const value = stack.pop();
    if (!value || typeof value !== "object") continue;
    const node = value as { type?: string; name?: string };
    if (
      node.type === "ImportExpression" ||
      node.type === "Import" ||
      (node.type === "Identifier" && node.name === "require")
    )
      return true;
    for (const child of Object.values(value))
      if (child && typeof child === "object") stack.push(child);
  }
  return false;
}
