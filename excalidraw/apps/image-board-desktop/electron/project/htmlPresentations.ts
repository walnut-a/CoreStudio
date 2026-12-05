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

async function readNames(projectPath: string): Promise<Record<string, string>> {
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

export async function importHtmlPresentation(
  projectPath: string,
  sourcePath: string,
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

export function presentationPolicy(access: Omit<PresentationAccess, "bundled">) {
  const sources = [access.local && "'self'", access.network && "https:"].filter(Boolean).join(" ");
  const wasm = access.wasm ? " 'wasm-unsafe-eval'" : "";
  return [
    `sandbox ${PRESENTATION_SANDBOX}`, "default-src 'none'",
    `script-src 'unsafe-inline'${wasm} data: blob: ${sources}`,
    `style-src 'unsafe-inline' data: ${sources}`,
    ...["img", "font", "media", "connect"].map(kind => `${kind}-src data: blob: ${sources}`),
    `worker-src blob: data: ${access.local ? "'self'" : ""}`,
    "base-uri 'none'", "form-action 'none'",
  ].join("; ");
}

export const serveHtmlPresentation = async (
  projectPath: string,
  asset: string,
  access = { local: false, network: false, wasm: false },
) => {
  const target = await resolvePresentationAsset(projectPath, asset);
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
        "Content-Security-Policy": presentationPolicy(access),
      },
    },
  );
};
