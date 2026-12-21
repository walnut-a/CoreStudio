import fs, { constants } from "node:fs/promises";
import { randomUUID } from "node:crypto";
import path from "node:path";
import {
  sourceKind,
  type LinkedFile,
  type LinkedRoot,
  type DirectoryRules,
  type SourceStatus,
} from "../../src/shared/linkedDirectories";

export type IndexedFile = LinkedFile & {
  identity: string;
  catalogueRevision?: string;
  dependencyVersion?: number;
};
export type IndexedRoot = LinkedRoot & {
  files: IndexedFile[];
  folders: string[];
};

export function relativeIsSafe(name: string) {
  return (
    typeof name === "string" &&
    name
      .split("/")
      .every((s) => !!s && s !== "." && s !== ".." && !/[\\\0]/.test(s))
  );
}
export function sourceFailure(error: unknown, root = false): SourceStatus {
  const code = (error as NodeJS.ErrnoException).code;
  return code === "EPERM" || code === "EACCES" || code === "ELOOP"
    ? "denied"
    : root
    ? "offline"
    : "missing";
}
const denied = () =>
  Object.assign(new Error("目录或文件已被替换，无法访问。"), {
    code: "EACCES",
  });
export async function checkSourceRoot(root: string) {
  if (
    !path.isAbsolute(root) ||
    !(await fs.lstat(root)).isDirectory() ||
    (await fs.realpath(root)) !== root
  )
    throw denied();
  await fs.access(root, constants.R_OK | constants.X_OK);
}
export async function checkedSource(root: string, relative: string) {
  if (!relativeIsSafe(relative)) throw denied();
  const target = path.join(root, relative);
  if (
    (await fs.realpath(target)) !== target ||
    !(await fs.lstat(target)).isFile()
  )
    throw denied();
  await fs.access(target, constants.R_OK);
  return target;
}
const words = (s: string) =>
  s
    .toLowerCase()
    .split(/[,，;\n]/)
    .map((v) => v.trim())
    .filter(Boolean);
const sourceFilter = (rules: DirectoryRules) => {
  const types = (s: string) => words(s).map((v) => v.replace(/^\*?\./, ""));
  const includeTypes = types(rules.includeTypes),
    exclude = types(rules.excludeTypes);
  const patterns = (s: string) =>
    words(s).map((v) => v.replaceAll("\\", "/").replace(/\/$/, "/**"));
  const allow = patterns(rules.includePaths),
    skip = patterns(rules.excludePaths);
  const matches = (file: string, p: string) =>
    p.includes("*") || p.includes("?")
      ? path.posix.matchesGlob(file, p)
      : file === p || file.startsWith(p + "/");
  const excludesFolder = (relative: string) => {
    const dir = relative.toLowerCase();
    return skip.some((pattern) =>
      pattern.endsWith("/**")
        ? matches(dir + "/", pattern)
        : !/[*?]/.test(pattern) && matches(dir, pattern),
    );
  };
  const include = (relative: string) => {
    const name = relative.toLowerCase();
    const ext = path.posix.extname(name).slice(1);
    const kind = sourceKind(relative);
    return (
      (rules.all || kind !== "attachment" || includeTypes.includes(ext)) &&
      (!includeTypes.length ||
        includeTypes.includes(ext) ||
        includeTypes.includes(kind)) &&
      !exclude.includes(ext) &&
      !exclude.includes(kind) &&
      (!allow.length || allow.some((p) => matches(name, p))) &&
      !skip.some((p) => matches(name, p))
    );
  };
  return { include, excludesFolder };
};
async function observe(
  rootId: string,
  root: string,
  relative: string,
  listed: boolean,
): Promise<IndexedFile> {
  const fullPath = path.join(root, relative);
  const [st] = await Promise.all([
    fs.lstat(fullPath, { bigint: true }),
    fs.access(fullPath, constants.R_OK),
  ]);
  if (!st.isFile()) throw denied();
  return {
    id: randomUUID(),
    rootId,
    relative,
    listed,
    pinned: false,
    kind: sourceKind(relative),
    status: "ready",
    size: Number(st.size),
    modifiedAt: Number(st.mtimeMs),
    identity: [st.dev, st.ino, st.birthtimeNs].join(":"),
    revision: [st.dev, st.ino, st.size, st.mtimeNs, st.ctimeNs].join(":"),
  };
}

function mergeFile(current: IndexedFile, old?: IndexedFile, baseline = false) {
  if (old) {
    current.id = old.id;
    current.pinned = old.pinned;
    if (old.revision === current.revision && old.dependencyVersion)
      current.dependencyVersion = old.dependencyVersion;
  }
  if (!current.listed) return current;
  if (
    !baseline &&
    (!old || (old.catalogueRevision ?? old.revision) !== current.revision)
  ) {
    current.change = old ? "modified" : "added";
    current.changedAt = Date.now();
  } else if (old?.change) {
    current.change = old.change;
    current.changedAt = old.changedAt;
  }
  return current;
}

async function observeChecked(
  rootId: string,
  dir: string,
  relative: string,
  listed: boolean,
): Promise<IndexedFile> {
  if (!relativeIsSafe(relative)) throw denied();
  const target = path.join(dir, relative);
  const [real, st] = await Promise.all([
    fs.realpath(target),
    fs.lstat(target, { bigint: true }),
  ]);
  if (real !== target || !st.isFile()) throw denied();
  await fs.access(target, constants.R_OK);
  return {
    id: randomUUID(),
    rootId,
    relative,
    listed,
    pinned: false,
    kind: sourceKind(relative),
    status: "ready",
    size: Number(st.size),
    modifiedAt: Number(st.mtimeMs),
    identity: [st.dev, st.ino, st.birthtimeNs].join(":"),
    revision: [st.dev, st.ino, st.size, st.mtimeNs, st.ctimeNs].join(":"),
  };
}

// New files and edits in already indexed folders can be observed directly.
// A new folder, a missing path or a possible move needs a full identity diff.
async function refreshFiles(
  root: IndexedRoot,
  dir: string,
  paths: ReadonlySet<string>,
) {
  if (!paths.size || paths.size > 64) return false;
  const byName = new Map(root.files.map((file) => [file.relative, file]));
  const folderSet = new Set(root.folders);
  const existingIdentities = new Set<string>();
  for (const file of root.files) {
    if (file.identity) existingIdentities.add(file.identity);
  }
  const { include } = sourceFilter(root.rules);
  const toCheck: Array<{ relative: string; old: IndexedFile | undefined }> = [];
  for (const relative of paths) {
    const old = byName.get(relative);
    if (old && old.status !== "ready") return false;
    if (!old) {
      const parent = path.posix.dirname(relative);
      const name = path.posix.basename(relative);
      if (parent !== "." && !folderSet.has(parent)) return false;
      if (
        name.startsWith(".") ||
        name === "node_modules" ||
        name === "__MACOSX"
      )
        continue;
    }
    toCheck.push({ relative, old });
  }
  const results = await Promise.all(
    toCheck.map(async ({ relative, old }) => {
      try {
        const entry = await observeChecked(
          root.id,
          dir,
          relative,
          old?.listed ?? true,
        );
        return { ok: true as const, relative, old, entry };
      } catch {
        return { ok: false as const, relative, old };
      }
    }),
  );
  for (const res of results) {
    if (!res.ok) return false;
    const { relative, old, entry } = res;
    if (!old) {
      if (existingIdentities.has(entry.identity)) return false;
      if (!include(relative)) continue;
      existingIdentities.add(entry.identity);
    }
    byName.set(relative, mergeFile(entry, old));
  }
  root.files = Array.from(byName.values());
  return true;
}

export async function scanRoot(
  root: IndexedRoot,
  options: {
    baseline?: boolean;
    force?: boolean;
    referencesOnly?: boolean;
    paths?: ReadonlySet<string>;
    project: string;
  },
) {
  if (!root.path) return;
  const dir = root.path;
  const browse =
    root.linked && (!root.paused || options.force) && !options.referencesOnly;
  const previous = root.files;
  try {
    await checkSourceRoot(dir);
    if (
      browse &&
      root.status === "ready" &&
      options.paths &&
      (await refreshFiles(root, dir, options.paths))
    )
      return;
    root.status = "ready";
    const listing: IndexedFile[] = [];
    const folders: string[] = [];
    const unavailable = new Map<string, SourceStatus>();
    if (browse) {
      const { include, excludesFolder } = sourceFilter(root.rules);
      const visit = async (relative: string) => {
        const folder = path.join(dir, relative);
        if (relative && folder === options.project) return;
        let entries;
        try {
          const [realFolder, dirEntries] = await Promise.all([
            fs.realpath(folder),
            fs.readdir(folder, { withFileTypes: true }),
          ]);
          if (realFolder !== folder) throw denied();
          entries = dirEntries;
        } catch (error) {
          if (!relative) throw error;
          unavailable.set(relative + "/", sourceFailure(error));
          return;
        }
        const children: string[] = [];
        const files: string[] = [];
        for (const entry of entries) {
          if (
            entry.name.startsWith(".") ||
            entry.name === "node_modules" ||
            entry.name === "__MACOSX" ||
            !relativeIsSafe(entry.name)
          )
            continue;
          const name = relative ? relative + "/" + entry.name : entry.name;
          if (
            entry.isDirectory() &&
            root.rules.recursive &&
            !excludesFolder(name)
          )
            children.push(name);
          if (entry.isFile() && include(name)) files.push(name);
        }
        for (let start = 0; start < files.length; start += 64) {
          const batch = await Promise.all(
            files.slice(start, start + 64).map(async (name) => {
              try {
                return await observe(root.id, dir, name, true);
              } catch (e) {
                unavailable.set(name, sourceFailure(e));
                return null;
              }
            }),
          );
          for (const entry of batch) if (entry) listing.push(entry);
        }
        for (const child of children) {
          folders.push(child);
        }
        if (children.length <= 1) {
          for (const child of children) await visit(child);
        } else {
          const concurrency = Math.min(16, children.length);
          let cursor = 0;
          await Promise.all(
            Array.from({ length: concurrency }, async () => {
              while (cursor < children.length) {
                const nextChild = children[cursor++];
                await visit(nextChild);
              }
            }),
          );
        }
      };
      await visit("");
    }

    // Preserve the path across an atomic save. Follow a move only when both
    // the old and new file identities are unique (hard links are ambiguous).
    const byPath = new Map(previous.map((f) => [f.relative, f]));
    const unique = (files: IndexedFile[]) => {
      const result = new Map<string, IndexedFile | null>();
      for (const f of files)
        if (f.identity)
          result.set(f.identity, result.has(f.identity) ? null : f);
      return result;
    };
    const byIdentity = unique(previous),
      newIdentity = unique(listing);
    const paths = new Set(listing.map((f) => f.relative));
    const retained = new Set<string>();
    const next = listing.map((entry) => {
      const candidate = byIdentity.get(entry.identity);
      const old =
        byPath.get(entry.relative) ??
        (candidate &&
        newIdentity.get(entry.identity) &&
        !paths.has(candidate.relative) &&
        candidate.kind === entry.kind
          ? candidate
          : undefined);
      if (old) retained.add(old.id);
      return mergeFile(entry, old, options.baseline);
    });
    for (const old of previous) {
      if (retained.has(old.id)) continue;
      if (!old.pinned) {
        if (!browse && root.linked) next.push(old);
        else if (unavailable.size) {
          for (const [p, status] of unavailable) {
            if (
              status === "denied" &&
              (p.endsWith("/")
                ? old.relative.startsWith(p)
                : old.relative === p)
            ) {
              next.push({ ...old, status: "denied" });
              break;
            }
          }
        }
        continue;
      }
      // Paused or detached folders stop cataloguing. Already placed cards
      // continue to read just their known files, even outside a new filter.
      const listed = !!(!browse && root.linked && old.listed);
      try {
        await checkedSource(dir, old.relative);
        const observed = await observe(root.id, dir, old.relative, listed);
        if (listed)
          observed.catalogueRevision = old.catalogueRevision ?? old.revision;
        next.push(mergeFile(observed, old, !!options.baseline || !browse));
      } catch (error) {
        next.push({ ...old, listed: false, status: sourceFailure(error) });
      }
    }
    if (browse) {
      const populated = new Set<string>();
      for (const file of next) {
        if (!file.listed) continue;
        let parent = path.posix.dirname(file.relative);
        while (parent !== "." && !populated.has(parent)) {
          populated.add(parent);
          parent = path.posix.dirname(parent);
        }
      }
      root.folders = folders.filter((name) => populated.has(name));
    }
    if (!root.linked) root.folders = [];
    root.files = next;
  } catch (error) {
    root.status = sourceFailure(error, true);
    root.files = previous.map((f) => ({ ...f, status: root.status }));
  }
}
