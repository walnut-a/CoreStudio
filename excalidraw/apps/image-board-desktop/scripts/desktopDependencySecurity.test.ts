import { createRequire } from "node:module";
import { expect, it } from "vitest";

// Yarn 可以同时安装不同 major，从使用方解析才能发现覆盖规则失效。
const workspaceRequire = createRequire(import.meta.url);
const canvasRequire = createRequire(
  workspaceRequire.resolve("@excalidraw/excalidraw/package.json"),
);
const adapterRequire = createRequire(
  canvasRequire.resolve("@excalidraw/mermaid-to-excalidraw/package.json"),
);

it("画布和 Mermaid 分别解析到经审计的 Nano ID，并可按指定长度生成标识", () => {
  expect(canvasRequire("nanoid/package.json").version).toBe("3.3.20");
  expect(adapterRequire("nanoid/package.json").version).toBe("5.1.16");
  expect(adapterRequire("nanoid").nanoid(16)).toMatch(/^[\w-]{16}$/);
});
