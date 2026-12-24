import { writeGenerationLog } from "../generationLogs";

import {
  buildImagePayload,
  buildOutputFileName,
  clampImageCount,
  getExplicitAspectRatio,
  toFalImageSize,
} from "./providerUtils";
import {
  buildPromptWithReferenceNotes,
  getEnabledReference,
  getEnabledPromptReferences,
  toDataUri,
} from "./promptUtils";
import { providerFetch } from "./providerFetch";

import type {
  GenerationRequest,
  GenerationResponse,
} from "../providerTypes";

type FalImageResponse = {
  images?: Array<{
    url: string;
    width?: number;
    height?: number;
    content_type?: string;
  }>;
  seed?: number | null;
};

const FAL_ASPECT_RATIOS = [
  { label: "1:1", ratio: 1 },
  { label: "21:9", ratio: 21 / 9 },
  { label: "16:9", ratio: 16 / 9 },
  { label: "3:2", ratio: 3 / 2 },
  { label: "4:3", ratio: 4 / 3 },
  { label: "5:4", ratio: 5 / 4 },
  { label: "4:5", ratio: 4 / 5 },
  { label: "3:4", ratio: 3 / 4 },
  { label: "2:3", ratio: 2 / 3 },
  { label: "9:16", ratio: 9 / 16 },
  { label: "4:1", ratio: 4 },
  { label: "1:4", ratio: 1 / 4 },
  { label: "8:1", ratio: 8 },
  { label: "1:8", ratio: 1 / 8 },
];

const isFalNanoBananaModel = (model: string) =>
  ["fal-ai/nano-banana-2", "google/nano-banana-2.1"].includes(model);

const toClosestFalAspectRatio = (width: number, height: number) => {
  const targetRatio = width / height;
  return FAL_ASPECT_RATIOS.reduce((best, candidate) =>
    Math.abs(candidate.ratio - targetRatio) < Math.abs(best.ratio - targetRatio)
      ? candidate
      : best,
  ).label;
};

const toFalResolution = (width: number, height: number, model: string) => {
  const longestEdge = Math.max(width, height);
  if (longestEdge > 3072) return "4K";
  if (longestEdge > 1536) {
    return "2K";
  }
  if (longestEdge < 768 && model !== "google/nano-banana-2.1") {
    return "0.5K";
  }
  return "1K";
};

export const generateFalImages = async ({
  apiKey,
  request,
  projectPath,
  signal,
}: {
  apiKey: string;
  request: GenerationRequest;
  projectPath?: string | null;
  signal?: AbortSignal;
}): Promise<GenerationResponse> => {
  const createdAt = new Date().toISOString();
  const prompt = buildPromptWithReferenceNotes(request);
  const reference = getEnabledReference(request);
  const promptReferences = getEnabledPromptReferences(request);
  const referenceImages = promptReferences.length
    ? promptReferences.flatMap((promptReference) =>
        promptReference.image ? [promptReference.image] : [],
      )
    : reference?.image
    ? [reference.image]
    : [];
  if (request.model === "ideogram/v4.6") {
    const { width, height } = request;
    const validEdge = (edge: number) =>
      edge >= 256 && edge <= 4096 && edge % 32 === 0;
    if (
      !validEdge(width) ||
      !validEdge(height) ||
      Math.max(width, height) > 6 * Math.min(width, height)
    ) {
      throw new Error(
        "Ideogram 4.6 的尺寸边长须为 256 至 4096 之间的 32 倍数，最长边不得超过最短边的 6 倍。",
      );
    }
  }
  const explicitAspectRatio = getExplicitAspectRatio(request);
  const falAspectRatio =
    explicitAspectRatio === undefined
      ? toClosestFalAspectRatio(request.width, request.height)
      : explicitAspectRatio;
  const endpoint =
    isFalNanoBananaModel(request.model) && referenceImages.length
      ? `${request.model}/edit`
      : request.model;
  const requestBody = isFalNanoBananaModel(request.model)
    ? {
        prompt,
        num_images: clampImageCount(request, 4),
        ...(falAspectRatio || request.resolution
          ? {
              ...(falAspectRatio ? { aspect_ratio: falAspectRatio } : {}),
              resolution: request.resolution ?? toFalResolution(
                request.width,
                request.height,
                request.model,
              ),
            }
          : {}),
        output_format: "png",
        ...(referenceImages.length
          ? {
              image_urls: referenceImages.map((image, index) => ({
                kind: "data-uri",
                index: index + 1,
                mimeType: image.mimeType,
                byteLength: Buffer.from(image.dataBase64, "base64").byteLength,
                base64Prefix: image.dataBase64.slice(0, 96),
                base64Suffix: image.dataBase64.slice(-32),
              })),
            }
          : {}),
        ...(request.seed != null ? { seed: request.seed } : {}),
      }
    : {
        prompt,
        image_size: toFalImageSize(request.width, request.height),
        num_images: clampImageCount(request, 4),
        ...(request.seed != null ? { seed: request.seed } : {}),
      };
  const requestSummary = [
    `provider=fal`,
    `model=${request.model}`,
    `尺寸=${request.width}x${request.height}`,
    `数量=${request.imageCount}`,
    `endpoint=${endpoint}`,
    `引用=${referenceImages.length ? "已启用" : "未启用"}`,
    `引用图片=${referenceImages.length}`,
  ].join(" ");
  const requestPayload = JSON.stringify(
    {
      endpoint,
      body: requestBody,
    },
    null,
    2,
  );

  let response;
  try {
    response = await providerFetch(`https://fal.run/${endpoint}`, {
      method: "POST",
      signal,
      headers: {
        Authorization: `Key ${apiKey}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify(
        isFalNanoBananaModel(request.model)
          ? {
              ...requestBody,
              ...(referenceImages.length
                ? {
                    image_urls: referenceImages.map((image) =>
                      toDataUri(image.mimeType, image.dataBase64),
                    ),
                  }
                : {}),
            }
          : requestBody,
      ),
    });

    if (!response.ok) {
      throw new Error(`fal.ai request failed: ${response.status}`);
    }

    const data = (await response.json()) as FalImageResponse;
    const images = await Promise.all(
      (data.images || []).map(async (image, index) => {
        const imageResponse = await providerFetch(image.url, { signal });
        const imageBuffer = Buffer.from(await imageResponse.arrayBuffer());
        return buildImagePayload({
          dataBase64: imageBuffer.toString("base64"),
          mimeType: image.content_type || "image/png",
          fileName: buildOutputFileName("fal", index),
        });
      }),
    );

    const generationResponse = {
      provider: "fal" as const,
      model: request.model,
      seed: data.seed ?? request.seed ?? null,
      createdAt,
      images,
    };
    await writeGenerationLog({
      projectPath,
      request,
      requestSummary,
      requestPayload,
      response: generationResponse,
    });
    return generationResponse;
  } catch (error) {
    await writeGenerationLog({
      projectPath,
      request,
      requestSummary,
      requestPayload,
      error,
    });
    throw error;
  }
};
