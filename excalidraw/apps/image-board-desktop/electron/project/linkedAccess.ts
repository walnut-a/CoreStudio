import { createHash } from "node:crypto";
import fs, { constants } from "node:fs/promises";
import path from "node:path";
import type { LinkedDirectoryStore } from "./linkedDirectories";
import {
  linkedAsset,
  type CollectedFile,
  type SourceKind,
} from "../../src/shared/linkedDirectories";
import { importDocument } from "./documentAssets";
import { writeTextAtomic } from "./atomicProjectFile";
import { collectPresentation } from "./linkedPresentation";

export async function readLinkedText(
  store: LinkedDirectoryStore,
  id: string,
  limit = 512 * 1024,
) {
  const { file } = store.get(id);
  if (file.kind !== "markdown" && file.kind !== "text")
    throw new Error("请选择文本文档");
  const handle = await fs.open(
    await store.resolve(id),
    constants.O_RDONLY | constants.O_NOFOLLOW,
  );
  try {
    const stat = await handle.stat();
    const allocSize = Math.min(stat.size, limit);
    const buffer = Buffer.allocUnsafe(allocSize);
    let offset = 0;
    while (offset < allocSize) {
      const { bytesRead } = await handle.read(
        buffer,
        offset,
        allocSize - offset,
        offset,
      );
      if (!bytesRead) break;
      offset += bytesRead;
    }
    return (
      new TextDecoder().decode(buffer.subarray(0, offset)) +
      (stat.size > limit ? "\n…" : "")
    );
  } finally {
    await handle.close();
  }
}

export async function linkedPreview(
  store: LinkedDirectoryStore,
  id: string,
  render: (target: string, kind: SourceKind) => Promise<string>,
) {
  const { file } = store.get(id);
  const key = createHash("sha256")
    .update(store.project + "\0" + id)
    .digest("hex");
  const cached = path.join(store.profile, "linked-previews", key + ".json");
  let previous: { revision: string; value: string } | undefined;
  if (file.pinned) {
    try {
      previous = JSON.parse(await fs.readFile(cached, "utf8"));
    } catch {
      /* Optional preview cache. */
    }
    if (
      (file.kind !== "html" && previous?.revision === file.revision) ||
      file.status !== "ready"
    )
      return previous?.value ?? "";
  }
  const value =
    file.kind === "text" || file.kind === "markdown"
      ? await readLinkedText(store, id, 2048)
      : await render(await store.resolve(id), file.kind);
  let currentRevision: string | undefined;
  if (file.pinned && value) {
    try {
      currentRevision = store.get(id).file.revision;
    } catch {
      currentRevision = undefined;
    }
  }
  if (currentRevision === file.revision) {
    await writeTextAtomic(
      cached,
      JSON.stringify({ revision: file.revision, value }),
      0o600,
    ).catch(() => {});
  }
  return value;
}

export type CopiedLinkedImage =
  | string
  | { fileId: string; width?: number; height?: number };

export async function collectLinkedFile(
  store: LinkedDirectoryStore,
  id: string,
  deps: {
    copyImage: (path: string) => Promise<CopiedLinkedImage>;
    confirmLarge: (name: string, size: number) => Promise<boolean>;
  },
): Promise<CollectedFile> {
  const { file } = store.get(id);
  const target = await store.resolve(id);
  if (file.kind === "image") {
    const copied = await deps.copyImage(target);
    return typeof copied === "string"
      ? { kind: "image", fileId: copied }
      : { kind: "image", ...copied };
  }
  if (file.kind === "html") return collectPresentation(store, linkedAsset(id));
  const asset = await importDocument(store.project, target, deps.confirmLarge);
  if (!asset) throw new Error("已取消复制");
  return { kind: "document", asset };
}
