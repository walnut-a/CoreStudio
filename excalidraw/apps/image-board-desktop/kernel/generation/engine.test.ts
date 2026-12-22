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
    expect(failedJob.errorMessage).toContain("rate limited");

    shouldFail = false;
    const retryRes = await fetch(
      `${server.baseUrl}/api/projects/${room.projectId}/generation/jobs/${failedJob.jobId}/retry`,
      { method: "POST", headers },
    );
    expect(retryRes.status).toBe(200);
    await new Promise((r) => setTimeout(r, 80));
    const jobsAfterRetry = kernel.generation.listJobs(room.projectId);
    expect(jobsAfterRetry[0].status).toBe("done");
    expect(jobsAfterRetry[0].resultFileIds).toHaveLength(1);
  });
});
