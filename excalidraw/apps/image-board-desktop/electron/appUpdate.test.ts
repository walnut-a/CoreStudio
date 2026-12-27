import { expect, it, vi } from "vitest";
import { createHash } from "node:crypto";
import { mkdtemp, readdir, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import manifest from "../../../../website/updates/stable.json";
import {
  parseRelease,
  compareVersion,
  download,
  AppUpdates,
} from "./appUpdate";

const fixture = {
  ...manifest,
  asset: {
    ...manifest.asset,
    size: 3,
    sha256: createHash("sha256").update("abc").digest("hex"),
  },
};
it("只接受固定仓库正式版及有效的版本、摘要与大小", () => {
  expect(compareVersion("1.1.100", "1.1.99")).toBeGreaterThan(0);
  expect(compareVersion("13.0", "13.0.0")).toBe(0);
  expect(parseRelease(manifest).version).toBe(manifest.version);
  for (const bad of [
    { channel: "beta" },
    { version: "1.2.3/.." },
    { minimumSystemVersion: "x" },
    ...[{ sha256: "a" }, { size: -1 }, { url: manifest.asset.url + "?x" }].map(
      (change) => ({ asset: { ...manifest.asset, ...change } }),
    ),
  ])
    expect(() => parseRelease({ ...manifest, ...bad })).toThrow();
});

it("下载损坏、截断、超限时清理临时文件，正确文件才可交付", async () => {
  const dir = await mkdtemp(path.join(tmpdir(), "cs-update-"));
  try {
    for (const body of ["abd", "ab", "abcd"]) {
      await expect(
        download(
          fixture,
          dir,
          () => {},
          async () => new Response(body),
        ),
      ).rejects.toThrow();
      expect(await readdir(dir)).toEqual([]);
    }
    await download(
      fixture,
      dir,
      () => {},
      async () => new Response("abc"),
    );
    expect(await readdir(dir)).toHaveLength(1);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

it("多窗口去重，只有明确重启并保存成功才允许安装", async () => {
  const load = vi.fn(async () => fixture);
  const prepare = vi.fn(async () => {});
  const restart = vi.fn(async () => false);
  const updates = new AppUpdates("1.0.0", "14.0", {
    load,
    prepare,
    restart,
    notify: vi.fn(),
  });
  await Promise.all([updates.run("check"), updates.run("check")]);
  expect(load).toHaveBeenCalledTimes(1);
  expect(updates.state.phase).toBe("available");
  await updates.run("install");
  expect(restart).not.toHaveBeenCalled();
  await updates.run("download");
  expect(updates.state.phase).toBe("ready");
  expect(restart).not.toHaveBeenCalled();
  await updates.run("install");
  expect(updates.state.phase).toBe("ready");
  expect(updates.state.error).toBe("save");
  restart.mockResolvedValue(true);
  await updates.run("install");
  expect(updates.state.phase).toBe("installing");
});

it("系统不兼容、相同和更旧版本不会下载", async () => {
  for (const [version, os, phase] of [
    ["1.0.0", "12", "incompatible"],
    [fixture.version, "14", "current"],
    ["99.0.0", "14", "current"],
  ]) {
    const prepare = vi.fn();
    const updates = new AppUpdates(version, os, {
      load: async () => fixture,
      prepare,
      restart: vi.fn(),
      notify: vi.fn(),
    });
    await updates.run("check");
    await updates.run("download");
    expect(updates.state.phase).toBe(phase);
    expect(prepare).not.toHaveBeenCalled();
  }
});

it("拒绝跳转到非发布域名，并允许用户重试失败的下载", async () => {
  const request = vi.fn(
    async () =>
      new Response(null, {
        status: 302,
        headers: {
          location:
            "https://release-assets.githubusercontent.com.example.org/bad",
        },
      }),
  );
  await expect(download(fixture, ".", vi.fn(), request)).rejects.toThrow(
    /redirect/,
  );
  expect(request).toHaveBeenCalledTimes(1);
  const prepare = vi
    .fn()
    .mockRejectedValueOnce(new Error("network"))
    .mockResolvedValueOnce(undefined);
  const updates = new AppUpdates("1.0.0", "14.0", {
    load: async () => fixture,
    prepare,
    restart: vi.fn(),
    notify: vi.fn(),
  });
  await updates.run("check");
  expect(await updates.run("download")).toMatchObject({
    phase: "available",
    error: "download",
  });
  expect(await updates.run("download")).toMatchObject({
    phase: "ready",
    error: undefined,
  });
});

it("静默失败不显示错误，手动检查可以重试", async () => {
  const load = vi.fn().mockRejectedValue(new Error("offline"));
  const updates = new AppUpdates("1.0.0", "14.0", {
    load,
    prepare: vi.fn(),
    restart: vi.fn(),
    notify: vi.fn(),
  });
  expect(await updates.run("check", true)).toEqual({ phase: "idle" });
  expect(await updates.run("check")).toMatchObject({ error: "check" });
  load.mockResolvedValue(fixture);
  expect(await updates.run("check")).toMatchObject({ phase: "available" });
  await updates.run("download");
  await updates.run("install");
  updates.cancelRestart();
  expect(updates.state).toMatchObject({ phase: "ready", error: "save" });
});
