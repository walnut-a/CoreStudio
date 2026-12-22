import path from "node:path";
import fs from "node:fs/promises";
import { createHash } from "node:crypto";
import { isPresentationAsset } from "../../src/shared/htmlPresentation";
import { MAX_HTML_ARTIFACT_BYTES } from "../agent/agentWriteRequest";
import { PROJECT_FILENAMES } from "../../src/shared/projectTypes";
import {
  projectAssetsDirectory,
  readPresentationNames,
  resolvePresentationAsset,
} from "./htmlPresentations";
import { withProjectWritebackLock } from "./projectImageWriteback";
import {
  presentationRevision,
  restorePresentationPermissions,
} from "./presentationPermissions";
import {
  copyFileAtomic,
  copyFileExclusive,
  writeBufferAtomic,
  writeJsonAtomic,
  writeTextAtomic,
} from "./atomicProjectFile";

export type HtmlAssetWrite = {
  asset: string;
  source?: string;
  sourcePath?: string;
  sourceHash?: string;
  byteLength?: number;
  name?: string;
  expectedVersion?: string;
};
export const htmlVersion = (source: string | Buffer) =>
  createHash("sha256").update(source).digest("hex");
export async function applyHtmlWrite<T>(
  project: string,
  write: HtmlAssetWrite,
  apply: () => T,
  profile: string,
) {
  const hasSourcePath =
    typeof write.sourcePath === "string" &&
    path.isAbsolute(write.sourcePath) &&
    typeof write.sourceHash === "string" &&
    typeof write.byteLength === "number" &&
    write.byteLength > 0 &&
    write.byteLength <= MAX_HTML_ARTIFACT_BYTES;
  const hasInlineSource =
    typeof write.source === "string" &&
    Boolean(write.source.trim()) &&
    Buffer.byteLength(write.source) <= MAX_HTML_ARTIFACT_BYTES;
  if (!isPresentationAsset(write.asset) || (!hasSourcePath && !hasInlineSource))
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
      const entry = await resolvePresentationAsset(project, write.asset);
      const previousRevision = await presentationRevision(entry);
      const previous = await fs.readFile(entry);
      const currentVersion = htmlVersion(previous);
      if (
        currentVersion !== write.expectedVersion ||
        (await presentationRevision(entry)) !== previousRevision
      )
        throw Object.assign(new Error("HTML 已修改，请读取最新版本后重试"), {
          code: "WRITEBACK_CONFLICT",
          details: { asset: write.asset, currentVersion },
        });
      if (hasSourcePath) {
        await copyFileAtomic(write.sourcePath!, file, {
          expectedSha256: write.sourceHash,
          maxBytes: 128 * 1024 * 1024,
        });
      } else {
        await writeTextAtomic(file, write.source!);
      }
      try {
        await syncName();
        return await apply();
      } catch (error) {
        await rollbackName();
        // An external editor can save while the scene operation is pending.
        const current = await resolvePresentationAsset(project, write.asset)
          .then((target) => fs.readFile(target))
          .catch((e) => {
            if (e.code === "ENOENT") return null;
            throw e;
          });
        const matchesWritten = hasSourcePath
          ? current !== null && htmlVersion(current) === write.sourceHash
          : current?.equals(Buffer.from(write.source!));
        if (matchesWritten) {
          await writeBufferAtomic(file, previous);
          await restorePresentationPermissions(
            profile,
            project,
            write.asset,
            previousRevision,
            previous,
          );
        }
        throw error;
      }
    }
    if (hasSourcePath) {
      await copyFileExclusive(write.sourcePath!, file, {
        expectedSha256: write.sourceHash,
        maxBytes: 128 * 1024 * 1024,
      });
    } else {
      await fs.writeFile(file, write.source!, { flag: "wx" });
    }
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
