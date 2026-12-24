import fs from "node:fs/promises";
import path from "node:path";
import { randomUUID } from "node:crypto";
import { cardOf, noteCard, PRESENTATION_LINK_PREFIX } from "./cards";
import {
  EXT_BY_IMAGE_MIME,
  isSensitivePath,
  MAX_HTML_BYTES,
  MAX_IMAGE_BYTES,
  MAX_MARKDOWN_BYTES,
  openRegularFileNoFollow,
  readHandleBounded,
  resolveInsideRoot,
} from "./fsSafe";
import { acquireProjectLease } from "./projectLease";
import type { ProjectStore } from "./projectStore";
import { kernelError, type ImageRecordMap, type SceneDocument } from "./types";
import type { Workspace, WorkspaceManager } from "./workspace";
import { describeAsset, imageIdentity, hash, type LibraryAsset } from "./workspaceLibrary";

export type ImportedBoard = {
  id: string;
  name: string;
  source: string;
  scene: SceneDocument;
  assets: LibraryAsset[];
  enabled: boolean;
};
export type ObjectFile = { file: string; ext: string; digest: string; size: number; limit: number };

export class WorkspaceMigration {
  constructor(private store: ProjectStore) {}
  private async scan(ws: Pick<Workspace, "id" | "root" | "imported">, dirs: string[], fresh = false) {
    if (!dirs.length || dirs.length > 100) throw kernelError("BAD_REQUEST", "请选择 1–100 个旧项目。");
    const objects = new Map<string, ObjectFile>();
    const boards: ImportedBoard[] = [];
    const revisions: string[] = [];
    const checks: (() => Promise<unknown>)[] = [];
    let originalBytes = 0;
    const sources = new Set<string>();
    const releases: (() => void)[] = [];
    try {
      for (const folder of dirs) {
        const root = await fs.realpath(folder);
        if (
          root === ws.root ||
          root.startsWith(ws.root + path.sep) ||
          ws.root.startsWith(root + path.sep) ||
          (await isSensitivePath(root))
        )
          throw kernelError("BAD_REQUEST", "来源项目和目标工作空间必须使用独立目录。");
        releases.push(await acquireProjectLease(root));
        const existing = await fs.lstat(path.join(root, "cache", "scene-commit.json")).catch((e) => {
          if (e.code !== "ENOENT") throw e;
        });
        if (existing) throw kernelError("CONFLICT", "原项目有未完成的保存，请先使用旧项目入口恢复。");
        const project = await this.store.readProject(root);
        if (project.readOnlyReason) throw kernelError("CONFLICT", project.readOnlyReason);
        checks.push(() => this.store.assertCurrent(project));
        const { meta, scene } = project;
        if (![1, 2].includes(meta.formatVersion))
          throw kernelError("BAD_REQUEST", "不支持此项目版本，已保留原件。");
        const source = hash(JSON.stringify([root, meta.projectId]));
        if (ws.imported(source) || sources.has(source))
          throw kernelError("CONFLICT", "已经导入过该项目：" + meta.name);
        sources.add(source);
        revisions.push(
          hash(JSON.stringify([source, meta.name, scene, project.imageRecords, meta.agentAccess?.enabled])),
        );
        const read = async (relative: string, limit: number) => {
          const file = resolveInsideRoot(root, relative);
          if ((await fs.realpath(file).catch(() => null)) !== file || (await isSensitivePath(file)))
            throw kernelError("BAD_REQUEST", meta.name + " 缺失或无法读取：" + relative);
          const { handle } = await openRegularFileNoFollow(file);
          try {
            const stat = await handle.stat({ bigint: true });
            checks.push(async () => {
              const current = await fs.lstat(file, { bigint: true });
              if (
                current.dev !== stat.dev ||
                current.ino !== stat.ino ||
                current.ctimeNs !== stat.ctimeNs ||
                current.size !== stat.size ||
                (await fs.realpath(file)) !== file
              )
                throw kernelError("CONFLICT", meta.name + " 资源发生变化，请重新预检。");
            });
            return await readHandleBounded(handle, limit);
          } finally {
            await handle.close();
          }
        };
        const collect = async (relative: string, ext: string, limit: number, expected?: string) => {
          const data = await read(relative, limit);
          const digest = hash(data);
          originalBytes += data.length;
          if (expected && digest !== expected)
            throw kernelError("CONFLICT", meta.name + " 资源已改变：" + relative);
          objects.set(digest + ext, {
            file: resolveInsideRoot(root, relative),
            digest,
            ext,
            limit,
            size: data.length,
          });
          revisions.push(digest);
          return { digest, data };
        };
        const images: ImageRecordMap = {};
        const ids = new Map<string, string>();
        const assets = new Map<string, LibraryAsset>();
        for (const [oldId, record] of Object.entries(project.imageRecords)) {
          const ext = EXT_BY_IMAGE_MIME[record.mimeType];
          if (!ext) throw kernelError("BAD_REQUEST", "无法识别图片类型：" + record.mimeType);
          const { digest } = await collect(record.assetPath, ext, MAX_IMAGE_BYTES, record.contentHash);
          const fileId = imageIdentity(digest, record, source);
          ids.set(oldId, fileId);
          images[fileId] = { ...record, fileId, contentHash: digest, assetPath: "assets/objects/" + digest + ext };
        }
        for (const record of Object.values(images)) {
          if (record.parentFileId) record.parentFileId = ids.get(record.parentFileId) ?? null;
          if (record.referenceFileIds)
            record.referenceFileIds = record.referenceFileIds.map((id) => ids.get(id) ?? id);
          if (record.referenceCrops)
            record.referenceCrops = Object.fromEntries(
              Object.entries(record.referenceCrops).map(([id, crop]) => [ids.get(id) ?? id, crop]),
            );
          assets.set(record.fileId, {
            kind: "image",
            id: record.fileId,
            name: record.fileName || record.fileId,
            record,
          });
        }
        const bundles = new Set<string>();
        for (const el of scene.elements) {
          if (el.type === "image" && el.fileId) {
            const mapped = ids.get(el.fileId);
            if (!mapped && !el.isDeleted) throw kernelError("BAD_REQUEST", meta.name + " 图片记录缺失：" + el.id);
            if (mapped) el.fileId = mapped;
          }
          const card = cardOf(el);
          if (!card || el.isDeleted) continue;
          if (card.assetRef?.startsWith("linked_"))
            throw kernelError(
              "BAD_REQUEST",
              meta.name + " 包含外部引用，请先在原项目中收纳独立副本：" + card.title,
            );
          if (card.kind === "html") {
            const primary = path.join(meta.assetsDir, "presentations", card.assetRef);
            const relative = await fs.lstat(resolveInsideRoot(root, primary)).then(
              () => primary,
              (err) => {
                if (err.code !== "ENOENT") throw err;
                return path.join(meta.assetsDir, card.assetRef!);
              },
            );
            const { digest, data } = await collect(relative, ".html", MAX_HTML_BYTES);
            const bundle = /^bundle-([a-f0-9]{64})-/.exec(card.assetRef)?.[1];
            if (bundle) bundles.add(bundle);
            el.link = PRESENTATION_LINK_PREFIX + (bundle ? "bundle-" + bundle + "-" : "") + digest + ".html";
            el.customData = { ...el.customData, presentationName: card.title, size: data.length };
          } else if (card.attachment) throw kernelError("BAD_REQUEST", "暂不支持迁移此附件：" + card.title);
          else if (card.assetRef) {
            const bytes = await read(path.join(meta.assetsDir, card.assetRef), MAX_MARKDOWN_BYTES);
            revisions.push(hash(bytes));
            const note = noteCard(new TextDecoder("utf-8", { fatal: true }).decode(bytes), card.title, card.kind);
            el.link = note.link;
            el.customData = { ...el.customData, ...note.customData };
          } else if (card.documentBundle) bundles.add(card.documentBundle);
          const asset = describeAsset(el, images);
          if (asset) assets.set(asset.id, asset);
        }
        for (const bundle of bundles) {
          const folder = path.join(meta.assetsDir, "document-images");
          const { data } = await collect(path.join(folder, bundle + ".json"), ".json", 2 * 1024 * 1024, bundle);
          for (const file of Object.values<string>(JSON.parse(data.toString()))) {
            if (!/^[a-f0-9]{64}\.[a-z0-9]+$/.test(file)) throw kernelError("BAD_REQUEST", "无效的配套资源");
            await collect(path.join(folder, file), path.extname(file), MAX_IMAGE_BYTES, file.slice(0, 64));
          }
        }
        boards.push({
          source,
          name: meta.name,
          id: randomUUID(),
          scene,
          assets: [...assets.values()],
          enabled: meta.agentAccess?.enabled !== false,
        });
      }
      const token = hash(JSON.stringify([ws.id, revisions]));
      let uniqueBytes = 0;
      for (const [key, obj] of objects)
        if (!(await fs.lstat(path.join(ws.root, "assets", "objects", key)).catch(() => null)))
          uniqueBytes += obj.size;
      const space = await fs.statfs(fresh ? path.dirname(ws.root) : ws.root);
      if (space.bavail * space.bsize < uniqueBytes + Buffer.byteLength(JSON.stringify(boards)))
        throw kernelError("CONFLICT", "可用空间不足。");
      return {
        boards,
        objects,
        token,
        uniqueBytes,
        reusedBytes: originalBytes - uniqueBytes,
        checks,
        release: () => releases.forEach((fn) => fn()),
      };
    } catch (error) {
      releases.forEach((fn) => fn());
      throw error;
    }
  }
  private async freshTarget(folder: string) {
    const root = path.join(await fs.realpath(path.dirname(path.resolve(folder))), path.basename(folder));
    if (await isSensitivePath(root)) throw kernelError("FORBIDDEN", "请选择其他目标目录。");
    const entries = await fs.readdir(root).catch((e) => {
      if (e.code !== "ENOENT") throw e;
      return [];
    });
    if (entries.length) throw kernelError("CONFLICT", "请选择空目录或新目录。");
    return { id: "new:" + root, root, imported: () => false };
  }
  async previewNew(folder: string, dirs: string[]) {
    return this.preview(await this.freshTarget(folder), dirs, true);
  }
  async create(manager: WorkspaceManager, folder: string, dirs: string[], token: string) {
    const target = await this.freshTarget(folder);
    const plan = await this.scan(target, dirs, true);
    try {
      if (plan.token !== token) throw kernelError("CONFLICT", "来源已变化，请重新预检。");
      return await manager.create(target.root, undefined, plan);
    } finally {
      plan.release();
    }
  }
  async preview(ws: Pick<Workspace, "id" | "root" | "imported">, dirs: string[], fresh = false) {
    const scan = await this.scan(ws, dirs, fresh);
    try {
      return {
        token: scan.token,
        uniqueBytes: scan.uniqueBytes,
        reusedBytes: scan.reusedBytes,
        boards: scan.boards.map((b) => ({
          name: b.name,
          elements: b.scene.elements.length,
          assets: b.assets.length,
        })),
      };
    } finally {
      scan.release();
    }
  }
  async commit(ws: Workspace, dirs: string[], token: string) {
    const plan = await this.scan(ws, dirs);
    try {
      if (plan.token !== token) throw kernelError("CONFLICT", "来源已变化，请重新预检。");
      for (const o of plan.objects.values()) await ws.library.put(o.file, o.ext, o.limit, o.digest);
      for (const check of plan.checks) await check();
      return await ws.publishImport(plan.boards);
    } finally {
      plan.release();
    }
  }
}
