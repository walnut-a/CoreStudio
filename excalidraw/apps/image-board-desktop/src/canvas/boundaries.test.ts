import fs from "node:fs";
import path from "node:path";
import { expect, it } from "vitest";

it("keeps native editor imports in the adapter and raw element fields out of workbench consumers", () => {
  const app = path.resolve(__dirname, "../..");
  const violations: string[] = [];
  for (const section of ["src", "kernel", "electron"]) {
    for (const file of fs.readdirSync(path.join(app, section), { recursive: true, encoding: "utf8" })) {
      const name = path.posix.join(section, file.replaceAll("\\", "/"));
      if (!/\.tsx?$/.test(name) || /\.test\.|^src\/(canvas|html-lab)\//.test(name)) continue;
      const source = fs.readFileSync(path.join(app, name), "utf8");
      if (/["']@excalidraw\/|["'][^"']*\/canvas\/CanvasAdapter["']/.test(source)) violations.push(name);
      if (
        /^src\/(shell|workspace)\//.test(name) &&
        /\b(versionNonce|SceneElement|cardOf)\b|["']embeddable["']|["']\.excalidraw["']/.test(source)
      )
        violations.push(name);
    }
  }
  expect(violations).toEqual([]);
});
