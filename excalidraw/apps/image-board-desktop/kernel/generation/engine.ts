import { randomUUID } from "node:crypto";
import fs from "node:fs/promises";
import type { AssetPipeline } from "../assetPipeline";
import { resolveInsideRoot } from "../fsSafe";
import type { ProjectRoom } from "../roomHub";
import { kernelError, type SceneElement } from "../types";
import {
  getAspectRatioOptionById,
  getProviderCapabilities,
  PROVIDER_IDS,
} from "./providerCatalog";
import type {
  GenerationPromptReferencePayload,
  GenerationRequest,
  GenerationResponse,
  ProviderId,
} from "./providerTypes";
import { generateFalImages } from "./providers/fal";
import { generateGeminiImages } from "./providers/gemini";
import { generateJimengImages } from "./providers/jimeng";
import { generateOpenAIImages } from "./providers/openai";
import { generateOpenRouterImages } from "./providers/openrouter";
import { generateZenMuxImages } from "./providers/zenmux";
import { ProviderSettingsStore } from "./settingsStore";

export type GenerationJobStatus = "running" | "done" | "error" | "cancelled";

export interface StartGenerationInput {
  provider: ProviderId;
  model: string;
  prompt: string;
  negativePrompt?: string;
  aspectRatio?: string;
  resolution?: string;
  count?: number;
  referenceFileIds?: string[];
}

export interface GenerationJob {
  jobId: string;
  projectId: string;
  status: GenerationJobStatus;
  input: StartGenerationInput;
  placeholderElementId: string;
  resultElementIds: string[];
  resultFileIds: string[];
  errorMessage?: string;
  createdAt: string;
  updatedAt: string;
}

export type GenerationRunner = (input: {
  projectPath: string;
  request: GenerationRequest;
  signal: AbortSignal;
}) => Promise<GenerationResponse>;

const ZENMUX_API_KEY_PATTERN = /^sk-(ai|ss)-v1-/i;

function makePlaceholderElement(
  jobId: string,
  x: number,
  y: number,
  width: number,
  height: number,
  prompt: string,
  status: GenerationJobStatus,
): SceneElement {
  return {
    id: `gen-placeholder-${jobId}`,
    type: "rectangle",
    x: Math.round(x),
    y: Math.round(y),
    width: Math.round(width),
    height: Math.round(height),
    angle: 0,
    strokeColor: status === "error" ? "#dc2626" : "#6366f1",
    backgroundColor: status === "error" ? "#fef2f2" : "#eef2ff",
    fillStyle: "solid",
    strokeWidth: 2,
    strokeStyle: "dashed",
    roughness: 0,
    opacity: 90,
    groupIds: [],
    frameId: null,
    roundness: { type: 3 },
    seed: Math.floor(Math.random() * 2_000_000_000),
    version: 1,
    versionNonce: Math.floor(Math.random() * 2_000_000_000),
    isDeleted: false,
    boundElements: null,
    updated: Date.now(),
    link: null,
    locked: false,
    customData: {
      corestudioGeneration: {
        jobId,
        status,
        prompt: prompt.slice(0, 200),
      },
    },
  };
}

function makeGeneratedImageElement(
  fileId: string,
  x: number,
  y: number,
  rawWidth: number,
  rawHeight: number,
): SceneElement {
  const maxEdge = 512;
  const scale = Math.min(1, maxEdge / Math.max(rawWidth || 512, rawHeight || 512));
  const width = Math.max(120, Math.round((rawWidth || 512) * scale));
  const height = Math.max(120, Math.round((rawHeight || 512) * scale));
  return {
    id: randomUUID(),
    type: "image",
    x: Math.round(x),
    y: Math.round(y),
    width,
    height,
    angle: 0,
    strokeColor: "transparent",
    backgroundColor: "transparent",
    fillStyle: "solid",
    strokeWidth: 1,
    strokeStyle: "solid",
    roughness: 0,
    opacity: 100,
    groupIds: [],
    frameId: null,
    roundness: null,
    seed: Math.floor(Math.random() * 2_000_000_000),
    version: 1,
    versionNonce: Math.floor(Math.random() * 2_000_000_000),
    isDeleted: false,
    boundElements: null,
    updated: Date.now(),
    link: null,
    locked: false,
    fileId,
    status: "saved",
    scale: [1, 1],
  };
}

function pickGenerationPlacement(room: ProjectRoom): { x: number; y: number } {
  const vp = room.getPrimaryViewport();
  if (vp) {
    const z = vp.zoom || 1;
    return {
      x: Math.round(-vp.scrollX + vp.width / (2 * z) - 240),
      y: Math.round(-vp.scrollY + vp.height / (2 * z) - 240),
    };
  }
  const live = room.data.scene.elements.filter((e) => !e.isDeleted);
  if (live.length === 0) return { x: 120, y: 120 };
  let maxRight = -Infinity;
  let minTop = Infinity;
  for (const el of live) {
    const r = (el.x || 0) + (el.width || 0);
    if (r > maxRight) maxRight = r;
    if ((el.y || 0) < minTop) minTop = el.y || 0;
  }
  return { x: Math.round(maxRight + 80), y: Math.round(minTop) };
}

/**
 * Unified Kernel AI Image Generation Engine.
 * Runs completely in pure Node inside CoreStudioKernel so Desktop & Embedded Board
 * share the exact same provider credentials, job queue, cancellation, retry, and canvas backfill.
 */
export class GenerationEngine {
  public readonly settings: ProviderSettingsStore;
  private readonly jobsById = new Map<string, GenerationJob>();
  private readonly controllersById = new Map<string, AbortController>();
  private readonly customRunner?: GenerationRunner;

  constructor(
    settingsDir: string,
    private readonly assets: AssetPipeline,
    options: { runner?: GenerationRunner } = {},
  ) {
    this.settings = new ProviderSettingsStore(settingsDir);
    this.customRunner = options.runner;
  }

  public listJobs(projectId: string): GenerationJob[] {
    return [...this.jobsById.values()]
      .filter((j) => j.projectId === projectId)
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
      .slice(0, 30);
  }

  public async startJob(
    room: ProjectRoom,
    input: StartGenerationInput,
  ): Promise<GenerationJob> {
    if (!PROVIDER_IDS.includes(input.provider)) {
      throw kernelError("BAD_REQUEST", `Unsupported provider: ${input.provider}`);
    }
    if (!input.prompt?.trim()) {
      throw kernelError("BAD_REQUEST", "Prompt must not be empty.");
    }

    const jobId = randomUUID();
    const origin = pickGenerationPlacement(room);
    const placeholder = makePlaceholderElement(
      jobId,
      origin.x,
      origin.y,
      480,
      480,
      input.prompt.trim(),
      "running",
    );

    const now = new Date().toISOString();
    const job: GenerationJob = {
      jobId,
      projectId: room.projectId,
      status: "running",
      input: {
        ...input,
        prompt: input.prompt.trim(),
        count: Math.max(1, Math.min(4, input.count ?? 1)),
      },
      placeholderElementId: placeholder.id,
      resultElementIds: [],
      resultFileIds: [],
      createdAt: now,
      updatedAt: now,
    };
    this.jobsById.set(jobId, job);

    // Place live placeholder immediately on canvas
    room.appendElements([placeholder], "generation:start");
    this.emitJob(room, job);

    const controller = new AbortController();
    this.controllersById.set(jobId, controller);
    void this.executeJob(room, job, origin, controller.signal);
    return job;
  }

  public cancelJob(room: ProjectRoom, jobId: string): GenerationJob | null {
    const job = this.jobsById.get(jobId);
    if (!job || job.projectId !== room.projectId) return null;
    this.controllersById.get(jobId)?.abort();
    this.controllersById.delete(jobId);
    if (job.status === "running") {
      job.status = "cancelled";
      job.updatedAt = new Date().toISOString();
      // Remove placeholder cleanly
      room.appendElements([], "generation:cancel", new Set([job.placeholderElementId]));
      this.emitJob(room, job);
    }
    return job;
  }

  public async retryJob(room: ProjectRoom, jobId: string): Promise<GenerationJob> {
    const prev = this.jobsById.get(jobId);
    if (!prev || prev.projectId !== room.projectId) {
      throw kernelError("NOT_FOUND", `Generation job not found: ${jobId}`);
    }
    // Remove old failed placeholder before starting fresh retry
    room.appendElements([], "generation:retry-clear", new Set([prev.placeholderElementId]));
    return this.startJob(room, prev.input);
  }

  private emitJob(room: ProjectRoom, job: GenerationJob): void {
    room.emit({
      type: "generation.updated",
      projectId: room.projectId,
      job: { ...job } as unknown as Record<string, unknown>,
    });
  }

  private async buildPromptReferences(
    room: ProjectRoom,
    referenceFileIds: string[] | undefined,
  ): Promise<GenerationPromptReferencePayload[]> {
    if (!referenceFileIds?.length) return [];
    const refs: GenerationPromptReferencePayload[] = [];
    for (const fileId of referenceFileIds) {
      const rec = room.data.imageRecords[fileId];
      if (!rec) continue;
      try {
        const fullPath = resolveInsideRoot(room.projectPath, rec.assetPath);
        const bytes = await fs.readFile(fullPath);
        refs.push({
          id: `ref-${fileId}`,
          label: rec.fileName || fileId,
          enabled: true,
          elementCount: 1,
          textCount: 0,
          image: {
            mimeType: rec.mimeType || "image/png",
            dataBase64: bytes.toString("base64"),
          },
          source: { fileIds: [fileId] },
        });
      } catch {
        // Skip unreadable reference image cleanly.
      }
    }
    return refs;
  }

  private async runProvider(
    room: ProjectRoom,
    request: GenerationRequest,
    signal: AbortSignal,
  ): Promise<GenerationResponse> {
    if (this.customRunner) {
      return this.customRunner({
        projectPath: room.projectPath,
        request,
        signal,
      });
    }

    const creds = await this.settings.getRuntimeCredentials(request.provider);
    if (!creds.apiKey) {
      throw new Error(`请先在设置中配置 ${request.provider} 的 API Key。`);
    }
    if (request.provider === "gemini" && ZENMUX_API_KEY_PATTERN.test(creds.apiKey)) {
      throw new Error("你当前填写的是 ZenMux API Key，请把服务切到 ZenMux 再生成。");
    }

    const capabilities = getProviderCapabilities({
      provider: request.provider,
      model: request.model,
      customModels: creds.customModels,
    });
    const refCount = request.promptReferences?.length ?? 0;
    if (refCount > 0 && !capabilities.supportsReferenceImages) {
      throw new Error("当前模型暂不支持参考图，请切换到支持参考图的模型。");
    }
    if (refCount > capabilities.maxReferenceImageCount) {
      throw new Error(
        `当前模型最多支持 ${capabilities.maxReferenceImageCount} 张参考图。`,
      );
    }

    try {
      let response: GenerationResponse;
      if (request.provider === "openai-compatible") {
        response = await generateOpenAIImages({
          apiKey: creds.apiKey,
          baseUrl: creds.baseUrl,
          providerLabel: creds.displayName || "OpenAI 兼容服务",
          responseProvider: "openai-compatible",
          request,
          projectPath: room.projectPath,
          signal,
        });
      } else {
        const dispatch = {
          gemini: generateGeminiImages,
          zenmux: generateZenMuxImages,
          fal: generateFalImages,
          jimeng: generateJimengImages,
          openai: generateOpenAIImages,
          openrouter: generateOpenRouterImages,
        } as const;
        response = await dispatch[request.provider]({
          apiKey: creds.apiKey,
          request,
          projectPath: room.projectPath,
          customModels: creds.customModels,
          signal,
        });
      }
      await this.settings.updateStatus(request.provider, "success");
      return response;
    } catch (error) {
      const msg = error instanceof Error ? error.message : String(error);
      await this.settings.updateStatus(request.provider, "error", msg);
      throw error;
    }
  }

  private async executeJob(
    room: ProjectRoom,
    job: GenerationJob,
    origin: { x: number; y: number },
    signal: AbortSignal,
  ): Promise<void> {
    try {
      const promptReferences = await this.buildPromptReferences(
        room,
        job.input.referenceFileIds,
      );
      const ratioOpt =
        job.input.aspectRatio && job.input.aspectRatio !== "auto"
          ? getAspectRatioOptionById(job.input.aspectRatio)
          : null;
      const scale = job.input.resolution === "4K" ? 2 : job.input.resolution === "2K" ? 1.5 : 1;
      const width = Math.round((ratioOpt?.width ?? 1024) * scale);
      const height = Math.round((ratioOpt?.height ?? 1024) * scale);
      const request: GenerationRequest = {
        generationSource: "builtin",
        provider: job.input.provider,
        model: job.input.model,
        prompt: job.input.prompt,
        negativePrompt: job.input.negativePrompt,
        aspectRatio:
          job.input.aspectRatio && job.input.aspectRatio !== "auto"
            ? job.input.aspectRatio
            : null,
        width,
        height,
        imageCount: job.input.count ?? 1,
        ...(promptReferences.length
          ? {
              promptReferences,
              promptParts: [
                ...promptReferences.map((r) => ({
                  type: "reference" as const,
                  referenceId: r.id,
                })),
                { type: "text" as const, text: ` ${job.input.prompt}` },
              ],
            }
          : {}),
      };

      const response = await this.runProvider(room, request, signal);
      if (signal.aborted || room.closed) return;

      // Preserve placeholder position if user moved it while generating!
      const livePlaceholder = room.data.scene.elements.find(
        (el) => !el.isDeleted && el.id === job.placeholderElementId,
      );
      let cursorX = livePlaceholder ? livePlaceholder.x : origin.x;
      const cursorY = livePlaceholder ? livePlaceholder.y : origin.y;

      const newElements: SceneElement[] = [];
      const newFileIds: string[] = [];
      for (const img of response.images) {
        const buffer = Buffer.from(img.dataBase64, "base64");
        const record = await this.assets.ingestImageFromBuffer(room, {
          buffer,
          mimeType: img.mimeType || "image/png",
          fileName: img.fileName,
          metadata: {
            sourceType: "generated",
            generationOrigin: "corestudio",
            provider: response.provider,
            model: response.model,
            prompt: job.input.prompt,
            ...(job.input.negativePrompt
              ? { negativePrompt: job.input.negativePrompt }
              : {}),
            ...(job.input.referenceFileIds?.length
              ? { referenceFileIds: job.input.referenceFileIds }
              : {}),
          },
        });
        newFileIds.push(record.fileId);
        const el = makeGeneratedImageElement(
          record.fileId,
          cursorX,
          cursorY,
          record.width,
          record.height,
        );
        newElements.push(el);
        cursorX += el.width + 24;
      }

      if (signal.aborted || room.closed) return;

      room.appendElements(
        newElements,
        "generation:complete",
        new Set([job.placeholderElementId]),
      );
      await room.flush();

      job.status = "done";
      job.resultElementIds = newElements.map((e) => e.id);
      job.resultFileIds = newFileIds;
      job.updatedAt = new Date().toISOString();
      this.emitJob(room, job);
    } catch (error) {
      if (signal.aborted || job.status === "cancelled" || room.closed) return;
      const msg = error instanceof Error ? error.message : String(error);
      job.status = "error";
      job.errorMessage = msg;
      job.updatedAt = new Date().toISOString();
      const livePlaceholder = room.data.scene.elements.find(
        (el) => !el.isDeleted && el.id === job.placeholderElementId,
      );
      if (livePlaceholder) {
        const errorRect = makePlaceholderElement(
          job.jobId,
          livePlaceholder.x,
          livePlaceholder.y,
          livePlaceholder.width,
          livePlaceholder.height,
          job.input.prompt,
          "error",
        );
        room.appendElements(
          [errorRect],
          "generation:error",
          new Set([job.placeholderElementId]),
        );
      }
      this.emitJob(room, job);
    } finally {
      this.controllersById.delete(job.jobId);
    }
  }
}
