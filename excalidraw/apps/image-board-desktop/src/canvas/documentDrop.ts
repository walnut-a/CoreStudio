import type { LinkedDirectorySnapshot } from "../client/types";

import { documentEntry } from "../../documentEntry";

/** Match desktop paths locally. Only an already granted file ID goes to the kernel. */
export function linkedDocumentDrop(linked: LinkedDirectorySnapshot, hostPath: string, folder: boolean) {
  const normalize = (value: string) => (value.startsWith("/") ? value : value.replace(/\\/g, "/")).replace(/\/$/, "");
  const target = normalize(hostPath);
  if (!target) return;
  const roots = linked.roots.flatMap(root => root.path && root.linked && root.status === "ready" && !root.paused
    ? [{ id: root.id, path: normalize(root.path) }] : [])
    .filter(root => (folder && root.path === target) || target.startsWith(root.path + "/"))
    .sort((a, b) => b.path.length - a.path.length);
  const root = roots[0];
  if (!root) return;
  const relative = target.slice(root.path.length + 1);
  const prefix = relative ? relative + "/" : "";
  const docs = linked.files.filter(file => file.rootId === root.id && file.status === "ready" &&
    (file.kind === "html" || file.kind === "markdown" || file.kind === "text") &&
    file.relative === (folder ? prefix + file.name : relative));
  return documentEntry(docs)?.id;
}
