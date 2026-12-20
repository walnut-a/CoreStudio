import { it, expect, vi } from "vitest";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { LinkedDirectoryRuntime } from "./linkedDirectoryRuntime";
import { getLinkedStore } from "./linkedDirectories";
import { sourceLink } from "../../src/shared/linkedDirectories";
it("debounces live writes, drains commands in order and closes per-project file access", async () => {
  const tmp = await fs.realpath(
    await fs.mkdtemp(path.join(os.tmpdir(), "cs-watch-")),
  );
  const project = path.join(tmp, "p"),
    source = path.join(tmp, "s");
  await fs.mkdir(project);
  await fs.mkdir(source);
  const doc = path.join(source, "one.md");
  await fs.writeFile(doc, "before");
  const changed = vi.fn();
  const runtime = await LinkedDirectoryRuntime.open(
    project,
    path.join(tmp, "profile"),
    changed,
  );
  try {
    const rootId = await runtime.run((s) => s.link(source));
    const id = runtime.store.snapshot().files[0].id;
    await runtime.run((s) => s.pin([id]));
    changed.mockClear();
    for (let n = 0; n < 3; n++) await fs.writeFile(doc, "version " + n);
    await fs.writeFile(path.join(source, "two.md"), "new");
    await vi.waitFor(
      () => expect(runtime.store.snapshot().files).toHaveLength(2),
      { timeout: 4500 },
    );
    expect(changed).toHaveBeenCalledOnce();
    const current = runtime.store.snapshot();
    expect(current.files.find((f) => f.id === id)).toMatchObject({
      change: "modified",
      pinned: true,
    });
    expect(current.files.find((f) => f.id !== id)).toMatchObject({
      change: "added",
      pinned: false,
    });
    await Promise.all([
      runtime.run((s) => s.configure(rootId, { name: "更新" })),
      runtime.run((s) => s.markRead()),
    ]);
    expect(runtime.store.snapshot().files.every((f) => !f.change)).toBe(true);
    expect(runtime.store.snapshot().roots[0].name).toBe("更新");
    expect(await getLinkedStore(project).resolve(id)).toBe(doc);
  } finally {
    runtime.close();
    await fs.rm(tmp, { recursive: true, force: true });
  }
  expect(() => getLinkedStore(project)).toThrow();
  await expect(runtime.run((s) => s.scan())).rejects.toThrow();
});

it("tracks persisted room membership for deletion and undo, not in-flight or image-only edits", async () => {
  const tmp = await fs.realpath(
    await fs.mkdtemp(path.join(os.tmpdir(), "cs-saved-ref-")),
  );
  const project = path.join(tmp, "p"),
    source = path.join(tmp, "s");
  await fs.mkdir(project);
  await fs.mkdir(source);
  await fs.writeFile(path.join(source, "one.md"), "hello");
  const runtime = await LinkedDirectoryRuntime.open(
    project,
    path.join(tmp, "profile"),
    vi.fn(),
  );
  let callback!: (event: unknown) => void;
  const unsub = vi.fn();
  try {
    const root = await runtime.run((s) => s.link(source));
    const id = runtime.store.snapshot().files[0].id;
    await runtime.run((s) => s.pin([id]));
    const link = sourceLink(id);
    const snapshot = {
      sequence: 2,
      persistedSequence: 1,
      scene: { elements: [{ type: "embeddable", link, isDeleted: true }] },
    };
    runtime.bindRoom({
      getSnapshot: () => snapshot,
      subscribe: (cb: typeof callback) => {
        callback = cb;
        return unsub;
      },
    } as unknown as Parameters<typeof runtime.bindRoom>[0]);
    await runtime.run((s) => s.unlink(root));
    await expect(runtime.store.resolve(id)).resolves.toBe(
      path.join(source, "one.md"),
    );
    snapshot.persistedSequence = 2;
    callback({ type: "scene.persisted" });
    await runtime.run(async () => {});
    await expect(runtime.store.resolve(id)).rejects.toThrow();
    snapshot.scene.elements[0].isDeleted = false;
    callback({ type: "scene.persisted" });
    await runtime.run(async () => {});
    await expect(runtime.store.resolve(id)).resolves.toBe(
      path.join(source, "one.md"),
    );
  } finally {
    runtime.close();
    await fs.rm(tmp, { recursive: true, force: true });
  }
  expect(unsub).toHaveBeenCalledOnce();
});

it("switches a live project to its new directory and requires fresh grants after a rename", async () => {
  const tmp = await fs.realpath(
    await fs.mkdtemp(path.join(os.tmpdir(), "cs-rename-live-")),
  );
  const before = path.join(tmp, "before"),
    after = path.join(tmp, "after"),
    source = path.join(tmp, "source");
  await fs.mkdir(before);
  await fs.mkdir(source);
  const doc = path.join(source, "design.md");
  await fs.writeFile(doc, "Design");
  const changed = vi.fn();
  const runtime = await LinkedDirectoryRuntime.open(
    before,
    path.join(tmp, "profile"),
    changed,
  );
  let callback!: (event: unknown) => void;
  try {
    const rootId = await runtime.run((s) => s.link(source));
    const id = runtime.store.snapshot().files[0].id;
    await runtime.run((s) => s.pin([id]));
    runtime.bindRoom({
      getSnapshot: () => ({
        sequence: 1,
        persistedSequence: 1,
        scene: { elements: [{ type: "embeddable", link: sourceLink(id) }] },
      }),
      subscribe: (cb: typeof callback) => {
        callback = cb;
        return () => {};
      },
    } as unknown as Parameters<typeof runtime.bindRoom>[0]);
    await runtime.run(async () => {});
    changed.mockClear();
    await fs.rename(before, after);
    callback({
      type: "participants.changed",
      identity: { canonicalProjectPath: after },
    });
    await runtime.run(async () => {});
    expect(() => getLinkedStore(before)).toThrow();
    expect(getLinkedStore(after)).toBe(runtime.store);
    expect(changed).toHaveBeenCalledOnce();
    expect(runtime.store.snapshot().files[0]).toMatchObject({
      id,
      pinned: true,
      status: "unbound",
    });
    await runtime.run((s) => s.relocate(rootId, source));
    await expect(runtime.store.resolve(id)).resolves.toEqual(doc);
    await runtime.run((s) => s.configure(rootId, { name: "新名称" }));
    await expect(fs.stat(before)).rejects.toMatchObject({ code: "ENOENT" });
    expect(
      await fs.readFile(path.join(after, "linked-directories.json"), "utf8"),
    ).toContain("新名称");
  } finally {
    runtime.close();
    await fs.rm(tmp, { recursive: true, force: true });
  }
});

it("coalesces changes across roots without scanning a third quiet directory", async () => {
  const tmp = await fs.realpath(
    await fs.mkdtemp(path.join(os.tmpdir(), "cs-root-events-")),
  );
  const dirs = ["project", "a", "b", "c"].map((n) => path.join(tmp, n));
  for (const dir of dirs) await fs.mkdir(dir);
  const [project, a, b, c] = dirs;
  const runtime = await LinkedDirectoryRuntime.open(
    project,
    path.join(tmp, "profile"),
    vi.fn(),
  );
  const reads = vi.spyOn(fs, "readdir");
  try {
    for (const folder of [a, b, c])
      await runtime.run((store) => store.link(folder));
    reads.mockClear();
    // Starting a new watcher can lose the very first writes on macOS.
    // Make sure even a completely silent watcher is reconciled once.
    await vi.waitFor(
      () => expect(reads.mock.calls.map(([file]) => file)).toContain(c),
      { timeout: 1800 },
    );
    await runtime.run(async () => {});
    reads.mockClear();
    await fs.writeFile(path.join(a, "one.md"), "first");
    await fs.writeFile(path.join(b, "two.md"), "second");
    await vi.waitFor(
      () => expect(runtime.store.snapshot().files).toHaveLength(2),
      { timeout: 4500 },
    );
    expect(reads.mock.calls.map(([file]) => file)).not.toContain(c);
    expect(
      runtime.store
        .snapshot()
        .files.every((f) => f.change === "added" && !f.pinned),
    ).toBe(true);
  } finally {
    runtime.close();
    reads.mockRestore();
    await fs.rm(tmp, { recursive: true, force: true });
  }
});
