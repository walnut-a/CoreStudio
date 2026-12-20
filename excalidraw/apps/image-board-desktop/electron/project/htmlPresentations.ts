import { sourceIdFromAsset } from "../../src/shared/linkedDirectories";
import { getLinkedStore } from "./linkedDirectories";
import { randomUUID } from "node:crypto";
import { constants } from "node:fs";
import fs from "node:fs/promises";
import path from "node:path";
import { Readable } from "node:stream";
import {
  PRESENTATION_SANDBOX,
  type PresentationAccess,
  isHtmlFile,
  isPresentationAsset,
} from "../../src/shared/htmlPresentation";
import { PROJECT_FILENAMES } from "../../src/shared/projectTypes";
import { withProjectWritebackLock } from "./projectImageWriteback";
import { writeJsonAtomic } from "./atomicProjectFile";
import { assertProjectAssetFile } from "./projectAssetAccess";

export async function projectAssetsDirectory(projectPath: string) {
  const directory = path.join(
    await fs.realpath(projectPath),
    PROJECT_FILENAMES.assetsDir,
  );
  if (!(await fs.lstat(directory)).isDirectory())
    throw new Error("无效的项目素材目录");
  return directory;
}

export async function readPresentationNames(
  projectPath: string,
): Promise<Record<string, string>> {
  const file = path.join(projectPath, PROJECT_FILENAMES.presentationNames);
  try {
    const handle = await fs.open(
      file,
      constants.O_RDONLY | constants.O_NOFOLLOW,
    );
    try {
      const names: unknown = JSON.parse(await handle.readFile("utf8"));
      if (
        !names ||
        typeof names !== "object" ||
        Array.isArray(names) ||
        Object.entries(names).some(
          ([k, v]) => !isPresentationAsset(k) || typeof v !== "string",
        )
      )
        throw new Error("无效的 HTML 素材索引");
      return names as Record<string, string>;
    } finally {
      await handle.close();
    }
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code === "ENOENT") return {};
    throw err;
  }
}

const readNames = readPresentationNames;

export async function importHtmlPresentation(
  projectPath: string,
  sourcePath: string,
  configure?: (asset: string) => Promise<void>,
) {
  if (
    !path.isAbsolute(sourcePath) ||
    !isHtmlFile(sourcePath) ||
    !(await fs.lstat(sourcePath)).isFile()
  ) {
    throw new Error("无效的 HTML 文件");
  }
  const directory = await projectAssetsDirectory(projectPath);
  const stem =
    Array.from(path.parse(sourcePath).name.replace(/[^\p{L}\p{N} _.-]/gu, "_"))
      .slice(0, 40)
      .join("") || "demo";
  const asset = stem + "-" + randomUUID() + ".html";
  const staging = path.join(directory, "." + asset + ".tmp");
  try {
    await fs.copyFile(sourcePath, staging, constants.COPYFILE_EXCL);
    await withProjectWritebackLock(projectPath, async () => {
      const names = await readNames(projectPath);
      const target = path.join(directory, asset);
      await fs.rename(staging, target);
      try {
        await writeJsonAtomic(
          path.join(projectPath, PROJECT_FILENAMES.presentationNames),
          { ...names, [asset]: path.basename(sourcePath) },
        );
      } catch (error) {
        await fs.unlink(target);
        throw error;
      }
    });
    if (configure) {
      try {
        await configure(asset);
      } catch (error) {
        await withProjectWritebackLock(projectPath, async () => {
          const names = await readNames(projectPath);
          delete names[asset];
          await writeJsonAtomic(
            path.join(projectPath, PROJECT_FILENAMES.presentationNames),
            names,
          );
          await fs.rm(path.join(directory, asset), { force: true });
          await fs.rm(path.join(directory, "." + asset + ".files"), {
            recursive: true,
            force: true,
          });
        });
        throw error;
      }
    }
    return asset;
  } finally {
    await fs.rm(staging, { force: true });
  }
}

export async function listHtmlPresentations(projectPath: string) {
  const directory = await projectAssetsDirectory(projectPath);
  const names = await readNames(projectPath);
  const entries = await fs.readdir(directory, { withFileTypes: true });
  return Promise.all(
    entries
      .filter((entry) => entry.isFile() && isPresentationAsset(entry.name))
      .map(async (entry) => {
        const info = await fs.stat(path.join(directory, entry.name));
        return {
          asset: entry.name,
          name: names[entry.name],
          size: info.size,
          createdAt: info.birthtimeMs || info.mtimeMs,
        };
      }),
  );
}

export const resolvePresentationAsset = (
  projectPath: string,
  asset: string,
) => {
  if (!isPresentationAsset(asset)) throw new Error("无效的 HTML 素材");
  return assertProjectAssetFile(
    projectPath,
    path.posix.join(PROJECT_FILENAMES.assetsDir, asset),
  );
};

// Playback can read a locally granted entry. Project writers always use
// resolvePresentationAsset and therefore never resolve a reference.
export async function resolvePlaybackEntry(project: string, asset: string) {
  const id = sourceIdFromAsset(asset);
  if (!id) return resolvePresentationAsset(project, asset);
  const store = getLinkedStore(project);
  if (store.get(id).file.kind !== "html") throw new Error("请选择 HTML 演示");
  return store.resolve(id);
}

export function presentationPolicy(access: Omit<PresentationAccess, "bundled">) {
  const sources = [access.local && "'self'", access.network && "https:"].filter(Boolean).join(" ");
  const wasm = access.wasm ? " 'wasm-unsafe-eval'" : "";
  return [
    `sandbox ${PRESENTATION_SANDBOX}`,
    "default-src 'none'",
    `script-src 'unsafe-inline'${wasm} data: blob: ${sources}`,
    `style-src 'unsafe-inline' data: ${sources}`,
    ...["img", "font", "media", "connect"].map(
      (kind) =>
        `${kind}-src data: blob: ${sources}${
          access.imageIds?.length &&
          !access.local &&
          (kind === "img" || kind === "connect")
            ? " 'self'"
            : ""
        }`,
    ),
    `worker-src blob: data: ${access.local ? "'self'" : ""}`,
    "base-uri 'none'",
    "form-action 'none'",
  ].join("; ");
}

export const serveHtmlPresentation = async (
  projectPath: string,
  asset: string,
  access = { local: false, network: false, wasm: false },
) => {
  const target = await resolvePlaybackEntry(projectPath, asset);
  const handle = await fs.open(
    target,
    constants.O_RDONLY | constants.O_NOFOLLOW,
  );
  return new Response(
    Readable.toWeb(handle.createReadStream()) as ReadableStream<
      Uint8Array<ArrayBuffer>
    >,
    {
      headers: {
        "Content-Type": "text/html; charset=utf-8",
        "Cache-Control": "no-store",
        "Referrer-Policy": "no-referrer",
        "Permissions-Policy": "fullscreen=()",
        "Content-Security-Policy": presentationPolicy(access),
      },
    },
  );
};

export async function presentationEntryPrefix(file: string, asset: string) {
  const marker = path.join(
    path.dirname(file),
    "." + asset + ".files",
    ".entry-directory",
  );
  try {
    if ((await fs.realpath(marker)) !== marker)
      throw new Error("HTML 入口标识不能通过符号链接读取");
    const fd = await fs.open(marker, constants.O_RDONLY | constants.O_NOFOLLOW);
    try {
      if ((await fd.stat()).size > 4096) throw new Error("HTML 入口目录无效");
      const parts = (await fd.readFile("utf8")).split("/");
      if (
        parts.some(
          (part) => !part || part.startsWith(".") || part.includes("\\"),
        )
      )
        throw new Error("HTML 入口目录无效");
      return parts.map(encodeURIComponent).join("/") + "/";
    } finally {
      await fd.close();
    }
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code === "ENOENT") return "";
    throw e;
  }
}
