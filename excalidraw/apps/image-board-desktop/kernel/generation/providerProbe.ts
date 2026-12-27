import type { ProviderId } from "./providerTypes";

export const ZENMUX_API_KEY_PATTERN = /^sk-(ai|ss)-v1-/i;

export const probeMessages = {
  missing: "请先填写 API Key。",
  zenmuxFormat: "密钥格式与 ZenMux 不符，请检查服务和 API Key。",
  wrongService: "这是 ZenMux 密钥，请切换到 ZenMux。",
  invalidUrl: "请使用 HTTPS 地址或本机 HTTP 地址。",
  newKey: "服务地址已更改，请重新填写 API Key。",
  authenticated: "在线鉴权通过。未实际生图，模型权限和余额仍需生图时确认。",
  unverified: "已连接，但此接口无法确认密钥是否有效。未实际生图。",
  denied: "服务拒绝访问，请检查 API Key 和接口权限。",
  limited: "请求过于频繁，请稍后再试。",
  unavailable: "服务响应异常，暂时无法确认密钥。",
  network: "连接失败或超时，请检查网络和服务地址。",
};

export type ProbeResult = {
  reachable: boolean;
  code?: keyof typeof probeMessages;
  status?: number;
  message: string;
};

type Credentials = { apiKey?: string; baseUrl?: string };
const normalize = (url?: string) => url?.trim().replace(/\/+$/, "") ?? "";

export function compatibleError(input: Credentials, stored: Credentials) {
  const base = normalize(input.baseUrl ?? stored.baseUrl);
  if (!URL.canParse(base)) return "invalidUrl";
  const url = new URL(base);
  const local = ["localhost", "127.0.0.1", "[::1]"].includes(url.hostname);
  if (
    url.username ||
    url.password ||
    url.search ||
    url.hash ||
    (url.protocol !== "https:" && !(local && url.protocol === "http:"))
  )
    return "invalidUrl";
  if (
    stored.apiKey &&
    !input.apiKey?.trim() &&
    normalize(stored.baseUrl) !== base
  )
    return "newKey";
}

function result(
  code: keyof typeof probeMessages,
  status?: number,
): ProbeResult {
  return {
    code,
    status,
    reachable: code === "authenticated",
    message: probeMessages[code],
  };
}

// 只发 GET。公开模型目录和不存在的调用记录都不能证明密钥有效。
export async function probeProvider(
  provider: ProviderId,
  input: Credentials,
  stored: Credentials,
  send: (url: string, options: RequestInit) => Promise<Response> = fetch,
): Promise<ProbeResult> {
  const key = input.apiKey?.trim() || stored.apiKey;
  if (!key) return result("missing");
  if (provider === "openai-compatible") {
    const error = compatibleError(input, stored);
    if (error) return result(error);
  }
  if (provider === "zenmux" && !ZENMUX_API_KEY_PATTERN.test(key))
    return result("zenmuxFormat");
  if (provider === "gemini" && ZENMUX_API_KEY_PATTERN.test(key))
    return result("wrongService");
  const urls: Record<ProviderId, string> = {
    gemini: "https://generativelanguage.googleapis.com/v1beta/models",
    openai: "https://api.openai.com/v1/models",
    openrouter: "https://openrouter.ai/api/v1/key",
    jimeng: "https://ark.cn-beijing.volces.com/api/v3/models",
    fal: "https://api.fal.ai/v1/models/analytics?expand=request_count&limit=1",
    zenmux:
      "https://zenmux.ai/api/v1/management/generation?id=corestudio-config-check",
    "openai-compatible": normalize(input.baseUrl ?? stored.baseUrl) + "/models",
  };
  try {
    const response = await send(urls[provider], {
      method: "GET",
      redirect: "error",
      signal: AbortSignal.timeout(8000),
      headers:
        provider === "gemini"
          ? { "x-goog-api-key": key }
          : { Authorization: (provider === "fal" ? "Key " : "Bearer ") + key },
    });
    const { status } = response;
    if (status === 400 && provider === "gemini") {
      const body = await response.json().catch(() => null);
      return result(
        body?.error?.details?.some?.(
          (item: { reason?: string }) => item?.reason === "API_KEY_INVALID",
        )
          ? "denied"
          : "unverified",
        status,
      );
    }
    if (
      !response.ok ||
      provider === "openai-compatible" ||
      provider === "zenmux"
    ) {
      await response.body?.cancel();
      if (status === 401 || status === 403) return result("denied", status);
      if (status === 429) return result("limited", status);
      return result(
        response.ok || status === 404 || status === 400
          ? "unverified"
          : "unavailable",
        status,
      );
    }
    const body = await response.json().catch(() => null);
    const verified =
      !body?.error &&
      (provider === "openrouter"
        ? typeof body?.data?.label === "string"
        : Array.isArray(
            body?.[
              provider === "gemini"
                ? "models"
                : provider === "fal"
                ? "time_series"
                : "data"
            ],
          ));
    return result(verified ? "authenticated" : "unverified", status);
  } catch {
    return result("network");
  }
}
