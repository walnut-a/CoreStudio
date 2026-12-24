import { createHash, randomUUID } from "node:crypto";
import { watch, type FSWatcher } from "node:fs";
import fs from "node:fs/promises";
import path from "node:path";
import {
  IMAGE_MIME_BY_EXT,
  MAX_IMAGE_BYTES,
  isSensitivePath,
  openRegularFileNoFollow,
  readHandleBounded,
  resolveInsideRoot,
} from "./fsSafe";
import { validateExternalImageHeader } from "./externalImageHeader";
import { placeIntakeImages } from "./intakeLayout";
import { imageCard } from "./cards";
import type { ProjectRoom } from "./roomHub";
import type { ImageRecord } from "./types";

export type DecodeImage = (
  bytes: Buffer,
  mime: string,
) => Promise<{ width: number; height: number }>;
type Observation = { signature: string; since: number; done?: boolean };
const signature = (s: import("node:fs").BigIntStats) =>
  [s.dev, s.ino, s.size, s.mtimeNs, s.ctimeNs].join(":");

// A desktop room owns the watcher. Read-only and headless sessions never import on a read.
export class ExternalImageIntake {
  private readonly observations = new WeakMap<
    ProjectRoom,
    Map<string, Observation>
  >();
  private tail = Promise.resolve();

  constructor(private readonly decode?: DecodeImage) {}

  attach(room: ProjectRoom) {
    if (!this.decode || room.data.readOnlyReason) return;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let watcher: FSWatcher | undefined;
    let stopped = false;
    let queued = false;
    let changed = false;
    const schedule = (ms: number) => {
      if (stopped) return;
      if (queued) {
        changed = true;
        return;
      }
      clearTimeout(timer);
      timer = setTimeout(() => {
        queued = true;
        this.tail = this.tail.then(async () => {
          if (stopped) return;
          let next = 15000;
          try {
            if (await this.scan(room)) next = 1500;
          } catch (error) {
            if (!stopped) console.warn("[image-intake]", error);
          } finally {
            queued = false;
            schedule(changed ? 500 : next);
            changed = false;
          }
        });
      }, ms);
      timer.unref?.();
    };
    try {
      watcher = watch(
        room.projectPath,
        { recursive: true, persistent: false },
        (_, name) => {
          if (!name || IMAGE_MIME_BY_EXT[path.extname(name).toLowerCase()])
            schedule(500);
        },
      );
      watcher.on("error", () => watcher?.close());
    } catch {
      /* periodic reconciliation is also available */
    }
    room.subscribe((event) => {
      if (event.type !== "room.closed") return;
      stopped = true;
      clearTimeout(timer);
      watcher?.close();
    });
    schedule(100);
  }

  async scan(room: ProjectRoom, now = Date.now()) {
    await room.assertWritable();
    const root = room.projectPath;
    const { meta, imageRecords } = room.data;
    const excluded = new Set([
      "assets",
      "exports",
      "cache",
      "node_modules",
      meta.assetsDir,
      meta.exportsDir,
    ]);
    const known = new Set(
      Object.values(imageRecords).map((r) => r.contentHash),
    );
    const registered = new Set(
      Object.values(imageRecords).map((r) => r.assetPath),
    );
    const last = this.observations.get(room);
    const observations = new Map<string, Observation>();
    const candidates: {
      file: string;
      relative: string;
      mime: string;
      born: number;
      state: Observation;
    }[] = [];
    const dirs = [""];
    let waiting = false;
    for (const dir of dirs) {
      if (room.closed || dirs.length > 100000 || observations.size > 100000)
        break;
      const full = path.join(root, dir);
      if (
        (await fs.realpath(full).catch(() => null)) !== full ||
        (await isSensitivePath(full))
      )
        continue;
      const entries = await fs
        .readdir(full, { withFileTypes: true })
        .catch(() => []);
      if (
        dir &&
        entries.some((e) => e.name === "project.json" || e.name === "workspace.json")
      ) continue;
      for (const entry of entries) {
        const name = entry.name;
        const relative = dir ? dir + "/" + name : name;
        if (
          name.startsWith(".") ||
          name.endsWith("~") ||
          name.includes("\\") ||
          excluded.has(name) ||
          excluded.has(relative) ||
          entry.isSymbolicLink()
        )
          continue;
        if (entry.isDirectory()) {
          dirs.push(relative);
          continue;
        }
        const mime = IMAGE_MIME_BY_EXT[path.extname(name).toLowerCase()];
        if (!entry.isFile() || !mime || registered.has(relative)) continue;
        const file = path.join(full, name);
        const stat = await fs.lstat(file, { bigint: true }).catch(() => null);
        if (
          !stat?.isFile() ||
          !stat.size ||
          stat.size > BigInt(MAX_IMAGE_BYTES)
        )
          continue;
        const prev = last?.get(relative);
        const sig = signature(stat);
        const state =
          prev?.signature === sig
            ? { ...prev }
            : { signature: sig, since: now };
        observations.set(relative, state);
        if (state.done) continue;
        if (now - state.since < 1200) {
          waiting = true;
          continue;
        }
        candidates.push({
          file,
          relative,
          mime,
          born: Number(stat.birthtimeMs),
          state,
        });
      }
    }
    const records: ImageRecord[] = [];
    for (const { file, relative, mime, born, state } of candidates.sort(
      (a, b) => a.born - b.born || a.relative.localeCompare(b.relative),
    )) {
      if (room.closed) return false;
      try {
        if ((await fs.realpath(file)) !== file) continue;
        const { handle, stat } = await openRegularFileNoFollow(file);
        let bytes: Buffer;
        try {
          if (signature(stat) !== state.signature) continue;
          bytes = await readHandleBounded(handle, MAX_IMAGE_BYTES);
        } finally {
          await handle.close();
        }
        const hash = createHash("sha256").update(bytes).digest("hex");
        const fileId = "intake-" + hash;
        if (known.has(hash) || imageRecords[fileId]) {
          state.done = true;
          continue;
        }
        // A rejected file is retried when its metadata changes.
        state.done = true;
        const header = validateExternalImageHeader(bytes, mime);
        const size = this.decode ? await this.decode(bytes, mime) : header;
        state.done = false;
        if (
          !size ||
          !(size.width > 0 && size.height > 0) ||
          size.width * size.height > 64000000
        ) {
          state.done = true;
          continue;
        }
        if (
          signature(await fs.lstat(file, { bigint: true })) !== state.signature
        )
          continue;
        let assetPath = relative;
        if (relative.startsWith("inbox/")) {
          await room.assertWritable();
          const assets = resolveInsideRoot(root, meta.assetsDir);
          if ((await fs.realpath(assets)) !== assets) continue;
          assetPath = path.posix.join(
            meta.assetsDir,
            randomUUID() + path.extname(file),
          );
          await fs.writeFile(resolveInsideRoot(root, assetPath), bytes, {
            flag: "wx",
          });
        }
        const fileName = path.basename(relative);
        records.push({
          fileId,
          assetPath,
          contentHash: hash,
          sourceType: "imported",
          fileName,
          sourceFileName: fileName,
          mimeType: mime,
          ...size,
          createdAt: new Date(born || now).toISOString(),
        });
        known.add(hash);
        state.done = true;
      } catch {
        /* unreadable or changing files are retried independently */
      }
    }
    if (records.length) {
      await room.assertWritable();
      const current = new Set(
        Object.values(imageRecords).map((r) => r.contentHash),
      );
      const fresh = records.filter((r) => !current.has(r.contentHash));
      const added = fresh.map((r) => imageCard(r, 640));
      placeIntakeImages(added, room.data.scene.elements);
      if (added.length) {
        const batch = Object.fromEntries(fresh.map((r) => [r.fileId, r]));
        // Publish one scene revision and save scene + records in one commit.
        room.appendElements(added, "intake");
        await room.mergeImageRecords(batch);
      }
    }
    this.observations.set(room, observations);
    return waiting;
  }
}
