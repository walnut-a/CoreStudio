import { createHash } from "node:crypto";
import { open, rename, rm } from "node:fs/promises";
import path from "node:path";
import type { UpdateAction, UpdateState } from "../src/shared/appUpdate";

export interface Release {
  version: string;
  minimumSystemVersion: string;
  summary: NonNullable<UpdateState["summary"]>;
  asset: { size: number; sha256: string; url: string };
}
export function compareVersion(a: string, b: string) {
  const right = b.split(".").map(Number);
  const left = a.split(".").map(Number);
  for (let i = 0; i < Math.max(left.length, right.length); i++) {
    const diff = (left[i] ?? 0) - (right[i] ?? 0);
    if (diff) return diff;
  }
  return 0;
}
export function parseRelease(value: unknown): Release {
  const {
    version,
    minimumSystemVersion,
    asset,
    summary,
    schemaVersion,
    channel,
  } = value as Release & { schemaVersion: number; channel: string };
  if (
    schemaVersion !== 1 ||
    channel !== "stable" ||
    typeof version !== "string" ||
    !/^\d{1,6}\.\d{1,6}\.\d{1,6}$/.test(version) ||
    typeof minimumSystemVersion !== "string" ||
    !/^\d{1,3}(\.\d{1,3}){0,2}$/.test(minimumSystemVersion) ||
    asset?.url !==
      "https://github.com/walnut-a/CoreStudio/releases/download/v" +
        version +
        "/CoreStudio-" +
        version +
        "-arm64.dmg" ||
    !Number.isSafeInteger(asset.size) ||
    asset.size < 1 ||
    asset.size > 1024 ** 3 ||
    typeof asset.sha256 !== "string" ||
    !/^[a-f0-9]{64}$/.test(asset.sha256) ||
    ![summary?.["zh-CN"], summary?.en].every(
      (lines) =>
        Array.isArray(lines) &&
        lines.length > 0 &&
        lines.length <= 3 &&
        lines.every((s) => typeof s === "string" && s.length <= 500),
    )
  )
    throw new Error("Invalid CoreStudio release");
  return { version, minimumSystemVersion, asset, summary };
}

type Request = (url: string, options: RequestInit) => Promise<Response>;
export async function fetchRelease(request: Request = fetch) {
  const res = await request("https://getcorestudio.com/updates/stable.json", {
    signal: AbortSignal.timeout(20000),
    redirect: "error",
    cache: "no-store",
    credentials: "omit",
  });
  if (!res.ok || !res.body) throw new Error("Update service unavailable");
  const reader = res.body.getReader();
  const chunks: Buffer[] = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    if ((size += value.length) > 65536) {
      await reader.cancel();
      throw new Error("Manifest too large");
    }
    chunks.push(Buffer.from(value));
  }
  return parseRelease(JSON.parse(Buffer.concat(chunks).toString("utf8")));
}

export async function download(
  { asset }: Release,
  dir: string,
  progress: (n: number) => void,
  request: Request = fetch,
) {
  const signal = AbortSignal.timeout(15 * 60 * 1000);
  let res = await request(asset.url, {
    signal,
    redirect: "manual",
    credentials: "omit",
  });
  if ([301, 302, 303, 307, 308].includes(res.status)) {
    const url = new URL(res.headers.get("location") ?? "");
    if (
      url.origin !== "https://release-assets.githubusercontent.com" ||
      url.username ||
      url.password
    )
      throw new Error("Invalid asset redirect");
    res = await request(url.href, {
      signal,
      redirect: "error",
      credentials: "omit",
    });
  }
  if (res.status !== 200 || !res.body) throw new Error("Download failed");
  const partial = path.join(dir, "download.part");
  const dest = path.join(dir, "CoreStudio.dmg");
  const reader = res.body.getReader();
  const hash = createHash("sha256");
  const handle = await open(partial, "wx", 0o600);
  let size = 0,
    previous = -1;
  try {
    try {
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        if ((size += value.length) > asset.size)
          throw new Error("Oversized update");
        hash.update(value);
        await handle.writeFile(value);
        const percent = Math.floor((size * 100) / asset.size);
        if (percent !== previous) progress((previous = percent));
      }
    } finally {
      await handle.close();
    }
    if (size !== asset.size || hash.digest("hex") !== asset.sha256)
      throw new Error("Invalid update digest");
    await rename(partial, dest);
    return dest;
  } catch (error) {
    await reader.cancel().catch(() => {});
    await rm(partial, { force: true });
    throw error;
  }
}

interface Dependencies {
  load(): Promise<Release>;
  prepare(release: Release, progress: (percent: number) => void): Promise<void>;
  restart(version: string): Promise<boolean>;
  notify(state: UpdateState): void;
}
export class AppUpdates {
  state: UpdateState = { phase: "idle" };
  private release?: Release;
  private checking = false;
  constructor(
    private current: string,
    private system: string,
    private deps: Dependencies,
  ) {}
  private set(state: UpdateState) {
    this.state = state;
    this.deps.notify(state);
  }
  accept(release: Release) {
    this.release = release;
    const { version, summary, minimumSystemVersion: minimum, asset } = release;
    this.set(
      compareVersion(version, this.current) <= 0
        ? { phase: "current" }
        : {
            phase:
              compareVersion(minimum, this.system) > 0
                ? "incompatible"
                : "available",
            version,
            summary,
            minimum,
            size: asset.size,
          },
    );
  }
  cancelRestart() {
    if (this.state.phase === "installing")
      this.set({ ...this.state, phase: "ready", error: "save" });
  }
  async run(action: UpdateAction, silent = false) {
    const prev = this.state;
    if (
      action === "check" &&
      !this.checking &&
      ["idle", "available", "current", "incompatible"].includes(prev.phase)
    ) {
      this.checking = true;
      if (!silent) this.set({ phase: "checking" });
      try {
        const release = await this.deps.load();
        if (!silent || this.state === prev) this.accept(release);
      } catch {
        if (!silent) this.set({ ...prev, error: "check" });
      } finally {
        this.checking = false;
      }
    } else if (
      action === "download" &&
      prev.phase === "available" &&
      this.release
    ) {
      const clean = { ...prev, error: undefined };
      this.set({ ...clean, phase: "downloading", progress: 0 });
      try {
        await this.deps.prepare(this.release, (progress) =>
          this.set({
            ...clean,
            phase: progress === 100 ? "verifying" : "downloading",
            progress,
          }),
        );
        this.set({ ...clean, phase: "ready" });
      } catch {
        this.set({ ...prev, error: "download" });
      }
    } else if (action === "install" && prev.phase === "ready" && this.release) {
      this.set({ ...prev, phase: "installing", error: undefined });
      try {
        if (!(await this.deps.restart(this.release.version)))
          this.cancelRestart();
      } catch {
        this.set({ ...prev, phase: "available", error: "install" });
      }
    }
    return this.state;
  }
}
