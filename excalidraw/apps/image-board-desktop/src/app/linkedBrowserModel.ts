import {
  sourceName,
  type LinkedDirectorySnapshot,
  type LinkedRoot,
  type LinkedFile,
  type LinkedFolder,
  type SourceKind,
  type SourceStatus,
} from "../shared/linkedDirectories";
import { folderKey } from "./linkedScene";
import { copy } from "./copy";

export interface DirectoryView {
  scope: string;
  relative: string;
  query: string;
  sort: "time" | "type" | "name";
  kind: SourceKind | "";
  flat: boolean;
  thumbnails: boolean;
}
export const initialDirectoryView: DirectoryView = {
  scope: "all",
  relative: "",
  query: "",
  sort: "time",
  kind: "",
  flat: true,
  thumbnails: false,
};
export function linkedFileLabel(file: LinkedFile, root?: LinkedRoot) {
  const folder = !root || root.singleFile ? copy.linked.external : root.name;
  return { name: sourceName(file), source: folder + "/" + file.relative };
}

export function linkedCounts(snapshot: LinkedDirectorySnapshot) {
  const byRoot = new Map<string, number>();
  let total = 0;
  for (const file of snapshot.files) {
    if (!file.listed || !file.change) continue;
    total++;
    byRoot.set(file.rootId, (byRoot.get(file.rootId) ?? 0) + 1);
  }
  return { byRoot, total };
}
export function sourceStatus(status: SourceStatus) {
  switch (status) {
    case "offline":
      return copy.linked.sourceOffline;
    case "missing":
      return copy.linked.sourceMissing;
    case "denied":
      return copy.linked.sourceDenied;
    case "unbound":
      return copy.linked.sourceUnbound;
    default:
      return "";
  }
}
export function kindLabel(kind: SourceKind) {
  switch (kind) {
    case "html":
      return "HTML";
    case "markdown":
      return "Markdown";
    case "pdf":
      return "PDF";
    case "image":
      return copy.linked.previewImage;
    default:
      return copy.linked[kind];
  }
}
export interface DirectoryRow {
  key: string;
  root: LinkedRoot;
  name: string;
  path: string;
  depth: number;
  file?: LinkedFile;
  folder?: LinkedFolder;
  expanded?: boolean;
}
export const parentDirectory = (path: string) =>
  path.slice(0, Math.max(0, path.lastIndexOf("/")));
export function linkedListing(
  snapshot: LinkedDirectorySnapshot,
  view: DirectoryView,
  mode: "tree" | "grid" | "flat",
  toggled = new Set<string>(),
): DirectoryRow[] {
  const { scope, relative, sort, kind } = view;
  const recent = scope === "recent",
    all = scope === "all" || recent;
  const roots = new Map(
    snapshot.roots
      .filter((r) => r.linked && (all || r.id === scope))
      .map((r) => [r.id, r]),
  );
  const query = view.query.trim().toLocaleLowerCase();
  const flat = mode === "flat" || recent || query !== "" || kind !== "";
  const files: DirectoryRow[] = [];
  const prefix = mode === "tree" || !relative ? "" : relative + "/";
  for (const file of snapshot.files) {
    const root = roots.get(file.rootId);
    if (
      !file.listed ||
      !root ||
      (recent && !file.change) ||
      (kind && file.kind !== kind) ||
      !file.relative.startsWith(prefix)
    )
      continue;
    const path = (root.path ?? root.name) + "/" + file.relative;
    if (query && !(root.name + " " + path).toLocaleLowerCase().includes(query))
      continue;
    files.push({
      key: file.id,
      name: sourceName(file),
      file,
      root,
      path,
      depth: 0,
    });
  }
  const compare = new Intl.Collator(undefined, {
    numeric: true,
    sensitivity: "base",
  }).compare;
  files.sort((a, b) => {
    const x = a.file!,
      y = b.file!;
    const by = recent
      ? (y.changedAt ?? 0) - (x.changedAt ?? 0)
      : sort === "time"
      ? y.modifiedAt - x.modifiedAt
      : sort === "type"
      ? compare(x.kind, y.kind)
      : 0;
    return by || compare(a.name, b.name) || compare(a.path, b.path);
  });
  if (flat) return files;
  const children = new Map<string, DirectoryRow[]>();
  function add(parent: string, row: DirectoryRow) {
    const rows = children.get(parent) ?? [];
    rows.push(row);
    children.set(parent, rows);
  }
  for (const root of roots.values()) {
    const folder = { rootId: root.id, relative: "" };
    add("", {
      key: folderKey(folder),
      name: root.name,
      root,
      folder,
      path: root.path ?? root.name,
      depth: 0,
    });
  }
  for (const folder of snapshot.folders) {
    const root = roots.get(folder.rootId);
    if (!root || !folder.relative) continue;
    add(root.id + "/" + parentDirectory(folder.relative), {
      key: folderKey(folder),
      name: sourceName(folder),
      folder,
      root,
      path: (root.path ?? root.name) + "/" + folder.relative,
      depth: 0,
    });
  }
  for (const rows of children.values())
    rows.sort((a, b) => compare(a.name, b.name));
  for (const row of files)
    add(row.root.id + "/" + parentDirectory(row.file!.relative), row);
  if (mode === "grid")
    return children.get(all ? "" : scope + "/" + relative) ?? [];
  const result: DirectoryRow[] = [];
  function visit(parent: string, depth: number) {
    for (const row of children.get(parent) ?? []) {
      row.depth = depth;
      result.push(row);
      if (!row.folder) continue;
      row.expanded = depth === 0 ? !toggled.has(row.key) : toggled.has(row.key);
      if (row.expanded) visit(row.key, depth + 1);
    }
  }
  visit("", 0);
  return result;
}
