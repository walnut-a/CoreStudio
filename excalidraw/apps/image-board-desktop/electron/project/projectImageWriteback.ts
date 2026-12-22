import {
  readProjectDataText,
  withProjectSectionBaseline,
  writeProjectDataJson as writeJsonAtomic,
} from "./projectDocument";
import fs from "fs/promises";
import { constants } from "node:fs";
import { createHash, randomUUID } from "node:crypto";
import path from "path";

import type { PersistedImageAssetInput } from "../../src/shared/desktopBridgeTypes";
import {
  PROJECT_FILENAMES,
  type ImageRecord,
  type ImageRecordMap,
  type ProjectImageWritebackJournal,
  type ProjectImageWritebackJournalReadIssue,
  type ProjectImageWritebackTransaction,
} from "../../src/shared/projectTypes";
import { assertPersistedImageAssetIntegrity } from "../../src/shared/projectRecordIntegrity";
import { DESKTOP_APP_VERSION } from "../appVersion";
import { copyFileAtomic, writeBufferAtomic } from "./atomicProjectFile";
import { parseProjectImageRecords } from "./projectImageRecords";
import { readRegisteredProjectAsset } from "./projectAssetAccess";
import {
  parseProjectManifest,
  parseProjectScene,
} from "./projectReadIntegrity";

const WRITEBACK_DIRECTORY = "image-writebacks";
const projectWritebackLocks = new Map<string, Promise<void>>();

const createWritebackConflict = (message: string, details?: unknown) =>
  Object.assign(new Error(message), {
    code: "WRITEBACK_CONFLICT" as const,
    ...(details === undefined ? {} : { details }),
  });

export const withProjectWritebackLock = async <T>(
  projectPath: string,
  operation: () => Promise<T>,
): Promise<T> => {
  const key = path.resolve(projectPath);
  const previous = projectWritebackLocks.get(key) ?? Promise.resolve();
  let release: () => void = () => undefined;
  const gate = new Promise<void>((resolve) => {
    release = resolve;
  });
  const queued = previous.then(() => gate);
  projectWritebackLocks.set(key, queued);

  await previous;
  try {
    return await operation();
  } finally {
    release();
    if (projectWritebackLocks.get(key) === queued) {
      projectWritebackLocks.delete(key);
    }
  }
};

const isNodeError = (error: unknown): error is NodeJS.ErrnoException =>
  error instanceof Error && "code" in error;

const readJson = async <T>(filePath: string): Promise<T> =>
  JSON.parse(await readProjectDataText(filePath)) as T;

interface ProjectImageRecordsWritebackSnapshot {
  rawRecords: Record<string, unknown>;
  imageRecords: ImageRecordMap;
  unsafeFileIds: Set<string>;
}

const readImageRecordsWritebackSnapshot = async (
  filePath: string,
): Promise<ProjectImageRecordsWritebackSnapshot> => {
  let value: unknown;
  try {
    value = JSON.parse(await readProjectDataText(filePath));
  } catch (error) {
    if ((error as { code?: string }).code === "PROJECT_MANIFEST_INVALID")
      throw error;
    throw Object.assign(new Error("图片索引 JSON 已损坏，已停止图片写回。"), {
      code: "IMAGE_RECORDS_INVALID" as const,
      details: error instanceof Error ? error.message : String(error),
    });
  }
  const parsed = parseProjectImageRecords(value);
  if (!isRecord(value)) {
    throw Object.assign(new Error("图片索引包含无效记录，已停止图片写回。"), {
      code: "IMAGE_RECORDS_INVALID" as const,
      details: parsed.issues,
    });
  }

  return {
    rawRecords: value,
    imageRecords: parsed.imageRecords,
    unsafeFileIds: new Set(
      parsed.issues
        .filter((issue) => !issue.repairable)
        .map((issue) => issue.fileId),
    ),
  };
};

const buildPersistedImageRecords = ({
  snapshot,
  updates = {},
}: {
  snapshot: ProjectImageRecordsWritebackSnapshot;
  updates?: ImageRecordMap;
}) => {
  const normalizedSafeRecords = Object.fromEntries(
    Object.entries(snapshot.imageRecords)
      .filter(([fileId]) => !snapshot.unsafeFileIds.has(fileId))
      .map(([fileId, record]) => [
        fileId,
        {
          ...(isRecord(snapshot.rawRecords[fileId])
            ? snapshot.rawRecords[fileId]
            : {}),
          ...record,
        },
      ]),
  );

  return withProjectSectionBaseline(
    {
      ...snapshot.rawRecords,
      ...normalizedSafeRecords,
      ...updates,
    },
    snapshot.rawRecords,
  );
};

const createAvailableWritebackTransactionId = (
  reservedTransactionIds: ReadonlySet<string>,
) => {
  let transactionId = randomUUID();
  while (reservedTransactionIds.has(transactionId)) {
    transactionId = randomUUID();
  }
  return transactionId;
};

const createInvalidJournalError = (transactionId: string, message: string) =>
  Object.assign(new Error(message), {
    code: "WRITEBACK_JOURNAL_INVALID" as const,
    details: { transactionId },
  });

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

const parseJournal = (
  value: unknown,
  expectedTransactionId: string,
): ProjectImageWritebackJournal => {
  if (
    !isRecord(value) ||
    value.schemaVersion !== 1 ||
    value.transactionId !== expectedTransactionId ||
    typeof value.createdAt !== "string" ||
    !isRecord(value.previousRecords) ||
    !isRecord(value.nextRecords) ||
    Object.keys(value.nextRecords).length === 0
  ) {
    throw createInvalidJournalError(
      expectedTransactionId,
      "图片写回事务日志结构不正确，已保留原文件。",
    );
  }

  const previousRecords: Record<string, ImageRecord | null> = {};
  for (const [fileId, record] of Object.entries(value.previousRecords)) {
    if (record === null) {
      previousRecords[fileId] = null;
      continue;
    }
    const parsed = parseProjectImageRecords({ [fileId]: record });
    if (
      parsed.issues.some((issue) => !issue.repairable) ||
      !parsed.imageRecords[fileId]
    ) {
      throw createInvalidJournalError(
        expectedTransactionId,
        "图片写回事务日志包含无效的旧图片记录，已保留原文件。",
      );
    }
    previousRecords[fileId] = parsed.imageRecords[fileId];
  }
  const next = parseProjectImageRecords(value.nextRecords);
  const previousFileIds = Object.keys(value.previousRecords).sort();
  const nextFileIds = Object.keys(value.nextRecords).sort();
  if (
    next.issues.some((issue) => !issue.repairable) ||
    Object.keys(next.imageRecords).length !== nextFileIds.length ||
    previousFileIds.length !== nextFileIds.length ||
    previousFileIds.some((fileId, index) => fileId !== nextFileIds[index])
  ) {
    throw createInvalidJournalError(
      expectedTransactionId,
      "图片写回事务日志包含无效的新图片记录，已保留原文件。",
    );
  }

  return {
    schemaVersion: 1,
    transactionId: expectedTransactionId,
    createdAt: value.createdAt,
    previousRecords,
    nextRecords: next.imageRecords,
  };
};

const getWritebackDirectoryPath = (projectPath: string) =>
  path.join(projectPath, PROJECT_FILENAMES.cacheDir, WRITEBACK_DIRECTORY);

const assertSafeTransactionId = (transactionId: string) => {
  if (!/^[a-zA-Z0-9_-]+$/.test(transactionId)) {
    throw new Error("图片写回事务 ID 格式不正确。");
  }
};

export const getProjectImageWritebackJournalPath = (
  projectPath: string,
  transactionId: string,
) => {
  assertSafeTransactionId(transactionId);
  return path.join(
    getWritebackDirectoryPath(projectPath),
    `${transactionId}.json`,
  );
};

const getImageRecordsPath = (projectPath: string) =>
  path.join(projectPath, PROJECT_FILENAMES.imageRecords);

const getProjectManifestPath = (projectPath: string) =>
  path.join(projectPath, PROJECT_FILENAMES.project);

const resolveAssetPath = (projectPath: string, relativeAssetPath: string) => {
  const assetDirectory = path.resolve(projectPath, PROJECT_FILENAMES.assetsDir);
  const resolved = path.resolve(projectPath, relativeAssetPath);
  if (!resolved.startsWith(`${assetDirectory}${path.sep}`)) {
    throw new Error("图片写回事务包含项目 assets 目录之外的路径。");
  }
  return resolved;
};

const safeAssetFileNameSegment = (value: string) => {
  const safeValue = value
    .trim()
    .replace(/[^a-zA-Z0-9._-]+/g, "-")
    .replace(/-+/g, "-")
    .replace(/^\.+$/, "");
  return safeValue || randomUUID();
};

const extensionFromMimeType = (mimeType: string) => {
  switch (mimeType) {
    case "image/png":
      return "png";
    case "image/jpeg":
      return "jpg";
    case "image/webp":
      return "webp";
    case "image/svg+xml":
      return "svg";
    default:
      return "bin";
  }
};

const createImageRecord = (
  file: PersistedImageAssetInput,
  transactionId: string,
): ImageRecord => {
  const assetFileName = `${file.createdAt.replace(
    /[:.]/g,
    "-",
  )}_${safeAssetFileNameSegment(
    file.fileId,
  )}_${transactionId}.${extensionFromMimeType(file.mimeType)}`;

  return {
    fileId: file.fileId,
    assetPath: path.posix.join(PROJECT_FILENAMES.assetsDir, assetFileName),
    ...(file.contentHash ? { contentHash: file.contentHash } : {}),
    sourceFileName: file.sourceFileName,
    sourceType: file.sourceType,
    generationOrigin: file.generationOrigin,
    generationSource: file.generationSource,
    provider: file.provider,
    model: file.model,
    prompt: file.prompt,
    negativePrompt: file.negativePrompt,
    seed: file.seed ?? null,
    width: file.width,
    height: file.height,
    createdAt: file.createdAt,
    mimeType: file.mimeType,
    parentFileId: file.parentFileId ?? null,
    promptReferences: file.promptReferences,
  };
};

const readJournal = async (projectPath: string, transactionId: string) => {
  let value: unknown;
  try {
    value = JSON.parse(
      await fs.readFile(
        getProjectImageWritebackJournalPath(projectPath, transactionId),
        "utf8",
      ),
    );
  } catch (error) {
    if (isNodeError(error) && error.code === "ENOENT") {
      throw error;
    }
    throw createInvalidJournalError(
      transactionId,
      "图片写回事务日志 JSON 已损坏，已保留原文件。",
    );
  }
  return parseJournal(value, transactionId);
};

const listJournals = async (projectPath: string) => {
  const directory = getWritebackDirectoryPath(projectPath);
  let entries: string[];
  try {
    entries = await fs.readdir(directory);
  } catch (error) {
    if (isNodeError(error) && error.code === "ENOENT") {
      return { journals: [], invalidJournals: [] };
    }
    throw error;
  }

  const journals: ProjectImageWritebackJournal[] = [];
  const invalidJournals: ProjectImageWritebackJournalReadIssue[] = [];
  for (const entry of entries.filter((item) => item.endsWith(".json")).sort()) {
    const transactionId = entry.slice(0, -5);
    try {
      journals.push(await readJournal(projectPath, transactionId));
    } catch (error) {
      if (
        error instanceof Error &&
        "code" in error &&
        error.code === "WRITEBACK_JOURNAL_INVALID"
      ) {
        invalidJournals.push({
          transactionId,
          code: "WRITEBACK_JOURNAL_INVALID",
          message: error.message,
        });
        continue;
      }
      throw error;
    }
  }
  return { journals, invalidJournals };
};

export const inspectProjectImageWritebackJournals = async (
  projectPath: string,
) => (await listJournals(projectPath)).invalidJournals;

const recordsMatch = (
  current: ImageRecord | undefined,
  expected: ImageRecord | null,
) =>
  expected === null
    ? current === undefined
    : current?.assetPath === expected.assetPath;

const touchProjectManifest = async (projectPath: string) => {
  let manifestValue: unknown;
  try {
    manifestValue = await readJson<unknown>(
      getProjectManifestPath(projectPath),
    );
  } catch (error) {
    throw Object.assign(new Error("项目清单 JSON 已损坏，已保留事务日志。"), {
      code: "PROJECT_MANIFEST_INVALID" as const,
      details: error instanceof Error ? error.message : String(error),
    });
  }
  const manifest = parseProjectManifest({
    value: manifestValue,
    projectPath,
    appVersion: DESKTOP_APP_VERSION,
    createAgentAccess: () => ({ token: randomUUID(), enabled: true }),
    createProjectId: randomUUID,
  }).project;
  await writeJsonAtomic(getProjectManifestPath(projectPath), {
    ...manifest,
    updatedAt: new Date().toISOString(),
  });
};

// Keep maintenance and intake snapshots outside a live begin/commit window.
export const withSettledProjectWriteback = <T>(
  projectPath: string,
  work: () => Promise<T>,
) =>
  withProjectWritebackLock(projectPath, async () => {
    const pending = await listJournals(projectPath);
    if (pending.journals.length || pending.invalidJournals.length)
      throw createWritebackConflict(
        "项目有尚未结束或无法读取的图片写入事务，请完成写入后重试。",
      );
    return work();
  });

const registerOriginalUnderLock = async (
  projectPath: string,
  record: ImageRecord,
) => {
  if (!record.contentHash || !/^[a-f0-9]{64}$/.test(record.contentHash))
    throw new Error("就地入库需要有效内容身份。");
  const parsed = parseProjectImageRecords({ [record.fileId]: record });
  if (parsed.issues.length) throw new Error("原图记录不完整。");
  await readRegisteredProjectAsset(projectPath, record);
  const snapshot = await readImageRecordsWritebackSnapshot(
    getImageRecordsPath(projectPath),
  );
  if (snapshot.unsafeFileIds.has(record.fileId))
    throw createWritebackConflict("原图 ID 与无法读取的旧记录冲突。");
  const existing = snapshot.imageRecords[record.fileId];
  if (
    existing &&
    (existing.assetPath !== record.assetPath ||
      existing.contentHash !== record.contentHash)
  )
    throw createWritebackConflict("原图 ID 与已有资产冲突。");
  const pending = await listJournals(projectPath);
  if (
    pending.invalidJournals.length ||
    pending.journals.some((journal) => journal.nextRecords[record.fileId])
  )
    throw createWritebackConflict("原图仍有未完成或无法解析的写回事务。");
  if (!existing)
    await writeJsonAtomic(
      getImageRecordsPath(projectPath),
      buildPersistedImageRecords({
        snapshot,
        updates: { [record.fileId]: record },
      }),
    );
  return { ...snapshot.imageRecords, [record.fileId]: existing ?? record };
};
export const registerProjectOriginal = ({
  projectPath,
  record,
}: {
  projectPath: string;
  record: ImageRecord;
}) =>
  withProjectWritebackLock(projectPath, () =>
    registerOriginalUnderLock(projectPath, record),
  );

// Take the snapshot before decoding so the stored bytes, dimensions and hashes agree.
export async function copyDroppedImage(
  projectPath: string,
  sourcePath: string,
  mimeType: string,
  decode: (
    bytes: Buffer,
    mimeType: string,
  ) => Promise<{ width: number; height: number }>,
) {
  if (!path.isAbsolute(sourcePath) || !(await fs.lstat(sourcePath)).isFile())
    throw new Error("无效的图片文件");
  const dir = path.join(
    await fs.realpath(projectPath),
    PROJECT_FILENAMES.assetsDir,
  );
  if (!(await fs.lstat(dir)).isDirectory())
    throw new Error("无效的项目素材目录");
  const token = randomUUID();
  const staging = path.join(dir, "." + token + ".tmp");
  try {
    await fs.copyFile(sourcePath, staging, constants.COPYFILE_EXCL);
    const bytes = await fs.readFile(staging);
    const fileId = createHash("sha1").update(bytes).digest("hex");
    return await withProjectWritebackLock(projectPath, async () => {
      const snapshot = await readImageRecordsWritebackSnapshot(
        getImageRecordsPath(projectPath),
      );
      const existing = snapshot.imageRecords[fileId];
      if (existing)
        return { record: existing, imageRecords: snapshot.imageRecords };
      const { width, height } = await decode(bytes, mimeType);
      const asset = token + path.extname(sourcePath).toLowerCase();
      const record: ImageRecord = {
        fileId,
        assetPath: path.posix.join(PROJECT_FILENAMES.assetsDir, asset),
        sourceType: "imported",
        sourceFileName: path.basename(sourcePath),
        mimeType,
        width,
        height,
        createdAt: new Date().toISOString(),
        contentHash: createHash("sha256").update(bytes).digest("hex"),
      };
      const target = path.join(dir, asset);
      await fs.rename(staging, target);
      try {
        const imageRecords = await registerOriginalUnderLock(
          projectPath,
          record,
        );
        return { record, imageRecords };
      } catch (error) {
        await fs.unlink(target);
        throw error;
      }
    });
  } finally {
    await fs.rm(staging, { force: true });
  }
}

export const beginProjectImageWriteback = async ({
  projectPath,
  files,
}: {
  projectPath: string;
  files: PersistedImageAssetInput[];
}): Promise<ProjectImageWritebackTransaction> =>
  withProjectWritebackLock(projectPath, async () => {
    if (files.length === 0) {
      throw new Error("图片写回事务至少需要一张图片。");
    }

    const fileIds = files.map((file) => file.fileId);
    if (new Set(fileIds).size !== fileIds.length) {
      throw new Error("同一图片写回事务不能包含重复的 fileId。");
    }
    files.forEach(assertPersistedImageAssetIntegrity);

    const pending = await listJournals(projectPath);
    const conflictingTransaction = pending.journals.find((journal) =>
      Object.keys(journal.nextRecords).some((fileId) =>
        fileIds.includes(fileId),
      ),
    );
    if (conflictingTransaction) {
      throw createWritebackConflict("相同图片仍有未完成的写回事务。", {
        transactionId: conflictingTransaction.transactionId,
        fileIds,
      });
    }

    const currentSnapshot = await readImageRecordsWritebackSnapshot(
      getImageRecordsPath(projectPath),
    );
    const unsafeConflictingFileIds = fileIds.filter(
      (fileId) =>
        Object.prototype.hasOwnProperty.call(
          currentSnapshot.rawRecords,
          fileId,
        ) && currentSnapshot.unsafeFileIds.has(fileId),
    );
    if (unsafeConflictingFileIds.length > 0) {
      throw Object.assign(
        new Error("待写入图片与无法安全读取的旧图片记录冲突。"),
        {
          code: "IMAGE_RECORDS_INVALID" as const,
          details: { fileIds: unsafeConflictingFileIds },
        },
      );
    }
    const currentRecords = currentSnapshot.imageRecords;
    const transactionId = createAvailableWritebackTransactionId(
      new Set([
        ...pending.journals.map((journal) => journal.transactionId),
        ...pending.invalidJournals.map((journal) => journal.transactionId),
      ]),
    );
    const previousRecords: Record<string, ImageRecord | null> = {};
    const nextRecords: ImageRecordMap = {};

    for (const file of files) {
      previousRecords[file.fileId] = currentRecords[file.fileId] ?? null;
      nextRecords[file.fileId] = createImageRecord(file, transactionId);
    }

    const journal: ProjectImageWritebackJournal = {
      schemaVersion: 1,
      transactionId,
      createdAt: new Date().toISOString(),
      previousRecords,
      nextRecords,
    };
    await writeJsonAtomic(
      getProjectImageWritebackJournalPath(projectPath, transactionId),
      journal,
    );

    for (const file of files) {
      const record = nextRecords[file.fileId];
      const targetPath = resolveAssetPath(projectPath, record.assetPath);
      if (file.localSourcePath) {
        await copyFileAtomic(file.localSourcePath, targetPath, {
          expectedSha256: file.localContentHash,
          maxBytes: 64 * 1024 * 1024,
        });
      } else {
        await writeBufferAtomic(
          targetPath,
          Buffer.from(file.dataBase64, "base64"),
        );
      }
    }

    const imageRecords = { ...currentRecords, ...nextRecords };
    await writeJsonAtomic(
      getImageRecordsPath(projectPath),
      buildPersistedImageRecords({
        snapshot: currentSnapshot,
        updates: nextRecords,
      }),
    );

    return {
      transactionId,
      projectPath,
      fileIds,
      imageRecords,
    };
  });

const commitWithJournal = async ({
  projectPath,
  transactionId,
}: {
  projectPath: string;
  transactionId: string;
}) =>
  withProjectWritebackLock(projectPath, async () => {
    const journal = await readJournal(projectPath, transactionId);
    const currentRecords = (
      await readImageRecordsWritebackSnapshot(getImageRecordsPath(projectPath))
    ).imageRecords;
    const conflictingFileIds = Object.entries(journal.nextRecords)
      .filter(
        ([fileId, expected]) => !recordsMatch(currentRecords[fileId], expected),
      )
      .map(([fileId]) => fileId);
    if (conflictingFileIds.length > 0) {
      throw createWritebackConflict(
        "图片记录已被后续写入更新，无法提交旧事务。",
        {
          transactionId,
          fileIds: conflictingFileIds,
        },
      );
    }
    await touchProjectManifest(projectPath);
    await fs.unlink(
      getProjectImageWritebackJournalPath(projectPath, transactionId),
    );
    return journal;
  });

export const commitProjectImageWriteback = async (
  input: Parameters<typeof commitWithJournal>[0],
) => {
  await commitWithJournal(input);
};

// Validation reads the project bundle, which recovers unfinished journals.
// Keep this delivery's inverse in memory until the room accepts the card.
export async function persistDeliveryImage(
  projectPath: string,
  file: PersistedImageAssetInput,
) {
  const transaction = await beginProjectImageWriteback({
    projectPath,
    files: [file],
  });
  const journal = await commitWithJournal(transaction);
  const record = journal.nextRecords[file.fileId];
  return {
    imageRecords: record ? { [file.fileId]: record } : {},
    rollback: () => rollbackWriteback(transaction, { journal, file }),
  };
}

const rollbackWriteback = async (
  {
    projectPath,
    transactionId,
  }: {
    projectPath: string;
    transactionId: string;
  },
  unpublished?: {
    journal: ProjectImageWritebackJournal;
    file: PersistedImageAssetInput;
  },
): Promise<ImageRecordMap> =>
  withProjectWritebackLock(projectPath, async () => {
    const journal =
      unpublished?.journal ?? (await readJournal(projectPath, transactionId));
    const currentSnapshot = await readImageRecordsWritebackSnapshot(
      getImageRecordsPath(projectPath),
    );
    const currentRecords = currentSnapshot.imageRecords;
    const conflictingFileIds = Object.keys(journal.nextRecords).filter(
      (fileId) => {
        const current = currentRecords[fileId];
        return (
          !recordsMatch(current, journal.nextRecords[fileId]) &&
          !recordsMatch(current, journal.previousRecords[fileId] ?? null)
        );
      },
    );
    if (conflictingFileIds.length > 0) {
      throw createWritebackConflict(
        "图片记录已被后续写入更新，已保留事务日志并停止回滚。",
        { transactionId, fileIds: conflictingFileIds },
      );
    }

    if (unpublished) {
      const file = unpublished.file;
      const record = journal.nextRecords[file.fileId];
      const bytes = await readRegisteredProjectAsset(projectPath, record);
      const matchesExpected =
        file.localSourcePath && file.localContentHash && !file.dataBase64
          ? createHash("sha256").update(bytes).digest("hex") ===
            file.localContentHash
          : bytes.equals(Buffer.from(file.dataBase64, "base64"));
      if (!matchesExpected) {
        throw createWritebackConflict(
          "刚写入的图片已在外部修改，已保留项目文件。",
        );
      }
      // A crash during rollback is recoverable by the normal journal reader.
      await writeJsonAtomic(
        getProjectImageWritebackJournalPath(projectPath, transactionId),
        journal,
      );
    }
    const restoredPersistedRecords = buildPersistedImageRecords({
      snapshot: currentSnapshot,
    });
    for (const fileId of Object.keys(journal.nextRecords)) {
      const previous = journal.previousRecords[fileId] ?? null;
      if (previous) {
        restoredPersistedRecords[fileId] = previous;
      } else {
        delete restoredPersistedRecords[fileId];
      }
    }
    await writeJsonAtomic(
      getImageRecordsPath(projectPath),
      restoredPersistedRecords,
    );

    for (const record of Object.values(journal.nextRecords)) {
      await fs
        .unlink(resolveAssetPath(projectPath, record.assetPath))
        .catch((error: unknown) => {
          if (!isNodeError(error) || error.code !== "ENOENT") {
            throw error;
          }
        });
    }
    await fs.unlink(
      getProjectImageWritebackJournalPath(projectPath, transactionId),
    );
    return parseProjectImageRecords(restoredPersistedRecords).imageRecords;
  });

export const rollbackProjectImageWriteback = (
  input: Parameters<typeof rollbackWriteback>[0],
) => rollbackWriteback(input);

export const updateProjectImageRecordMetadata = async ({
  projectPath,
  fileId,
  displayName,
}: {
  projectPath: string;
  fileId: string;
  displayName: string | null;
}): Promise<ImageRecordMap> =>
  withProjectWritebackLock(projectPath, async () => {
    const normalizedFileId = fileId.trim();
    const normalizedDisplayName = displayName?.trim() || null;
    if (!normalizedFileId) {
      throw new Error("图片 ID 不能为空。");
    }
    if (normalizedDisplayName && normalizedDisplayName.length > 120) {
      throw new Error("图片名称不能超过 120 个字符。");
    }

    const pending = await listJournals(projectPath);
    if (pending.invalidJournals.length) {
      throw createWritebackConflict(
        "项目存在无法读取的图片写回事务，已停止修改图片名称。",
      );
    }
    const conflictingTransaction = pending.journals.find(
      (journal) => journal.nextRecords[normalizedFileId],
    );
    if (conflictingTransaction) {
      throw createWritebackConflict("这张图片仍有未完成的写回事务。", {
        transactionId: conflictingTransaction.transactionId,
        fileIds: [normalizedFileId],
      });
    }

    const snapshot = await readImageRecordsWritebackSnapshot(
      getImageRecordsPath(projectPath),
    );
    const current = snapshot.imageRecords[normalizedFileId];
    if (!current || snapshot.unsafeFileIds.has(normalizedFileId)) {
      throw new Error("没有找到可重命名的图片记录。");
    }
    const updatedRecord: ImageRecord = { ...current };
    if (normalizedDisplayName) {
      updatedRecord.displayName = normalizedDisplayName;
    } else {
      delete updatedRecord.displayName;
    }
    const persistedRecords = buildPersistedImageRecords({
      snapshot,
      updates: { [normalizedFileId]: updatedRecord },
    });
    await writeJsonAtomic(getImageRecordsPath(projectPath), persistedRecords);
    await touchProjectManifest(projectPath);
    return parseProjectImageRecords(persistedRecords).imageRecords;
  });

const collectSceneImageFileIds = (sceneJson: string) => {
  const scene = parseProjectScene(sceneJson) as { elements?: unknown[] };
  const fileIds = new Set<string>();
  for (const element of scene.elements ?? []) {
    if (
      typeof element === "object" &&
      element !== null &&
      (element as { type?: unknown }).type === "image" &&
      (element as { isDeleted?: unknown }).isDeleted !== true &&
      typeof (element as { fileId?: unknown }).fileId === "string"
    ) {
      fileIds.add((element as { fileId: string }).fileId);
    }
  }
  return fileIds;
};

export const recoverProjectImageWritebacks = async (projectPath: string) => {
  const { journals, invalidJournals } = await listJournals(projectPath);
  if (journals.length === 0) {
    return {
      committed: [],
      rolledBack: [],
      ...(invalidJournals.length ? { invalidJournals } : {}),
    };
  }

  const sceneFileIds = collectSceneImageFileIds(
    await fs.readFile(path.join(projectPath, PROJECT_FILENAMES.scene), "utf8"),
  );
  const committed: string[] = [];
  const rolledBack: string[] = [];

  for (const journal of journals) {
    const fileIds = Object.keys(journal.nextRecords);
    const referencedCount = fileIds.filter((fileId) =>
      sceneFileIds.has(fileId),
    ).length;
    if (referencedCount === fileIds.length) {
      await commitProjectImageWriteback({
        projectPath,
        transactionId: journal.transactionId,
      });
      committed.push(journal.transactionId);
      continue;
    }
    if (referencedCount === 0) {
      await rollbackProjectImageWriteback({
        projectPath,
        transactionId: journal.transactionId,
      });
      rolledBack.push(journal.transactionId);
      continue;
    }
    throw createWritebackConflict(
      "图片写回事务只部分出现在画板中，已保留日志等待人工处理。",
      { transactionId: journal.transactionId, fileIds },
    );
  }

  return {
    committed,
    rolledBack,
    ...(invalidJournals.length ? { invalidJournals } : {}),
  };
};
