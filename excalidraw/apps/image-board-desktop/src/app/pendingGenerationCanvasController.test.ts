import { expect, it, vi } from "vitest";
import type { ExcalidrawElement } from "@excalidraw/element/types";

import { getDefaultModel } from "../shared/providerCatalog";
import type { GenerationRequest } from "../shared/providerTypes";
import { copy } from "./copy";
import { buildPendingGenerationSlotReplacementSceneUpdate } from "./generationPlaceholderState";
import type { GenerationTaskRecord } from "./generationTaskState";
import {
  runPendingGenerationFailureCanvasAction,
  runPendingGenerationPlaceholderInsertCanvasAction,
} from "./pendingGenerationCanvasController";

const request: GenerationRequest = {
  provider: "gemini",
  model: getDefaultModel("gemini"),
  prompt: "桌面收音机",
  width: 1024,
  height: 1024,
  imageCount: 1,
};

const failedPair = () => {
  let elements: readonly ExcalidrawElement[] = [];
  let tasks = new Map<string, GenerationTaskRecord>();
  const api = {
    getSceneElementsIncludingDeleted: () => elements,
    updateScene: (next: { elements: readonly ExcalidrawElement[] }) => {
      elements = next.elements;
    },
    setViewport: vi.fn(),
  };
  const input = () => ({
    api,
    project: { projectPath: "/tmp/retry" },
    generationTasks: tasks,
    setGenerationTasks: (next: Map<string, GenerationTaskRecord>) => {
      tasks = next;
    },
  });
  const insert = (xs: number[], retryTask?: GenerationTaskRecord) => {
    const result = runPendingGenerationPlaceholderInsertCanvasAction({
      ...input(),
      request: { ...request, imageCount: xs.length },
      placements: xs.map((x) => ({ x, y: 20, width: 300, height: 300 })),
      startedAt: new Date().toISOString(),
      retryTask,
    });
    if (result.kind !== "inserted") throw new Error("Missing job");
    return result;
  };
  const { job } = insert([0, 340]);
  runPendingGenerationFailureCanvasAction({ ...input(), job });
  const [first, second] = job.slots;
  return { api, insert, first, second, task: (id: string) => tasks.get(id)! };
};

it("retries only the requested failed image and replaces it at its original position", () => {
  const { api, insert, task, first, second } = failedPair();
  const failed = task(second.labelId);
  const { job: retry, batchBounds } = insert([900], failed);
  expect(batchBounds).toEqual({ x: 340, y: 20, width: 300, height: 300 });
  expect(retry.slots).toEqual([second]);
  expect(task(first.frameId).status).toBe("error");
  expect(task(second.frameId).status).toBe("pending");
  const elements = api.getSceneElementsIncludingDeleted();
  expect(elements).toHaveLength(4);
  expect(elements.find((e) => e.id === second.labelId)).toMatchObject({
    text: copy.generateDialog.pendingCanvasLabel,
  });
  const result = buildPendingGenerationSlotReplacementSceneUpdate({
    elements,
    slot: retry.slots[0],
    selectedElementIds: { [second.frameId]: true },
    asset: { fileId: "result", width: 300, height: 300 },
  })!;
  expect(result.imageElement).toMatchObject({ x: 340, y: 20 });
  expect(result.elements.filter((e) => !e.isDeleted).map((e) => e.id)).toEqual([
    first.frameId,
    first.labelId,
    result.imageElement.id,
  ]);
});

it("never replaces a failed card on normal send or revives a deleted retry target", () => {
  const { api, insert, task, first, second } = failedPair();
  const { job: normal } = insert([900]);
  expect(normal.slots[0].frameId).not.toBe(first.frameId);
  const failed = task(second.frameId);
  api.updateScene({
    elements: api
      .getSceneElementsIncludingDeleted()
      .map((e) =>
        e.id === second.frameId || e.id === second.labelId
          ? { ...e, isDeleted: true }
          : e,
      ),
  });
  expect(insert([1200], failed).job.slots[0].frameId).not.toBe(second.frameId);
  expect(task(first.frameId).status).toBe("error");
});

it("does not reuse an earlier attempt after the slot is already running", () => {
  const { insert, task, second } = failedPair();
  const stale = task(second.frameId);
  const retry = insert([900], stale);
  const pending = task(second.frameId);
  const another = insert([1200], stale);
  expect(retry.job.slots[0]).toEqual(second);
  expect(another.job.slots[0].frameId).not.toBe(second.frameId);
  expect(task(second.frameId)).toBe(pending);
});
