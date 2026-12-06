import path from "node:path";
import fs from "node:fs/promises";
import { createHash } from "node:crypto";
import { isPresentationAsset } from "../../src/shared/htmlPresentation";
import { PROJECT_FILENAMES } from "../../src/shared/projectTypes";
import {
  projectAssetsDirectory,
  readPresentationNames,
  resolvePresentationAsset,
} from "./htmlPresentations";
import { withProjectWritebackLock } from "./projectImageWriteback";
import { writeJsonAtomic, writeTextAtomic } from "./atomicProjectFile";

export type HtmlAssetWrite = {
  asset: string;
  source: string;
  name?: string;
  expectedVersion?: string;
};
export const htmlVersion = (source: string | Buffer) =>
  createHash("sha256").update(source).digest("hex");
export async function applyHtmlWrite<T>(
  project: string,
  write: HtmlAssetWrite,
  apply: () => T,
) {
  if (
    !isPresentationAsset(write.asset) ||
    typeof write.source !== "string" ||
    !write.source.trim() ||
    Buffer.byteLength(write.source) > 256 * 1024
  )
    throw new Error("无效的 HTML 写入");
  return withProjectWritebackLock(project, async () => {
    const file = path.join(await projectAssetsDirectory(project), write.asset);
    const namesFile = path.join(project, PROJECT_FILENAMES.presentationNames);
    const previousNames = write.name
      ? await readPresentationNames(project)
      : undefined;
    const syncName = async () => {
      if (!write.name || !previousNames) return;
      await writeJsonAtomic(namesFile, {
        ...previousNames,
        [write.asset]: write.name,
      });
    };
    const rollbackName = async () => {
      if (!previousNames) return;
      await writeJsonAtomic(namesFile, previousNames).catch(() => {});
    };
    if (write.expectedVersion !== undefined) {
      const previous = await fs.readFile(
        await resolvePresentationAsset(project, write.asset),
        "utf8",
      );
      const currentVersion = htmlVersion(previous);
      if (currentVersion !== write.expectedVersion)
        throw Object.assign(new Error("HTML 已修改，请读取最新版本后重试"), {
          code: "WRITEBACK_CONFLICT",
          details: { asset: write.asset, currentVersion },
        });
      await writeTextAtomic(file, write.source);
      try {
        await syncName();
        return await apply();
      } catch (error) {
        await writeTextAtomic(file, previous);
        await rollbackName();
        throw error;
      }
    }
    await fs.writeFile(file, write.source, { flag: "wx" });
    try {
      await syncName();
      return await apply();
    } catch (error) {
      await fs.unlink(file);
      await rollbackName();
      throw error;
    }
  });
}
