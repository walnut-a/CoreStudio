import { randomUUID } from "node:crypto";
import { constants } from "node:fs";
import fs from "node:fs/promises";
import path from "node:path";
import { Readable } from "node:stream";
import {
  isHtmlFile,
  isPresentationAsset,
} from "../../src/shared/htmlPresentation";
import { PROJECT_FILENAMES } from "../../src/shared/projectTypes";
import { assertProjectAssetFile } from "./projectAssetAccess";

export const importHtmlPresentation = async (
  projectPath: string,
  name: string,
  bytes: Uint8Array,
) => {
  if (
    typeof name !== "string" ||
    !isHtmlFile(name) ||
    !ArrayBuffer.isView(bytes) ||
    bytes.BYTES_PER_ELEMENT !== 1
  ) {
    throw new Error("无效的 HTML 文件");
  }
  const directory = path.join(
    await fs.realpath(projectPath),
    PROJECT_FILENAMES.assetsDir,
  );
  if (!(await fs.lstat(directory)).isDirectory())
    throw new Error("无效的项目素材目录");
  const stem =
    Array.from(path.parse(name).name.replace(/[^\p{L}\p{N} _.-]/gu, "_"))
      .slice(0, 40)
      .join("") || "demo";
  const asset = stem + "-" + randomUUID() + ".html";
  const target = path.join(directory, asset);
  const handle = await fs.open(target, "wx");
  try {
    await handle.writeFile(bytes);
  } catch (error) {
    await fs.unlink(target);
    throw error;
  } finally {
    await handle.close();
  }
  return asset;
};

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

export const serveHtmlPresentation = async (
  projectPath: string,
  asset: string,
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
        "Content-Security-Policy":
          "sandbox allow-scripts; default-src 'none'; script-src 'unsafe-inline' data: blob:; style-src 'unsafe-inline' data:; img-src data: blob:; media-src data: blob:; font-src data: blob:; base-uri 'none'; form-action 'none'",
      },
    },
  );
};
