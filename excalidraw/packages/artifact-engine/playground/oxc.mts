// Optional experiment, injected only by a developer. No native binding is
// shipped with the engine, and no artifact controls how this module loads.
import { createRequire } from "node:module";

export function oxcTransform() {
  const binding = createRequire(import.meta.url)("oxc-transform") as {
    __napiBindingTarget: string;
    transformSync: (name: string, source: string) => { code: string; errors: unknown[] };
  };
  if (binding.__napiBindingTarget !== "native") throw Error("需要 Oxc 原生绑定");
  return (name: string, source: string) => {
    const result = binding.transformSync(name, source);
    if (result.errors.length) throw Error("转换失败");
    return result.code;
  };
}
