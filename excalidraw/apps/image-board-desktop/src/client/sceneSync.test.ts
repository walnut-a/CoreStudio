import { readItems } from "../../kernel/sceneModel";
import { noteCard } from "../../kernel/cards";
import { describe, expect, it, vi } from "vitest";
import { createEmptyScene } from "../../kernel/projectStore";
import type { SceneElement } from "./types";
import { SceneSync, diffScene } from "./sceneSync";

const rect = (id: string, version = 1): SceneElement => ({
  id, version, x: version, y: 0, width: 50, height: 40, type: "rectangle",
});
const doc = (...elements: SceneElement[]) => ({ ...createEmptyScene(), elements });

describe("scene sync", () => {
  it("sends only the modified element and specifies order only when necessary", () => {
    const note = { ...rect("note"), customData: { text: "x".repeat(100000) } };
    const prev = doc(note, rect("a"), rect("b"));
    const change = diffScene(prev, doc(note, rect("a", 2), rect("b")));
    expect(change).toEqual({ upsert: [rect("a", 2)], remove: [] });
    expect(diffScene(prev, doc(rect("a"), note)).order).toEqual(["a", "note"]);
  });

  it("does not refresh the workbench on every pointer move and publishes the final position", async () => {
    const display = vi.fn();
    const send = vi.fn().mockResolvedValue({ seq: 1 });
    const sync = new SceneSync({ seq: 0, scene: doc(rect("a")) }, send, vi.fn(), display);
    for (let i = 2; i <= 50; i++) sync.edit([rect("a", i)]);
    await sync.flush();
    expect(display.mock.calls.length).toBeLessThanOrEqual(2);
    expect(display.mock.calls.at(-1)![0].scene.elements[0].x).toBe(50);
    expect(send).toHaveBeenCalledTimes(1);
  });

  it("rebases a rejected in-flight edit and serializes the next change without losing the Agent card", async () => {
    let reject!: (error: Error) => void;
    const send = vi.fn().mockImplementationOnce(() => new Promise((_, fail) => { reject = fail; }))
      .mockResolvedValue({ seq: 2 });
    const reload = vi.fn().mockResolvedValue({ seq: 1, scene: doc(rect("agent")) });
    const sync = new SceneSync({ seq: 0, scene: doc() }, send, reload, vi.fn());
    sync.edit([rect("a")]);
    const first = sync.flush();
    sync.edit([rect("a", 2)]);
    const second = sync.flush();
    expect(send).toHaveBeenCalledTimes(1);
    reject(Object.assign(new Error(), { stale: true }));
    await Promise.all([first, second]);
    expect(send).toHaveBeenCalledTimes(2);
    expect(send.mock.calls[1][0]).toEqual({ baseSeq: 1, upsert: [rect("a", 2)], remove: [] });
    expect(sync.scene.elements).toEqual([rect("agent"), rect("a", 2)]);
    expect(sync.dirty).toBe(false);
  });

  it("keeps unrelated reordering when opposite deletions are resolved in favor of the other client", async () => {
    const a = rect("a"), b = rect("b"), agent = rect("agent");
    const send = vi.fn().mockResolvedValue({ seq: 2 });
    const sync = new SceneSync({ seq: 0, scene: doc(a, rect("restore"), b, rect("gone")) }, send, vi.fn(), vi.fn());
    sync.edit([b, a, rect("gone", 2)]);
    sync.receive({ seq: 1, scene: doc(a, rect("restore", 2), b, agent) });
    expect(sync.conflicted).toBe(true);
    sync.resolve(false);
    expect(sync.scene.elements).toEqual([b, rect("restore", 2), a, agent]);
    await sync.flush();
    expect(send).toHaveBeenCalledWith({
      baseSeq: 1, upsert: [], remove: [], order: ["b", "restore", "a", "agent"],
    });
  });

  it("retains dirty changes after failure and never silently resolves a same-id conflict", async () => {
    const send = vi.fn().mockRejectedValueOnce(new Error("offline")).mockResolvedValue({ seq: 2 });
    const sync = new SceneSync({ seq: 0, scene: doc(rect("a")) }, send, vi.fn(), vi.fn());
    sync.edit([rect("a", 2), rect("local")]);
    await expect(sync.flush()).rejects.toThrow("offline");
    expect(sync.dirty).toBe(true);
    sync.receive({ seq: 1, scene: doc(rect("a", 3), rect("agent")) });
    expect(sync.conflicted).toBe(true);
    await expect(sync.flush()).rejects.toThrow();
    expect(send).toHaveBeenCalledTimes(1);
    sync.resolve(false);
    await sync.flush();
    expect(send.mock.calls[1][0].upsert).toEqual([rect("local")]);
    expect(sync.scene.elements).toEqual([rect("a", 3), rect("agent"), rect("local")]);
    expect(sync.dirty).toBe(false);
  });
});

it("publishes a new revision per layout gesture and protects concurrent edits of the same placement", async () => {
  const card = noteCard("one");
  let items = readItems([card]);
  const save = vi.fn();
  const sync = new SceneSync({ seq: 0, scene: doc(card) }, save, vi.fn(), next => {
    items = readItems(next.scene.elements);
  });
  for (const x of [12, 24, 36]) {
    sync.apply({ kind: "layout", items: [{ ...items[0], x }] });
    expect(items[0].x).toBe(x);
  }
  sync.receive({ seq: 1, scene: doc({ ...card, x: 72, version: 2 }) });
  expect(sync.conflicted).toBe(true);
  await expect(sync.flush()).rejects.toThrow();
  expect(save).not.toHaveBeenCalled();
  sync.resolve(false);
  expect(items[0].x).toBe(72);
});
