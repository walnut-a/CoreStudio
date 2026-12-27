import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { CoreStudioKernel } from "../kernel";
import { startKernelServer } from "../server";

const TINY_PNG_BASE64 =
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==";
const TINY_PNG = Buffer.from(TINY_PNG_BASE64, "base64");

describe("CoreStudio v2 GenerationEngine (M4)", () => {
  const dirs: string[] = [];
  const stops: Array<() => Promise<void>> = [];

  afterEach(async () => {
    while (stops.length) await stops.pop()?.().catch(() => {});
    while (dirs.length) await fs.rm(dirs.pop()!, { recursive: true, force: true }).catch(() => {});
  });

  it("旧任务按迁移后的模型实际派发", async () => {
    const root = await fs.mkdtemp(path.join(os.tmpdir(), "cs-preset-"));
    dirs.push(root);
    const runner = vi.fn(async () => { throw new Error("stop"); });
    const kernel = new CoreStudioKernel({ settingsDir: root, generationRunner: runner });
    stops.push(() => kernel.close());
    const room = await kernel.rooms.createAndOpen(path.join(root, "project"));
    await kernel.generation.startJob(room, {
      provider: "openrouter", model: "openai/gpt-5-image", prompt: "test",
    });
    await vi.waitFor(() => expect(runner).toHaveBeenCalledWith(expect.objectContaining({
      request: expect.objectContaining({ model: "openai/gpt-5.4-image-2" }),
    })));
  });

  it("rejects unsupported counts before adding a placeholder and preserves explicit Gemini resolution", async () => {
    const root = await fs.mkdtemp(path.join(os.tmpdir(), "cs-size-"));
    dirs.push(root);
    const runner = vi.fn(async () => { throw new Error("stop"); });
    const kernel = new CoreStudioKernel({ settingsDir: root, generationRunner: runner });
    stops.push(() => kernel.close());
    const room = await kernel.rooms.createAndOpen(path.join(root, "project"));
    const input = { provider: "gemini" as const, model: "gemini-3-pro-image", prompt: "test", aspectRatio: "16:9", resolution: "1K" };
    const cfg = await kernel.generation.settings.getPublicSnapshot();
    expect(cfg.providers.find(p => p.provider === "gemini")!.models.find(m => m.id === input.model)?.maxImageCount).toBe(1);
    await expect(kernel.generation.startJob(room, { ...input, count: 4 })).rejects.toMatchObject({ code: "BAD_REQUEST" });
    expect(room.seq).toBe(0);
    await kernel.generation.startJob(room, input);
    await vi.waitFor(() => expect(runner).toHaveBeenCalledWith(expect.objectContaining({ request: expect.objectContaining({ resolution: "1K", aspectRatio: "16:9" }) })));
  });

  it("masks API keys over HTTP, resolves reference images, backfills placeholder in-place, and supports retry", async () => {
    const root = await fs.realpath(
      await fs.mkdtemp(path.join(os.tmpdir(), "cs-v2-gen-")),
    );
    dirs.push(root);
    const settingsDir = path.join(root, "settings");
    const projectPath = path.join(root, "proj");

    let shouldFail = false;
    const runner = vi.fn(async ({ request }: { request: any }) => {
      if (shouldFail) throw new Error("upstream rate limited");
      return {
        provider: request.provider,
        model: request.model,
        seed: null,
        createdAt: new Date().toISOString(),
        images: [
          {
            dataBase64: TINY_PNG_BASE64,
            mimeType: "image/png",
            width: 1,
            height: 1,
            fileName: "gen-result.png",
          },
        ],
      };
    });

    const kernel = new CoreStudioKernel({
      settingsDir,
      persistDebounceMs: 10,
      generationRunner: runner,
    });
    const server = await startKernelServer({ kernel });
    stops.push(async () => {
      await server.stop();
      await kernel.close("test-end");
    });

    const headers = {
      Authorization: `Bearer ${server.kernelToken}`,
      "Content-Type": "application/json",
    };

    // 1) Save API key -> verify public GET masks raw key
    const fakeKey = ["demo", "unit", "key", "998877"].join("-");
    const saveRes = await fetch(`${server.baseUrl}/api/generation/providers/gemini`, {
      method: "PUT",
      headers,
      body: JSON.stringify({ apiKey: fakeKey, setAsDefault: true }),
    });
    expect(saveRes.status).toBe(200);
    const saved = (await saveRes.json()) as {
      data: { defaultProvider: string; providers: Array<{ provider: string; hasApiKey: boolean; apiKeyPreview: string }> };
    };
    expect(saved.data.defaultProvider).toBe("gemini");
    const geminiView = saved.data.providers.find((p) => p.provider === "gemini")!;
    expect(geminiView.hasApiKey).toBe(true);
    expect(geminiView.apiKeyPreview).not.toContain("unit-key");
    expect(JSON.stringify(saved.data)).not.toContain(fakeKey);

    // 2) Create project + upload a reference image
    const room = await kernel.rooms.createAndOpen(projectPath, "Gen Test");
    const refRecord = await kernel.assets.ingestImageFromBuffer(room, {
      buffer: TINY_PNG,
      mimeType: "image/png",
      fileName: "ref.png",
    });

    // 3) Start generation with reference image -> placeholder created, then replaced in-place by generated image
    const startRes = await fetch(
      `${server.baseUrl}/api/projects/${room.projectId}/generation/jobs`,
      {
        method: "POST",
        headers,
        body: JSON.stringify({
          provider: "gemini",
          model: "gemini-2.5-flash-image",
          prompt: "Matte titanium coffee kettle",
          referenceFileIds: [refRecord.fileId],
        }),
      },
    );
    expect(startRes.status).toBe(200);
    const { data: started } = (await startRes.json()) as { data: { job: { jobId: string; placeholderElementId: string } } };

    // Wait for async runner completion
    await new Promise((r) => setTimeout(r, 80));
    expect(runner).toHaveBeenCalledTimes(1);
    expect(runner.mock.calls[0][0].request.promptReferences).toHaveLength(1);

    const liveElements = room.data.scene.elements.filter((e) => !e.isDeleted);
    expect(liveElements.some((e) => e.id === started.job.placeholderElementId)).toBe(false);
    const generatedEl = liveElements.find((e) => e.type === "image");
    expect(generatedEl?.fileId).toBeTruthy();
    const genRecord = room.data.imageRecords[generatedEl!.fileId as string];
    expect(genRecord?.prompt).toBe("Matte titanium coffee kettle");
    expect(genRecord?.sourceType).toBe("generated");

    // 4) Failure + one-click retry
    shouldFail = true;
    const failRes = await fetch(
      `${server.baseUrl}/api/projects/${room.projectId}/generation/jobs`,
      {
        method: "POST",
        headers,
        body: JSON.stringify({
          provider: "gemini",
          model: "gemini-2.5-flash-image",
          prompt: "Retry kettle",
        }),
      },
    );
    const { data: failedStart } = (await failRes.json()) as { data: { job: { jobId: string } } };
    await new Promise((r) => setTimeout(r, 50));
    const jobsAfterFail = kernel.generation.listJobs(room.projectId);
    const failedJob = jobsAfterFail.find((j) => j.jobId === failedStart.job.jobId)!;
    expect(failedJob.status).toBe("error");
    expect(room.activity.snapshot).toMatchObject({ generating: 0, completed: 1, failed: 1 });
    expect(failedJob.errorMessage).toContain("rate limited");

    const failed = room.data.scene.elements.find(el => el.id === failedJob.placeholderElementId)!;
    room.appendElements([{ ...failed, x: 876, y: 654, version: 5 }], "ui");
    shouldFail = false;
    const retryRes = await fetch(
      `${server.baseUrl}/api/projects/${room.projectId}/generation/jobs/${failedJob.jobId}/retry`,
      { method: "POST", headers },
    );
    expect(retryRes.status).toBe(200);
    await new Promise((r) => setTimeout(r, 80));
    const jobsAfterRetry = kernel.generation.listJobs(room.projectId);
    expect(jobsAfterRetry[0].status).toBe("done");
    expect(room.activity.snapshot).toMatchObject({ generating: 0, completed: 2, failed: 1 });
    expect(jobsAfterRetry[0].resultFileIds).toHaveLength(1);
    expect(jobsAfterRetry[0].placeholderElementId).toBe(failed.id);
    expect(room.data.scene.elements.find(el => el.id === jobsAfterRetry[0].resultElementIds[0]))
      .toMatchObject({ x: 876, y: 654 });
    await expect(kernel.generation.retryJob(room, jobsAfterRetry[0].jobId))
      .rejects.toMatchObject({ code: "CONFLICT" });
  });

  it("cancels deleted and closed placeholders without bringing them back on completion", async () => {
    const settingsDir = await fs.mkdtemp(path.join(os.tmpdir(), "cs-gen-close-"));
    dirs.push(settingsDir);
    let release!: () => void;
    const gate = new Promise<void>(resolve => { release = resolve; });
    const kernel = new CoreStudioKernel({ settingsDir, generationRunner: async ({ request }) => {
      await gate;
      return { provider: request.provider, model: request.model, seed: null, createdAt: "",
        images: [{ dataBase64: TINY_PNG_BASE64, mimeType: "image/png", fileName: "x.png", width: 1, height: 1 }] };
    } });
    stops.push(() => kernel.close());
    const room = await kernel.rooms.createAndOpen(path.join(settingsDir, "project"));
    const input = { provider: "gemini" as const, model: "test", prompt: "test" };
    const gone = await kernel.generation.startJob(room, input);
    expect(room.activity.snapshot.generating).toBe(1);
    room.appendElements([], "ui", new Set([gone.placeholderElementId]));
    expect(room.activity.snapshot).toMatchObject({ generating: 0, completed: 0, failed: 0 });
    const closed = await kernel.generation.startJob(room, input);
    await kernel.rooms.close(room.projectId);
    release();
    await vi.waitFor(() => expect([gone.status, closed.status]).toEqual(["cancelled", "cancelled"]));
    const reopened = await kernel.rooms.open(room.projectPath);
    expect(reopened.data.scene.elements.filter(el => !el.isDeleted)).toEqual([]);
    expect(reopened.data.imageRecords).toEqual({});
    expect(kernel.generation.listJobs(room.projectId)).toEqual([]);
    reopened.data.readOnlyReason = "conflict";
    await expect(kernel.generation.startJob(reopened, input)).rejects.toMatchObject({ code: "CONFLICT" });
    expect(kernel.generation.listJobs(room.projectId)).toEqual([]);
  });

  it("does not submit missing or unresolvable cropped originals to the provider", async () => {
    const settingsDir = await fs.mkdtemp(path.join(os.tmpdir(), "cs-gen-ref-"));
    dirs.push(settingsDir);
    const runner = vi.fn().mockRejectedValue(new Error("provider should never run"));
    const kernel = new CoreStudioKernel({ settingsDir, generationRunner: runner });
    stops.push(() => kernel.close());
    const room = await kernel.rooms.createAndOpen(path.join(settingsDir, "project"));
    const rec = await kernel.assets.ingestImageFromBuffer(room, { buffer: TINY_PNG, mimeType: "image/png" });
    const input = { provider: "gemini" as const, model: "test", prompt: "test" };
    const missing = await kernel.generation.startJob(room, { ...input, referenceFileIds: ["missing"] });
    room.appendElements([{ id: "cropped", type: "image", fileId: rec.fileId, x: 0, y: 0, width: 2, height: 2,
      crop: { x: 1, y: 2, width: 10, height: 10, naturalWidth: 32, naturalHeight: 32 } }], "ui");
    const cropped = await kernel.generation.startJob(room, { ...input, referenceFileIds: [rec.fileId] });
    await vi.waitFor(() => expect([missing.status, cropped.status]).toEqual(["error", "error"]));
    expect(runner).not.toHaveBeenCalled();
  });
});
