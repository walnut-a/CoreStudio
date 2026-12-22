import fs from "node:fs";
import path from "node:path";

import { describe, expect, it } from "vitest";

import {
  analyzePatchCoverage,
  getWorkingTreePatchPaths,
  validateBaselineConfig,
} from "./syncUpstream.mjs";

type PatchGroup = {
  id: string;
  disposition: string;
  corePaths: string[];
  contractTests: string[];
  supportPaths?: string[];
};

const baseline = validateBaselineConfig(
  JSON.parse(
    fs.readFileSync(
      path.resolve(process.cwd(), "upstream-baseline.json"),
      "utf8",
    ),
  ),
) as {
  currentSha: string;
  managedRoot: string;
  ownedPaths: string[];
  patchGroups: PatchGroup[];
};

describe("Excalidraw upstream baseline", () => {
  it("tracks every Arrange Into Grid integration path", () => {
    const arrangeGrid = baseline.patchGroups.find(
      (group) => group.id === "arrange-grid",
    );

    expect(arrangeGrid?.corePaths).toEqual(
      expect.arrayContaining([
        "packages/excalidraw/components/CommandPalette/CommandPalette.tsx",
        "packages/excalidraw/components/HelpDialog.tsx",
        "packages/excalidraw/locales/en.json",
        "packages/excalidraw/locales/zh-CN.json",
      ]),
    );
  });

  it("assigns every current vendor diff to an explicit patch group", () => {
    const repositoryRoot = path.resolve(process.cwd(), "..");
    const localPatchPaths = getWorkingTreePatchPaths(repositoryRoot, baseline);

    const analysis = analyzePatchCoverage(localPatchPaths, baseline);

    expect(analysis.unregisteredPaths).toEqual([]);
    expect(analysis.unexplainedSharedPaths).toEqual([]);
  });

  it("ensures every declared contractTest exists on disk", () => {
    const missing: string[] = [];
    for (const group of baseline.patchGroups) {
      for (const testPath of group.contractTests) {
        if (!fs.existsSync(path.resolve(process.cwd(), testPath))) {
          missing.push(`${group.id}: ${testPath}`);
        }
      }
    }
    expect(missing).toEqual([]);
  });

  it("enforces Excalidraw low-intrusion boundary: only src/canvas may import @excalidraw/*", () => {
    const appRoot = path.resolve(process.cwd(), "apps/image-board-desktop");
    const roots = ["src", "kernel", "electron"];
    const violations: string[] = [];
    const walk = (dir: string) => {
      if (!fs.existsSync(dir)) return;
      for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
        const full = path.join(dir, entry.name);
        if (entry.isDirectory()) {
          walk(full);
        } else if (/\.(ts|tsx|mjs|cjs|js)$/.test(entry.name)) {
          const rel = path.relative(appRoot, full).replace(/\\/g, "/");
          if (rel.startsWith("src/canvas/")) continue;
          const content = fs.readFileSync(full, "utf8");
          if (content.includes("@excalidraw/")) {
            violations.push(rel);
          }
        }
      }
    };
    for (const r of roots) walk(path.join(appRoot, r));
    expect(violations).toEqual([]);
  });
});
