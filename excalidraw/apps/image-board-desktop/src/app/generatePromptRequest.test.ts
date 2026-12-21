import { expect, it } from "vitest";
import { getDefaultModel } from "../shared/providerCatalog";
import type { GenerationRequest } from "../shared/providerTypes";
import type { ImageRecord } from "../shared/projectTypes";
import { buildGenerationReuseRequest } from "./generatePromptRequest";
import {
  buildFailedGenerationTaskRecord,
  buildPendingGenerationTaskRecord,
} from "./generationTaskState";

const model = { provider: "gemini" as const, model: getDefaultModel("gemini") };
const result: ImageRecord = {
  fileId: "r",
  assetPath: "r.png",
  sourceType: "generated",
  provider: "gemini",
  width: 1536,
  height: 1024,
  prompt: "暖白收音机",
  mimeType: "image/png",
  createdAt: "2026-12-20",
};

it("retries one failed slot with the submitted inline references and no pending selection", () => {
  const request: GenerationRequest = {
    ...model,
    prompt: "保留旋钮",
    width: 1536,
    height: 1024,
    aspectRatio: "3:2",
    imageCount: 3,
    promptParts: [
      { type: "reference", referenceId: "r" },
      { type: "text", text: "保留旋钮" },
    ],
    promptReferences: [
      {
        enabled: true,
        id: "r",
        label: "图片",
        elementCount: 1,
        textCount: 0,
        image: { dataBase64: "cmFkaW8=", mimeType: "image/png" },
      },
    ],
    reference: { enabled: true, elementCount: 1, textCount: 0 },
  };
  const task = buildFailedGenerationTaskRecord({
    task: buildPendingGenerationTaskRecord({
      request,
      startedAt: "2026-12-20",
    }),
  });
  const retry = buildGenerationReuseRequest(
    task,
    { provider: "openai", model: "gpt-image-1" },
    null,
  );
  expect(retry).toMatchObject({ ...request, imageCount: 1, reference: null });
  expect(retry.promptReferences?.[0]?.thumbnailDataUrl).toBe(
    "data:image/png;base64,cmFkaW8=",
  );
  expect(retry).not.toHaveProperty("status");
  expect(request.imageCount).toBe(3);
});
it("uses image dimensions and a model belonging to the recorded provider", () => {
  const draft = buildGenerationReuseRequest(
    { ...result, model: "retired-model" },
    { provider: "openai", model: "gpt-image-1" },
    null,
  );
  expect(draft).toMatchObject({
    ...model,
    prompt: result.prompt,
    width: 1536,
    height: 1024,
    imageCount: 1,
  });
  expect(draft.aspectRatio).toBeUndefined();
});
it("keeps the current model for an unknown Agent and does not carry over other draft images", () => {
  const current = { ...model, promptReferences: [{ label: "旧的参考图" }] };
  const draft = buildGenerationReuseRequest(
    { ...result, provider: "other-agent", model: "external" },
    current,
    null,
  );
  expect(draft).toMatchObject({
    ...model,
    reference: null,
    prompt: result.prompt,
  });
  expect(draft.promptReferences).toBeUndefined();
});
