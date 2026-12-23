import fs from "node:fs/promises";
import { createHash } from "node:crypto";
import path from "node:path";
import { buildPromptTextWithInlineReferences } from "./promptReferences";
import type {
  GenerationRequest,
  GenerationResponse,
  ProviderImagePayload,
} from "./providerTypes";

const GENERATION_LOGS_DIR = "generation-logs";
const GENERATION_LOG_VERSION = 1;

const safeFileSegment = (value: string) =>
  value
    .replace(/[^a-zA-Z0-9._-]+/g, "-")
    .replace(/-+/g, "-")
    .slice(0, 80) || "unknown";

const parseRequestPayload = (requestPayload: string | undefined) => {
  if (!requestPayload) return null;
  try {
    return JSON.parse(requestPayload);
  } catch {
    return requestPayload;
  }
};

const summarizeImage = (image: ProviderImagePayload) => {
  const buffer = Buffer.from(image.dataBase64, "base64");
  return {
    fileName: image.fileName,
    mimeType: image.mimeType,
    width: image.width,
    height: image.height,
    byteLength: buffer.byteLength,
    sha256: createHash("sha256").update(image.dataBase64).digest("hex"),
  };
};

export const writeGenerationLog = async ({
  projectPath,
  request,
  requestSummary,
  requestPayload,
  response,
  error,
}: {
  projectPath?: string | null;
  request: GenerationRequest;
  requestSummary?: string;
  requestPayload?: string;
  response?: GenerationResponse;
  error?: unknown;
}) => {
  if (!projectPath) return null;
  try {
    const logsDirectory = path.join(projectPath, "exports", GENERATION_LOGS_DIR);
    await fs.mkdir(logsDirectory, { recursive: true });
    const loggedAt = new Date().toISOString();
    const status = error ? "error" : "success";
    const fileName = `${[
      loggedAt.replace(/[:.]/g, "-"),
      safeFileSegment(request.provider),
      safeFileSegment(request.model),
      status,
    ].join("_")}.json`;
    const filePath = path.join(logsDirectory, fileName);
    const logContent = {
      formatVersion: GENERATION_LOG_VERSION,
      loggedAt,
      status,
      request: {
        provider: request.provider,
        model: request.model,
        aspectRatio: request.aspectRatio ?? null,
        width: request.width,
        height: request.height,
        imageCount: request.imageCount,
        prompt: buildPromptTextWithInlineReferences(request),
        negativePrompt: request.negativePrompt ?? null,
        summary: requestSummary || null,
        payload: parseRequestPayload(requestPayload),
      },
      response: response
        ? {
            provider: response.provider,
            model: response.model,
            seed: response.seed,
            createdAt: response.createdAt,
            images: response.images.map(summarizeImage),
          }
        : null,
      error: error
        ? {
            message: error instanceof Error ? error.message : String(error),
            stack: error instanceof Error ? error.stack || null : null,
          }
        : null,
    };
    await fs.writeFile(filePath, JSON.stringify(logContent, null, 2), "utf8");
    return filePath;
  } catch {
    return null;
  }
};
