import { expect, test, vi } from "vitest";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { probeProvider } from "./providerProbe";
import { getDefaultModel, resolvePreset } from "./providerCatalog";
import { ProviderSettingsStore } from "./settingsStore";

test("旧预置在设置和运行时一致迁移，保留自定义模型", async () => {
  const dir = await mkdtemp(join(tmpdir(), "preset-"));
  try {
    const store = new ProviderSettingsStore(dir);
    const model = "google/gemini-3.1-flash-image-preview";
    const stable = "google/gemini-3.1-flash-image";
    const snapshot = await store.saveProvider("openrouter", { model });
    expect(getDefaultModel("openrouter")).toBe(stable);
    expect(
      snapshot.providers.find((p) => p.provider === "openrouter")?.model,
    ).toBe(stable);
    expect((await store.getRuntimeCredentials("openrouter")).model).toBe(
      stable,
    );
    expect(
      resolvePreset("openrouter", model, [
        { id: model, capabilityTemplate: "image-editing-aspect-ratio" },
      ]),
    ).toBe(model);
    expect(
      resolvePreset("openrouter", "google/gemini-3-pro-image-preview"),
    ).toBe("google/gemini-3-pro-image");
    expect(resolvePreset("openrouter", "openai/gpt-5-image")).toBe(
      "openai/gpt-5.4-image-2",
    );
    expect(resolvePreset("zenmux", "klingai/kling-v3")).toBe(
      "klingai/kling-image-4.0",
    );
    expect(resolvePreset("zenmux", "private")).toBe("private");
    await store.saveProvider("openai-compatible", {
      baseUrl: "https://one.example",
      apiKey: "secret",
    });
    await expect(
      store.saveProvider("openai-compatible", {
        baseUrl: "https://two.example",
      }),
    ).rejects.toThrow(/API Key/);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test("本地格式错误或换地址不能带着旧密钥联网", async () => {
  const send = vi.fn();
  expect(
    (await probeProvider("zenmux", {}, { apiKey: "wrong" }, send)).code,
  ).toBe("zenmuxFormat");
  expect(
    (
      await probeProvider(
        "openai-compatible",
        { baseUrl: "https://new.example" },
        { baseUrl: "https://old.example", apiKey: "secret" },
        send,
      )
    ).code,
  ).toBe("newKey");
  expect(send).not.toHaveBeenCalled();
});

test.each([
  ["gemini", "/v1beta/models", { models: [] }],
  ["openai", "/v1/models", { data: [] }],
  ["jimeng", "/api/v3/models", { data: [] }],
  ["fal", "/v1/models/analytics", { time_series: [] }],
  ["openrouter", "/api/v1/key", { data: { label: "key" } }],
] as const)("只读鉴权 %s", async (provider, path, data) => {
  const send = vi.fn(async (_url: string, _options?: RequestInit) =>
    Response.json(data),
  );
  const result = await probeProvider(provider, { apiKey: "secret" }, {}, send);
  expect(result.code).toBe("authenticated");
  const [url, opts] = send.mock.calls[0];
  expect(new URL(url).pathname).toBe(path);
  expect(url).not.toContain("secret");
  expect(opts).toMatchObject({ method: "GET", redirect: "error" });
  expect(opts?.headers).toHaveProperty(
    provider === "gemini" ? "x-goog-api-key" : "Authorization",
    provider === "gemini"
      ? "secret"
      : provider === "fal"
      ? "Key secret"
      : "Bearer secret",
  );
});

test("公开响应、错误页和不存在的记录不能证明鉴权成功，错误内容不回显", async () => {
  const send = async () => Response.json({ data: [] });
  expect(
    (
      await probeProvider(
        "openai-compatible",
        { apiKey: "secret", baseUrl: "https://host.example/v1" },
        {},
        send,
      )
    ).code,
  ).toBe("unverified");
  expect(
    (
      await probeProvider(
        "openai",
        { apiKey: "secret" },
        {},
        async () => new Response("<html>"),
      )
    ).code,
  ).toBe("unverified");
  for (const status of [403, 404, 429, 503]) {
    const result = await probeProvider(
      "zenmux",
      { apiKey: "sk-ai-v1-secret" },
      {},
      async () => new Response("secret", { status }),
    );
    expect(result.reachable).toBe(false);
    expect(JSON.stringify(result)).not.toContain("secret");
    expect(result.code).toBe(
      status === 403
        ? "denied"
        : status === 404
        ? "unverified"
        : status === 429
        ? "limited"
        : "unavailable",
    );
  }
});

test("识别 Gemini 的无效密钥错误，网络错误不泄漏凭据", async () => {
  const invalid = await probeProvider(
    "gemini",
    { apiKey: "secret" },
    {},
    async () =>
      Response.json(
        { error: { details: [{ reason: "API_KEY_INVALID" }] } },
        { status: 400 },
      ),
  );
  expect(invalid.code).toBe("denied");
  const failure = await probeProvider(
    "openrouter",
    { apiKey: "secret" },
    {},
    async () => {
      throw new Error("secret");
    },
  );
  expect(failure.code).toBe("network");
  expect(JSON.stringify(failure)).not.toContain("secret");
});
