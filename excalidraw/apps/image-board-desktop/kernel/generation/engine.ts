import { randomUUID } from "node:crypto";
import type { AssetPipeline } from "../assetPipeline";
import type { ProjectRoom } from "../roomHub";
import { kernelError, type ImageCrop, type SceneElement } from "../types";
import {
  generationControls,
  getAspectRatioOptions,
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
  referenceCrops?: Record<string, ImageCrop>;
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
    strokeColor: status === "error" ? "#dc2626" : "#6d5efc",
    backgroundColor: status === "error" ? "#fef2f2" : "#f4f2ff",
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
  const width = Math.max(1, Math.round((rawWidth || 512) * scale));
  const height = Math.max(1, Math.round((rawHeight || 512) * scale));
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
 * Runs in the kernel. Only the desktop can start a paid job.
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
    retry?: { jobId: string; placeholder: SceneElement },
  ): Promise<GenerationJob> {
    if (!PROVIDER_IDS.includes(input.provider)) {
      throw kernelError("BAD_REQUEST", `Unsupported provider: ${input.provider}`);
    }
    if (!input.prompt?.trim()) {
      throw kernelError("BAD_REQUEST", "Prompt must not be empty.");
    }

    const { customModels } = await this.settings.getRuntimeCredentials(input.provider);
    const controls = generationControls({ ...input, customModels });
    const count = input.count ?? 1;
    if (!Number.isInteger(count) || count < 1 || count > controls.maxImageCount) {
      throw kernelError("BAD_REQUEST", `当前模型最多支持 ${controls.maxImageCount} 张图片。`);
    }
    if (input.resolution && !controls.resolutions.includes(input.resolution)) {
      throw kernelError("BAD_REQUEST", "当前模型不支持此分辨率档位。");
    }
    await room.assertWritable();
    if (retry && (this.jobsById.get(retry.jobId)?.status !== "error" ||
        !room.data.scene.elements.includes(retry.placeholder))) {
      throw kernelError("CONFLICT", "任务占位框已变化，请重新选择。");
    }
    const jobId = retry?.jobId ?? randomUUID();
    const prev = retry?.placeholder;
    const origin = prev ?? pickGenerationPlacement(room);
    const placeholder = makePlaceholderElement(
      jobId, origin.x, origin.y, prev?.width ?? 480, prev?.height ?? 480, input.prompt.trim(), "running",
    );
    if (prev) placeholder.version = (prev.version ?? 1) + 1;

    const now = new Date().toISOString();
    const job: GenerationJob = {
      jobId,
      projectId: room.projectId,
      status: "running",
      input: {
        ...input,
        prompt: input.prompt.trim(),
        count,
      },
      placeholderElementId: placeholder.id,
      resultElementIds: [],
      resultFileIds: [],
      createdAt: now,
      updatedAt: now,
    };
    room.appendElements([placeholder], "generation:start");
    this.jobsById.set(jobId, job);
    this.emitJob(room, job);

    const controller = new AbortController();
    this.controllersById.set(jobId, controller);
    const unsubscribe = room.subscribe(event => {
      if (event.type !== "scene.updated" || event.origin === "generation:complete") return;
      const id = job.placeholderElementId;
      if (event.patch.remove.includes(id) || event.patch.upsert.some(el => el.id === id && el.isDeleted)) {
        this.cancelJob(room, jobId);
      }
    });
    void this.executeJob(room, job, controller.signal).finally(unsubscribe);
    return job;
  }

  public closeRoom(room: ProjectRoom) {
    for (const job of this.jobsById.values()) {
      if (job.projectId !== room.projectId) continue;
      if (job.status === "running") this.cancelJob(room, job.jobId);
      this.jobsById.delete(job.jobId);
    }
  }

  public cancelJob(room: ProjectRoom, jobId: string): GenerationJob | null {
    const job = this.jobsById.get(jobId);
    if (!job || job.projectId !== room.projectId) return null;
    this.controllersById.get(jobId)?.abort();
    this.controllersById.delete(jobId);
    if (job.status === "running") {
      job.status = "cancelled";
      job.updatedAt = new Date().toISOString();
      if (room.data.scene.elements.some(el => el.id === job.placeholderElementId && !el.isDeleted)) {
        room.appendElements([], "generation:cancel", new Set([job.placeholderElementId]));
      }
      this.emitJob(room, job);
    }
    return job;
  }

  public async retryJob(room: ProjectRoom, jobId: string): Promise<GenerationJob> {
    const prev = this.jobsById.get(jobId);
    if (!prev || prev.projectId !== room.projectId) {
      throw kernelError("NOT_FOUND", `Generation job not found: ${jobId}`);
    }
    const placeholder = room.data.scene.elements.find(el => el.id === prev.placeholderElementId && !el.isDeleted);
    if (prev.status !== "error" || !placeholder) {
      throw kernelError("CONFLICT", "仅可重试仍在画布上的失败任务。");
    }
    return this.startJob(room, prev.input, { jobId, placeholder });
  }

  private emitJob(room: ProjectRoom, job: GenerationJob): void {
    room.activity.generation(job.jobId, job.status);
    room.emit({
      type: "generation.updated",
      projectId: room.projectId,
      job: { ...job } as unknown as Record<string, unknown>,
    });
  }

  private async buildPromptReferences(
    room: ProjectRoom,
    input: StartGenerationInput,
  ): Promise<GenerationPromptReferencePayload[]> {
    const refs: GenerationPromptReferencePayload[] = [];
    for (const fileId of input.referenceFileIds ?? []) {
      const crop = input.referenceCrops?.[fileId];
      if (!crop && room.data.scene.elements.some(el => !el.isDeleted && el.fileId === fileId && el.crop)) {
        throw kernelError("BAD_REQUEST", "该图片已有裁剪，请重新选择要引用的裁剪区域。");
      }
      const image = await this.assets.readReference(room, fileId, crop);
      refs.push({
        id: `ref-${fileId}`, label: room.data.imageRecords[fileId].fileName || fileId,
        enabled: true, elementCount: 1, textCount: 0, image, source: { fileIds: [fileId] },
      });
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
    signal: AbortSignal,
  ): Promise<void> {
    try {
      const promptReferences = await this.buildPromptReferences(
        room,
        job.input,
      );
      if (signal.aborted || room.closed) return;
      const ratioOpt =
        job.input.aspectRatio && job.input.aspectRatio !== "auto"
          ? getAspectRatioOptionById(job.input.aspectRatio, getAspectRatioOptions(job.input))
          : null;
      const scale = job.input.resolution === "4K" ? 2 : job.input.resolution === "2K" ? 1.5 : 1;
      const width = Math.round((ratioOpt?.width ?? 1024) * scale);
      const height = Math.round((ratioOpt?.height ?? 1024) * scale);
      const request: GenerationRequest = {
        generationSource: "builtin",
        resolution: job.input.resolution,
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

      if (!response.images.length) throw new Error("服务未返回图片。");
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
            generationJobId: job.jobId,
            aspectRatio: job.input.aspectRatio,
            resolution: job.input.resolution,
            provider: response.provider,
            model: response.model,
            prompt: job.input.prompt,
            ...(job.input.negativePrompt
              ? { negativePrompt: job.input.negativePrompt }
              : {}),
            ...(job.input.referenceFileIds?.length
              ? { referenceFileIds: job.input.referenceFileIds, referenceCrops: job.input.referenceCrops }
              : {}),
          },
        });
        newFileIds.push(record.fileId);
        if (signal.aborted || room.closed) return;
      }

      const placeholder = room.data.scene.elements.find(el => !el.isDeleted && el.id === job.placeholderElementId);
      if (!placeholder) {
        this.cancelJob(room, job.jobId);
        return;
      }
      let x = placeholder.x;
      const newElements = newFileIds.map(fileId => {
        const { width, height } = room.data.imageRecords[fileId];
        const el = makeGeneratedImageElement(fileId, x, placeholder.y, width, height);
        x += el.width + 24;
        return el;
      });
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
        errorRect.version = (livePlaceholder.version ?? 1) + 1;
        room.appendElements(
          [errorRect],
          "generation:error",
          new Set([job.placeholderElementId]),
        );
      }
      this.emitJob(room, job);
    } finally {
      if (this.controllersById.get(job.jobId)?.signal === signal) this.controllersById.delete(job.jobId);
    }
  }
}
