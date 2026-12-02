import { afterEach, describe, expect, it } from "vitest";
import {
  applyRemoteModelCatalog,
  BUILTIN_MODEL_CATALOG,
  getModelDefinition,
  getProviderCapabilities,
  getProviderDefinition,
  resetRemoteModelCatalog,
} from "./providerCatalog";

afterEach(resetRemoteModelCatalog);

describe("2026 年 11 月模型目录", () => {
  it("内置新模型并使用已支持的接口与参考图约束", () => {
    expect(
      getModelDefinition("gemini", "gemini-nano-banana-2.1"),
    ).toMatchObject({
      adapter: "gemini-generate-content",
      capabilities: { maxReferenceImageCount: 14 },
    });
    expect(getModelDefinition("fal", "google/nano-banana-2.1").adapter).toBe(
      "fal-image",
    );
    expect(
      getModelDefinition("jimeng", "doubao-seedream-5-5-261028").capabilities,
    ).toMatchObject({ maxImageCount: 1, maxReferenceImageCount: 10 });
    expect(
      getModelDefinition("zenmux", "minimax/minimax-h3-image").adapter,
    ).toBe("zenmux-openai-images");
    expect(
      getProviderCapabilities({
        provider: "openai",
        model: "gpt-image-2.6-flare",
      }),
    ).toMatchObject({
      supportsQuality: true,
      maxImageCount: 10,
      maxReferenceImageCount: 16,
    });
  });

  it("旧远程目录不能覆盖更新的内置目录，新目录仍可删除预置", () => {
    const oldModel = getModelDefinition("gemini", "gemini-2.5-flash-image");
    const catalog = {
      schemaVersion: 1 as const,
      revision: 6,
      publishedAt: "2026-09-09T00:00:00Z",
      minClientVersion: "1.1.49",
      modelAliases: {},
      providers: {
        gemini: {
          defaultModel: oldModel.id,
          models: [
            { ...oldModel, adapter: "gemini-generate-content" as const },
          ],
        },
      },
    };
    applyRemoteModelCatalog(catalog);
    expect(getProviderDefinition("gemini").models).toHaveProperty(
      "gemini-nano-banana-2.1",
    );
    applyRemoteModelCatalog({
      ...catalog,
      revision: BUILTIN_MODEL_CATALOG.revision + 1,
    });
    expect(getProviderDefinition("gemini").models).not.toHaveProperty(
      "gemini-nano-banana-2.1",
    );
  });
});

it("下载旧目录不会回退当前目录，下载失败保留有效缓存", async () => {
  const fs = await import("node:fs/promises");
  const os = await import("node:os");
  const path = await import("node:path");
  const { createModelCatalogService } = await import(
    "../../electron/modelCatalogService"
  );
  const directory = await fs.mkdtemp(path.join(os.tmpdir(), "catalog-update-"));
  let catalog: unknown = { ...BUILTIN_MODEL_CATALOG, revision: 8 };
  const service = createModelCatalogService({
    appVersion: "1.1.63",
    cacheDirectory: directory,
    fetchCatalog: async () => new Response(JSON.stringify(catalog)),
  });
  try {
    // 1.1.61–62 的精简 revision 7 缓存不能遮住新客户端内置的三个预置。
    await fs.writeFile(
      path.join(directory, "model-catalog.v1.json"),
      JSON.stringify({
        ...BUILTIN_MODEL_CATALOG,
        revision: 7,
        minClientVersion: "1.1.61",
      }),
    );
    expect((await service.initialize()).source).toBe("builtin");
    expect((await service.refresh()).revision).toBe(8);
    catalog = { ...BUILTIN_MODEL_CATALOG, revision: 6 };
    expect((await service.refresh()).revision).toBe(8);
    catalog = { schemaVersion: 2 };
    await expect(service.refresh()).rejects.toThrow("schemaVersion");
    const cached = JSON.parse(
      await fs.readFile(
        path.join(directory, "model-catalog.1.1.63.v1.json"),
        "utf8",
      ),
    );
    expect(cached.revision).toBe(8);
    expect(service.getState().revision).toBe(8);
  } finally {
    await fs.rm(directory, { recursive: true, force: true });
  }
});

it("revision 7 清理失效目录并保留仍有效的跨服务商路由", () => {
  expect(BUILTIN_MODEL_CATALOG.revision).toBe(7);
  const counts = Object.fromEntries(
    Object.entries(BUILTIN_MODEL_CATALOG.providers).map(
      ([provider, definition]) => [provider, definition.models.length],
    ),
  );
  expect(counts).toEqual({
    gemini: 5,
    zenmux: 34,
    fal: 5,
    jimeng: 4,
    openai: 5,
    openrouter: 9,
  });
  expect(getProviderDefinition("openai").defaultModel).toBe(
    "gpt-image-2.6-flare",
  );
  expect(
    getProviderDefinition("zenmux").models["openai/gpt-image-1.5"],
  ).toBeDefined();
  expect(
    getProviderDefinition("openrouter").models[
      "google/gemini-3-pro-image-preview"
    ],
  ).toBeDefined();
  expect(
    getProviderDefinition("openrouter").models["openai/gpt-5-image"],
  ).toBeDefined();
});
