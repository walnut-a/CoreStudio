import { randomUUID } from "node:crypto";
import fs from "node:fs/promises";
import { homedir } from "node:os";
import path from "node:path";
import { z } from "zod";
import { isSensitivePath, resolveDirectoryPath, writeJsonAtomic } from "./fsSafe";
import { kernelError } from "./types";

const id = z.string().min(1);
const location = z.object({ name: z.string().trim().min(1).max(255), path: z.string().min(1) });
const records = z.array(z.object({ id, hidden: z.boolean(), override: location.optional() }));
const change = z.discriminatedUnion("action", [
  location.extend({ action: z.literal("save"), id: id.optional(), name: z.string().trim().max(255) }),
  z.object({ action: z.literal("hide"), id, hidden: z.boolean() }),
  z.object({ action: z.literal("reset"), id }),
  z.object({ action: z.literal("remove"), id }),
]);

export type FavoriteChange = z.infer<typeof change>;
type Records = z.infer<typeof records>;
export interface FavoriteDirectory {
  id: string;
  name: string;
  path: string | null;
  preset: boolean;
  modified: boolean;
  hidden: boolean;
  available: boolean;
}

// Keep defaults out of the settings file so a new home directory takes effect automatically.
export class FavoriteDirectories {
  private readonly file: string;
  private readonly presets: Pick<FavoriteDirectory, "id" | "name" | "path">[];
  private tail = Promise.resolve();

  constructor(settingsDir: string, private readonly home = homedir(), codexHome = process.env.CODEX_HOME) {
    this.file = path.join(settingsDir, "favorite-directories.json");
    const configured = codexHome?.startsWith("~/") ? path.join(home, codexHome.slice(2)) : codexHome;
    const codex = configured && path.isAbsolute(configured) ? configured : path.join(home, ".codex");
    this.presets = [
      { id: "visualizations", name: "Codex 可视化", path: path.join(codex, "visualizations") },
      { id: "generated_images", name: "Codex 生图", path: path.join(codex, "generated_images") },
      { id: "codex", name: "Codex 工作目录", path: path.join(home, "Documents", "Codex") },
      { id: "antigravity", name: "Antigravity Brain", path: path.join(home, ".gemini", "antigravity", "brain") },
      { id: "claude", name: "Claude", path: null },
      { id: "cursor", name: "Cursor", path: null },
    ];
  }

  private async read(): Promise<Records> {
    try {
      return records.parse(JSON.parse(await fs.readFile(this.file, "utf8")));
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === "ENOENT") return [];
      throw kernelError("CONFLICT", "无法读取常用目录设置，已保留原文件。");
    }
  }

  private async resolve(entries: Records): Promise<FavoriteDirectory[]> {
    const byId = new Map(entries.map(entry => [entry.id, entry]));
    const ids = new Set([...this.presets.map(item => item.id), ...byId.keys()]);
    return Promise.all([...ids].map(async id => {
      const preset = this.presets.find(item => item.id === id);
      const record = byId.get(id);
      const source = record?.override ?? preset;
      if (!source) throw kernelError("CONFLICT", "常用目录设置不完整。");
      const dir = source.path === null ? null : await resolveDirectoryPath(source.path, this.home);
      const available = dir !== null && !(await isSensitivePath(dir)) &&
        await fs.stat(dir).then(stat => stat.isDirectory(), () => false);
      return {
        id, name: source.name, path: dir, available, preset: !!preset,
        modified: !!preset && !!record?.override, hidden: !!record?.hidden,
      };
    }));
  }

  async list() {
    await this.tail;
    return this.resolve(await this.read());
  }

  change(input: unknown) {
    const operation = this.tail.then(() => this.update(input));
    this.tail = operation.then(() => {}, () => {});
    return operation;
  }

  private async update(input: unknown) {
    const result = change.safeParse(input);
    if (!result.success) throw kernelError("BAD_REQUEST", "请检查常用目录名称和路径。");
    const data = result.data;
    const entries = await this.read();
    const current = await this.resolve(entries);
    const existing = current.find(item => item.id === data.id);
    if (data.id && !existing) throw kernelError("CONFLICT", "常用目录已移除，请重新打开设置。");
    const record = entries.find(item => item.id === data.id) ?? { id: data.id ?? randomUUID(), hidden: false };
    if (data.action === "save") {
      const dir = await resolveDirectoryPath(data.path, this.home);
      if (await isSensitivePath(dir)) throw kernelError("FORBIDDEN", "不能添加系统或凭据目录。");
      if (!(await fs.stat(dir).catch(() => null))?.isDirectory()) {
        throw kernelError("BAD_REQUEST", "找不到文件夹，请检查路径和访问权限。");
      }
      if (current.some(item => item.id !== data.id && item.path === dir)) {
        throw kernelError("CONFLICT", "该文件夹已在常用目录中。");
      }
      record.override = { name: data.name || path.basename(dir) || dir, path: dir };
      if (!entries.includes(record)) entries.push(record);
    } else if (data.action === "hide" && existing?.preset && existing.path !== null) {
      record.hidden = data.hidden;
      if (!entries.includes(record)) entries.push(record);
    } else if ((data.action === "reset" && existing?.preset) || (data.action === "remove" && !existing?.preset)) {
      const index = entries.indexOf(record);
      if (index >= 0) entries.splice(index, 1);
    } else {
      throw kernelError("BAD_REQUEST", "不支持该目录操作。");
    }
    const updated = await this.resolve(entries);
    if (data.action === "reset") {
      const restored = updated.find(item => item.id === data.id);
      if (restored?.path && updated.some(item => item !== restored && item.path === restored.path)) {
        throw kernelError("CONFLICT", "默认路径已被其他常用目录使用，请先修改或移除该项。");
      }
    }
    await writeJsonAtomic(this.file, entries);
    return updated;
  }
}
