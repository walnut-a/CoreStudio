import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { LinkedDirectoryStore } from "../project/linkedDirectories";
import { findLinkedDirectoryRuntime } from "../project/linkedDirectoryRuntime";

export interface AutoLinkDeliveryResult {
  linked: boolean;
  directory?: string;
  reason?:
    | "invalid-path"
    | "blocked-directory"
    | "inside-project"
    | "already-covered";
}

const isInsideOrSame = (candidate: string, base: string) =>
  candidate === base || candidate.startsWith(base + path.sep);

const resolveSafeRealpath = async (target: string) => {
  try {
    return await fs.realpath(target);
  } catch {
    return path.resolve(target);
  }
};

// Automatically links the source directory of a delivered Agent artifact to
// the target project so the user has full context and live updates in the
// Materials browser, while skipping unsafe broad roots and already-covered dirs.
export async function autoLinkDeliveryDirectory({
  projectPath,
  profileDirectory,
  sourcePath,
}: {
  projectPath: string;
  profileDirectory: string;
  sourcePath: string;
}): Promise<AutoLinkDeliveryResult> {
  if (!sourcePath || !path.isAbsolute(sourcePath)) {
    return { linked: false, reason: "invalid-path" };
  }
  let realFile: string;
  try {
    const stat = await fs.lstat(sourcePath);
    if (!stat.isFile()) return { linked: false, reason: "invalid-path" };
    realFile = await fs.realpath(sourcePath);
  } catch {
    return { linked: false, reason: "invalid-path" };
  }

  const sourceDir = path.dirname(realFile);
  const rootDir = path.parse(sourceDir).root;
  const realHome = await resolveSafeRealpath(os.homedir());
  const realTmp = await resolveSafeRealpath(os.tmpdir());
  const realProfile = await resolveSafeRealpath(profileDirectory);
  const blockedDirs = new Set([
    rootDir,
    realHome,
    realTmp,
    "/tmp",
    "/var/tmp",
    "/private/tmp",
  ]);
  const blockedPrefixes = [
    realProfile,
    path.join(realHome, ".ssh"),
    path.join(realHome, ".aws"),
    path.join(realHome, ".gnupg"),
    path.join(realHome, ".kube"),
    path.join(realHome, "Library", "Keychains"),
    "/etc",
    "/private/etc",
    "/var/db",
    "/private/var/db",
  ];
  if (
    blockedDirs.has(sourceDir) ||
    blockedPrefixes.some((prefix) => isInsideOrSame(sourceDir, prefix))
  ) {
    return { linked: false, directory: sourceDir, reason: "blocked-directory" };
  }

  const realProject = await resolveSafeRealpath(projectPath);
  if (isInsideOrSame(sourceDir, realProject)) {
    return { linked: false, directory: sourceDir, reason: "inside-project" };
  }

  const linkIfUncovered = async (
    store: LinkedDirectoryStore,
  ): Promise<AutoLinkDeliveryResult> => {
    const roots = store.snapshot().roots;
    for (const root of roots) {
      if (!root.linked || !root.path || root.singleFile) continue;
      if (
        root.path === sourceDir ||
        (root.rules.recursive && sourceDir.startsWith(root.path + path.sep))
      ) {
        return {
          linked: false,
          directory: root.path,
          reason: "already-covered",
        };
      }
    }
    await store.link(sourceDir);
    return { linked: true, directory: sourceDir };
  };

  const activeRuntime = findLinkedDirectoryRuntime(realProject);
  if (activeRuntime && !activeRuntime.isClosed) {
    return activeRuntime.run(linkIfUncovered);
  }
  const store = await LinkedDirectoryStore.open(realProject, profileDirectory);
  return linkIfUncovered(store);
}
