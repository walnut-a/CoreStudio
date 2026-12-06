import fs from "node:fs/promises";
import { constants } from "node:fs";
import path from "node:path";
import { randomUUID } from "node:crypto";
import {
  documentKindForDrop,
  isDocumentAsset,
  isMarkdownName,
  largeAttachmentBytes,
} from "../../src/shared/projectDocumentAsset";
import { PROJECT_FILENAMES } from "../../src/shared/projectTypes";
import { projectAssetsDirectory } from "./htmlPresentations";
import { assertProjectAssetFile } from "./projectAssetAccess";
import { withProjectWritebackLock } from "./projectImageWriteback";
import { writeTextAtomic } from "./atomicProjectFile";

async function documentDirectory(project: string, create = false) {
  const root = path.join(await projectAssetsDirectory(project), "files");
  if (create) await fs.mkdir(root, { recursive: true });
  if (!(await fs.lstat(root)).isDirectory())
    throw new Error("无效的项目文件目录");
  return root;
}
export async function importDocument(
  project: string,
  source: string,
  confirmLarge: (name: string, size: number) => Promise<boolean>,
) {
  if (!path.isAbsolute(source)) throw new Error("请选择本地文件");
  const name = path.basename(source),
    kind = documentKindForDrop(name);
  const info = await fs.lstat(source);
  if (!info.isFile() || !kind) throw new Error("不支持此文件");
  if (
    kind === "attachment" &&
    info.size > largeAttachmentBytes &&
    !(await confirmLarge(name, info.size))
  )
    return null;
  const root = await documentDirectory(project, true),
    id = randomUUID(),
    asset = "files/" + id + "/" + name;
  if (!isDocumentAsset(asset)) throw new Error("无效的文件名");
  const staging = await fs.mkdtemp(path.join(root, ".import-"));
  try {
    const target = path.join(staging, name);
    await fs.copyFile(source, target, constants.COPYFILE_EXCL);
    // Imported attachments are data. Drop executable mode copied from the source.
    await fs.chmod(target, 0o600);
    await fs.rename(staging, path.join(root, id));
  } finally {
    await fs.rm(staging, { recursive: true, force: true });
  }
  return asset;
}
export async function listDocuments(project: string) {
  let root: string;
  try {
    root = await documentDirectory(project);
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code === "ENOENT") return [];
    throw err;
  }
  const directories = await fs.readdir(root, { withFileTypes: true });
  const groups = await Promise.all(
    directories
      .filter(
        (d) => d.isDirectory() && isDocumentAsset("files/" + d.name + "/x"),
      )
      .map(async (d) => {
        const entries = await fs.readdir(path.join(root, d.name), {
          withFileTypes: true,
        });
        return Promise.all(
          entries
            .filter(
              (f) =>
                f.isFile() && isDocumentAsset("files/" + d.name + "/" + f.name),
            )
            .map(async (f) => {
              const info = await fs.lstat(path.join(root, d.name, f.name));
              return {
                asset: "files/" + d.name + "/" + f.name,
                name: f.name,
                size: info.size,
                createdAt: info.birthtimeMs || info.mtimeMs,
              };
            }),
        );
      }),
  );
  return groups.flat();
}
export async function resolveDocument(project: string, asset: string) {
  if (!isDocumentAsset(asset)) throw new Error("无效的项目文件");
  return assertProjectAssetFile(
    project,
    path.posix.join(PROJECT_FILENAMES.assetsDir, asset),
  );
}
export async function readMarkdown(project: string, asset: string) {
  if (!isMarkdownName(asset)) throw new Error("请选择 Markdown 文件");
  const handle = await fs.open(
    await resolveDocument(project, asset),
    constants.O_RDONLY | constants.O_NOFOLLOW,
  );
  try {
    return new TextDecoder("utf-8", { fatal: true }).decode(
      await handle.readFile(),
    );
  } finally {
    await handle.close();
  }
}
export async function readTextPreview(project: string, asset: string) {
  const handle = await fs.open(
    await resolveDocument(project, asset),
    constants.O_RDONLY | constants.O_NOFOLLOW,
  );
  try {
    const info = await handle.stat();
    const limit = 512 * 1024;
    if (info.size <= limit) {
      return new TextDecoder("utf-8").decode(await handle.readFile());
    }
    const buf = Buffer.allocUnsafe(limit);
    const { bytesRead } = await handle.read(buf, 0, limit, 0);
    return (
      new TextDecoder("utf-8").decode(buf.subarray(0, bytesRead)) +
      "\n\n… (文件较大，已截断前 512 KB)"
    );
  } finally {
    await handle.close();
  }
}
export async function saveMarkdown(
  project: string,
  asset: string,
  before: string,
  source: string,
) {
  if (typeof before !== "string" || typeof source !== "string")
    throw new Error("无效的 Markdown 内容");
  await withProjectWritebackLock(project, async () => {
    const current = await readMarkdown(project, asset);
    if (current === source) return;
    if (before !== current)
      throw new Error("文件已更新。请复制草稿后重新打开，再合并修改。");
    await writeTextAtomic(await resolveDocument(project, asset), source, 0o600);
  });
}
