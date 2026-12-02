import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { BUILTIN_MODEL_CATALOG } from "../src/shared/providerCatalog";
import { generateImages } from "./providers";
import {
  loadProviderSettings,
  migrateProviderDefaultModels,
  saveProviderSettings,
  setGenerateComposerVisible,
  updateProviderStatus,
} from "./settingsStore";

import type {
  GenerationRequest,
  ProviderId,
} from "../src/shared/providerTypes";

const host = vi.hoisted(() => ({
  directory: "",
  generateContent: vi.fn(),
  googleClient: vi.fn(),
}));

// 只替换 Electron 和外部网络；配置落盘、能力校验、路由和响应解析均用生产逻辑。
vi.mock("electron", () => ({
  app: { getPath: () => host.directory },
  nativeImage: {
    createFromBuffer: () => ({
      getSize: () => ({ width: 1024, height: 1024 }),
      toPNG: () => Buffer.from("reference-pixels"),
    }),
  },
}));
vi.mock("@google/genai", () => ({
  GoogleGenAI: host.googleClient,
}));

const fetchMock = vi.fn();
const imageBytes = Buffer.from("generated-image");
const imageBase64 = imageBytes.toString("base64");
const prompt = "一张工业设计草图";
const request = (provider: ProviderId, model: string): GenerationRequest => ({
  provider,
  model,
  prompt,
  width: 1024,
  height: 1024,
  imageCount: 1,
});
const jsonResponse = (body: unknown) => ({
  ok: true,
  json: async () => body,
});

beforeEach(async () => {
  host.directory = await fs.mkdtemp(
    path.join(os.tmpdir(), "corestudio-provider-flow-"),
  );
  vi.clearAllMocks();
  fetchMock.mockReset();
  host.generateContent.mockReset();
  host.googleClient.mockImplementation(function () {
    return { models: { generateContent: host.generateContent } };
  });
  vi.stubGlobal("fetch", fetchMock);
});

afterEach(async () => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
  await fs.rm(host.directory, { recursive: true, force: true });
});

const services: Array<{
  provider: ProviderId;
  model: string;
  endpoint?: string;
}> = [
  { provider: "gemini", model: "gemini-2.5-flash-image" },
  { provider: "zenmux", model: "google/gemini-2.5-flash-image" },
  {
    provider: "openai",
    model: "gpt-image-2",
    endpoint: "https://api.openai.com/v1/images/generations",
  },
  {
    provider: "openai-compatible",
    model: "vendor/image-model",
    endpoint: "https://images.example.com/v1/images/edits",
  },
  {
    provider: "fal",
    model: "fal-ai/nano-banana-2",
    endpoint: "https://fal.run/fal-ai/nano-banana-2",
  },
  {
    provider: "jimeng",
    model: "doubao-seedream-5-0-pro-260628",
    endpoint: "https://ark.cn-beijing.volces.com/api/v3/images/generations",
  },
  {
    provider: "openrouter",
    model: "google/gemini-3.1-flash-image-preview",
    endpoint: "https://openrouter.ai/api/v1/chat/completions",
  },
];

describe("配置服务后生成图片", () => {
  it.each(services)(
    "$provider 从保存配置到生成结果，密钥只进入服务端请求",
    async ({ provider, model, endpoint }) => {
      const apiKey = `local-test-key-${provider}`;
      const privateDirectory = path.join(
        host.directory,
        "Excalidraw Image Board",
      );
      if (provider === "gemini" && process.platform !== "win32") {
        await fs.mkdir(privateDirectory);
        await fs.chmod(privateDirectory, 0o755);
        vi.stubEnv("CORESTUDIO_SETTINGS_DIRECTORY", privateDirectory);
      }
      const configured = await saveProviderSettings({
        provider,
        apiKey,
        defaultModel: model,
        ...(provider === "openai-compatible"
          ? {
              displayName: "内部网关",
              baseUrl: "https://images.example.com/v1/",
              customModels: [
                {
                  id: model,
                  capabilityTemplate: "image-editing-aspect-ratio",
                  adapter: "openai-images",
                },
              ],
            }
          : {}),
      });
      expect(configured.providers[provider]).toMatchObject({
        isConfigured: true,
        defaultModel: model,
      });
      expect(JSON.stringify(configured)).not.toContain(apiKey);
      const settingsPath = path.join(
        host.directory,
        "Excalidraw Image Board",
        "image-board-settings.json",
      );
      if (process.platform !== "win32") {
        expect((await fs.stat(settingsPath)).mode & 0o777).toBe(0o600);
        expect((await fs.stat(privateDirectory)).mode & 0o777).toBe(0o700);
      }

      const input = request(provider, model);
      if (provider === "openai-compatible") {
        input.promptParts = [
          { type: "reference", referenceId: "shape" },
          { type: "text", text: " 的材质参考 " },
          { type: "reference", referenceId: "material" },
        ];
        input.promptReferences = ["material", "shape"].map((id) => ({
          id,
          label: id,
          enabled: true,
          elementCount: 1,
          textCount: 0,
          image: {
            mimeType: "image/png",
            dataBase64: Buffer.from(id).toString("base64"),
          },
        }));
      }
      if (provider === "gemini" || provider === "zenmux") {
        host.generateContent.mockResolvedValue({
          candidates: [
            {
              content: {
                parts: [
                  { inlineData: { mimeType: "image/png", data: imageBase64 } },
                ],
              },
            },
          ],
        });
      } else if (provider === "fal") {
        fetchMock
          .mockResolvedValueOnce(
            jsonResponse({
              images: [
                {
                  url: "https://images.example.com/result.png",
                  content_type: "image/png",
                },
              ],
            }),
          )
          .mockResolvedValueOnce({
            ok: true,
            arrayBuffer: async () => imageBytes,
          });
      } else if (provider === "openrouter") {
        fetchMock.mockResolvedValueOnce(
          jsonResponse({
            choices: [
              {
                message: {
                  images: [
                    {
                      image_url: {
                        url: `data:image/png;base64,${imageBase64}`,
                      },
                    },
                  ],
                },
              },
            ],
          }),
        );
      } else {
        fetchMock.mockResolvedValueOnce(
          jsonResponse({ data: [{ b64_json: imageBase64 }] }),
        );
      }

      const signal = new AbortController().signal;
      if (provider === "gemini") {
        await Promise.all([
          saveProviderSettings({
            provider,
            apiKey: "   ",
            defaultModel: model,
          }),
          setGenerateComposerVisible(false),
          updateProviderStatus(provider, "success"),
        ]);
        expect(await loadProviderSettings()).toMatchObject({
          composerVisible: false,
          providers: { gemini: { lastStatus: "success" } },
        });
      }
      const result = await generateImages({ request: input, signal });
      expect(result).toMatchObject({
        provider,
        model,
        images: [
          {
            mimeType: "image/png",
            dataBase64: imageBase64,
            width: 1024,
            height: 1024,
          },
        ],
      });
      expect(result.images).toHaveLength(1);
      if (!endpoint) {
        expect(host.googleClient).toHaveBeenCalledWith(
          expect.objectContaining({
            apiKey,
            ...(provider === "zenmux"
              ? {
                  vertexai: true,
                  httpOptions: {
                    baseUrl: "https://zenmux.ai/api/vertex-ai",
                    apiVersion: "v1",
                  },
                }
              : {}),
          }),
        );
        expect(host.generateContent).toHaveBeenCalledWith(
          expect.objectContaining({ model, contents: prompt }),
        );
        if (provider === "gemini") {
          expect(host.generateContent.mock.calls[0][0].config.abortSignal).toBe(
            signal,
          );
        }
        expect(fetchMock).not.toHaveBeenCalled();
      } else {
        expect(fetchMock.mock.calls[0][0]).toBe(endpoint);
        const init = fetchMock.mock.calls[0][1] as RequestInit;
        expect(init.method).toBe("POST");
        expect(init.headers).toMatchObject({
          Authorization: `${provider === "fal" ? "Key" : "Bearer"} ${apiKey}`,
        });
        if (provider === "openai-compatible") {
          const body = init.body as FormData;
          expect(body.get("model")).toBe(model);
          expect(body.get("prompt")).toBe("参考图 1 的材质参考 参考图 2");
          expect(body.getAll("image[]")).toHaveLength(2);
        } else {
          const body = JSON.parse(init.body as string);
          expect(
            provider === "openrouter" ? body.messages[0].content : body.prompt,
          ).toBe(prompt);
        }
        if (provider === "fal") {
          expect(fetchMock.mock.calls[1][0]).toBe(
            "https://images.example.com/result.png",
          );
        }
      }
      const saved = await loadProviderSettings();
      expect(saved.providers[provider]).toMatchObject({
        lastStatus: "success",
      });
      expect(JSON.stringify(saved)).not.toContain(apiKey);
      expect(JSON.stringify(result)).not.toContain(apiKey);
    },
  );

  it("未配置时不联网，服务失败后保留错误，成功重试再清除错误", async () => {
    const input = request("openai", "gpt-image-2");
    await expect(generateImages({ request: input })).rejects.toThrow(
      "not configured",
    );
    expect(fetchMock).not.toHaveBeenCalled();
    await saveProviderSettings({
      provider: "openai",
      apiKey: "local-retry-key",
      defaultModel: input.model,
    });
    fetchMock.mockResolvedValueOnce(
      jsonResponse({ error: { code: "quota", message: "quota exceeded" } }),
    );
    await expect(generateImages({ request: input })).rejects.toThrow(
      "quota exceeded",
    );
    expect((await loadProviderSettings()).providers.openai).toMatchObject({
      lastStatus: "error",
      lastError: expect.stringContaining("quota exceeded"),
    });
    fetchMock.mockResolvedValueOnce(
      jsonResponse({ data: [{ b64_json: imageBase64 }] }),
    );
    await expect(generateImages({ request: input })).resolves.toMatchObject({
      images: [{ dataBase64: imageBase64 }],
    });
    expect((await loadProviderSettings()).providers.openai).toMatchObject({
      lastStatus: "success",
      lastError: null,
    });
  });
});

describe("新目录的请求协议", () => {
  it("Nano Banana 2.1 直连走 generateContent 并发送尺寸档位", async () => {
    const model = "gemini-nano-banana-2.1";
    await saveProviderSettings({
      provider: "gemini",
      apiKey: "test-key",
      defaultModel: model,
    });
    host.generateContent.mockResolvedValue({
      candidates: [
        {
          content: {
            parts: [
              { inlineData: { mimeType: "image/png", data: imageBase64 } },
            ],
          },
        },
      ],
    });
    await generateImages({
      request: { ...request("gemini", model), width: 2048, height: 2048 },
    });
    expect(host.generateContent).toHaveBeenCalledWith(
      expect.objectContaining({
        model,
        config: expect.objectContaining({
          imageConfig: expect.objectContaining({ imageSize: "2K" }),
        }),
      }),
    );
  });

  it("fal Nano Banana 2.1 参考图进入 edit，低尺寸请求不发送不支持的 0.5K", async () => {
    const model = "google/nano-banana-2.1";
    await saveProviderSettings({
      provider: "fal",
      apiKey: "test-key",
      defaultModel: model,
    });
    fetchMock
      .mockResolvedValueOnce(
        jsonResponse({
          images: [{ url: "https://images.example.com/new.png" }],
        }),
      )
      .mockResolvedValueOnce({ ok: true, arrayBuffer: async () => imageBytes });
    await generateImages({
      request: {
        ...request("fal", model),
        width: 512,
        height: 512,
        reference: {
          enabled: true,
          elementCount: 1,
          textCount: 0,
          image: { mimeType: "image/png", dataBase64: imageBase64 },
        },
      },
    });
    expect(fetchMock.mock.calls[0][0]).toBe(
      "https://fal.run/google/nano-banana-2.1/edit",
    );
    expect(JSON.parse(fetchMock.mock.calls[0][1].body)).toMatchObject({
      resolution: "1K",
      image_urls: [`data:image/png;base64,${imageBase64}`],
    });
  });

  it("Seedream 5.5 不发送不支持的组图参数", async () => {
    const model = "doubao-seedream-5-5-261028";
    await saveProviderSettings({
      provider: "jimeng",
      apiKey: "test-key",
      defaultModel: model,
    });
    fetchMock.mockResolvedValueOnce(
      jsonResponse({ data: [{ b64_json: imageBase64 }] }),
    );
    await generateImages({ request: request("jimeng", model) });
    const body = JSON.parse(fetchMock.mock.calls[0][1].body);
    expect(body.model).toBe(model);
    expect(body).not.toHaveProperty("sequential_image_generation");
  });
});

describe("revision 7 的配置与生图", () => {
  it("迁移已保存的 OpenAI 默认值，保留凭证及其他服务的同名模型", async () => {
    await saveProviderSettings({
      provider: "openai",
      apiKey: "test-key",
      defaultModel: "gpt-image-1.5",
    });
    await saveProviderSettings({
      provider: "openai-compatible",
      apiKey: "other-key",
      displayName: "测试服务",
      baseUrl: "https://example.com/v1",
      defaultModel: "gpt-image-1.5",
    });
    const aliases = BUILTIN_MODEL_CATALOG.modelAliases;
    await migrateProviderDefaultModels(aliases);
    const saved = await loadProviderSettings();
    expect(saved.providers.openai).toMatchObject({
      defaultModel: "gpt-image-2.6-flare",
      isConfigured: true,
    });
    expect(saved.providers["openai-compatible"]?.defaultModel).toBe(
      "gpt-image-1.5",
    );
    expect(await migrateProviderDefaultModels(aliases)).toEqual(saved);
    await saveProviderSettings({
      provider: "openai",
      apiKey: "",
      defaultModel: "gpt-image-1",
      customModels: [
        { id: "gpt-image-1", capabilityTemplate: "text-to-image-aspect-ratio" },
      ],
    });
    expect(
      (await migrateProviderDefaultModels(aliases)).providers.openai
        ?.defaultModel,
    ).toBe("gpt-image-1");
  });

  it.each(["klingai/kling-image-4.0", "bytedance/doubao-seedream-5.5"])(
    "%s 按 Vertex predict 协议发送比例，解析图片",
    async (model) => {
      await saveProviderSettings({
        provider: "zenmux",
        apiKey: "test-key",
        defaultModel: model,
      });
      fetchMock.mockResolvedValueOnce(
        jsonResponse({
          predictions: [
            { mimeType: "image/png", bytesBase64Encoded: imageBase64 },
          ],
        }),
      );
      const result = await generateImages({
        request: {
          ...request("zenmux", model),
          aspectRatio: "3:2",
          width: 1536,
          imageCount: 3,
        },
      });
      const [publisher, id] = model.split("/");
      expect(fetchMock.mock.calls[0][0]).toBe(
        `https://zenmux.ai/api/vertex-ai/v1/publishers/${publisher}/models/${id}:predict`,
      );
      expect(JSON.parse(fetchMock.mock.calls[0][1].body)).toEqual({
        instances: [{ prompt }],
        parameters: {
          sampleCount: 1,
          aspectRatio: "3:2",
          outputOptions: { mimeType: "image/png" },
        },
      });
      expect(result.images[0].dataBase64).toBe(imageBase64);
      fetchMock.mockResolvedValueOnce(
        jsonResponse({ predictions: [{ imageBytes: imageBase64 }] }),
      );
      await generateImages({
        request: {
          ...request("zenmux", model),
          aspectRatio: null,
          reference: {
            enabled: true,
            elementCount: 1,
            textCount: 0,
            image: { mimeType: "image/png", dataBase64: imageBase64 },
          },
        },
      });
      const edit = JSON.parse(fetchMock.mock.calls[1][1].body);
      expect(edit.parameters).toEqual({
        sampleCount: 1,
        outputOptions: { mimeType: "image/png" },
      });
      expect(edit.instances[0].referenceImages).toEqual([
        {
          referenceId: 1,
          referenceType: "REFERENCE_TYPE_RAW",
          referenceImage: {
            mimeType: "image/png",
            bytesBase64Encoded: imageBase64,
          },
        },
      ]);
    },
  );

  it("Ideogram 4.6 文生图保留种子 0，支持合法尺寸并在请求前拒绝越界尺寸", async () => {
    const model = "ideogram/v4.6";
    await saveProviderSettings({
      provider: "fal",
      apiKey: "test-key",
      defaultModel: model,
    });
    const input = {
      ...request("fal", model),
      width: 1536,
      seed: 0,
      imageCount: 2,
    };
    await expect(
      generateImages({
        request: {
          ...input,
          reference: {
            enabled: true,
            elementCount: 1,
            textCount: 0,
            image: { mimeType: "image/png", dataBase64: imageBase64 },
          },
        },
      }),
    ).rejects.toThrow(/不支持参考图/);
    for (const [width, height] of [
      [999, 1024],
      [4096, 256],
      [224, 256],
      [4128, 2048],
    ]) {
      await expect(
        generateImages({ request: { ...input, width, height } }),
      ).rejects.toThrow(/尺寸/);
    }
    expect(fetchMock).not.toHaveBeenCalled();
    fetchMock
      .mockResolvedValueOnce(
        jsonResponse({
          images: [{ url: "https://images.example.com/result.png" }],
        }),
      )
      .mockResolvedValueOnce({ ok: true, arrayBuffer: async () => imageBytes });
    const result = await generateImages({ request: input });
    expect(fetchMock.mock.calls[0][0]).toBe("https://fal.run/ideogram/v4.6");
    expect(JSON.parse(fetchMock.mock.calls[0][1].body)).toEqual({
      prompt,
      image_size: { width: 1536, height: 1024 },
      seed: 0,
      num_images: 2,
    });
    expect(result.images[0].dataBase64).toBe(imageBase64);
  });
});
