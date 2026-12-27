import { compatibleError, probeMessages } from "./providerProbe";
import { kernelError } from "../types";
import fs from "node:fs/promises";
import path from "node:path";
import { writeBufferAtomic } from "../fsSafe";
import {
  getAspectRatioOptions,
  generationControls,
  resolvePreset,
  getDefaultModel,
  getProviderDefinition,
  getProviderModels,
  PROVIDER_IDS,
} from "./providerCatalog";
import type {
  CustomProviderModel,
  ProviderId,
  ProviderSettings,
} from "./providerTypes";

const SETTINGS_FILE_NAME = "image-board-settings.json";

interface StoredProviderEntry extends Partial<ProviderSettings> {
  model?: string;
  updatedAt?: string;
}

interface StoredConfig {
  schemaVersion: 2;
  defaultProvider: ProviderId | null;
  providers: Partial<Record<ProviderId, StoredProviderEntry>>;
}

export interface PublicProviderView {
  provider: ProviderId;
  label: string;
  hasApiKey: boolean;
  apiKeyPreview: string;
  displayName?: string;
  baseUrl?: string;
  model: string;
  customModels: CustomProviderModel[];
  lastStatus?: "success" | "error";
  lastError?: string | null;
  models: Array<{
    id: string;
    label: string;
    supportsReferenceImages: boolean;
    maxReferenceImageCount: number;
    aspectRatios: string[];
    resolutions: string[];
    maxImageCount: number;
  }>;
}

export interface ProviderConfigSnapshot {
  defaultProvider: ProviderId | null;
  providers: PublicProviderView[];
}

export interface ProviderRuntimeCredentials {
  apiKey: string;
  displayName?: string;
  baseUrl?: string;
  model: string;
  customModels: CustomProviderModel[];
}

function normalizeStoredKey(raw: string | undefined): string {
  if (!raw) return "";
  if (raw.startsWith("enc:")) return "";
  if (raw.startsWith("plain:")) return raw.slice(6).trim();
  return raw.trim();
}

function maskApiKey(key: string): string {
  if (!key) return "";
  if (key.length <= 8) return "••••";
  return `${key.slice(0, 4)}••••${key.slice(-4)}`;
}

export class ProviderSettingsStore {
  constructor(private readonly settingsDir: string) {}

  private get filePath(): string {
    return path.join(this.settingsDir, SETTINGS_FILE_NAME);
  }

  private async readConfig(): Promise<StoredConfig> {
    try {
      const raw = JSON.parse(await fs.readFile(this.filePath, "utf8")) as Partial<StoredConfig>;
      return {
        schemaVersion: 2,
        defaultProvider: raw.defaultProvider ?? null,
        providers: raw.providers && typeof raw.providers === "object" ? raw.providers : {},
      };
    } catch {
      return { schemaVersion: 2, defaultProvider: null, providers: {} };
    }
  }

  private async writeConfig(config: StoredConfig): Promise<void> {
    await fs.mkdir(this.settingsDir, { recursive: true, mode: 0o700 });
    await writeBufferAtomic(this.filePath, JSON.stringify(config, null, 2));
    await fs.chmod(this.filePath, 0o600).catch(() => {});
  }

  public async getPublicSnapshot(): Promise<ProviderConfigSnapshot> {
    const cfg = await this.readConfig();
    const providers: PublicProviderView[] = PROVIDER_IDS.map((provider) => {
      const stored = cfg.providers[provider] ?? {};
      const definition = getProviderDefinition(provider);
      const apiKey = normalizeStoredKey(stored.apiKey);
      const customModels = Array.isArray(stored.customModels)
        ? stored.customModels
        : [];
      const modelDefs = Object.values(getProviderModels(provider, customModels));
      const models = modelDefs.map((m) => ({
        id: m.id,
        label: m.label,
        supportsReferenceImages: m.capabilities.supportsReferenceImages,
        maxReferenceImageCount: m.capabilities.maxReferenceImageCount,
        aspectRatios: getAspectRatioOptions({
          provider,
          model: m.id,
          customModels,
        }).map((opt) => opt.id),
        ...generationControls({ provider, model: m.id, customModels }),
      }));
      const selectedModel =
        stored.defaultModel ||
        stored.model ||
        getDefaultModel(provider) ||
        models[0]?.id ||
        "";
      return {
        provider,
        label: definition?.label ?? provider,
        hasApiKey: apiKey.length > 0,
        apiKeyPreview: maskApiKey(apiKey),
        displayName: stored.displayName,
        baseUrl: stored.baseUrl,
        model: resolvePreset(provider, selectedModel, customModels),
        customModels,
        lastStatus:
          stored.lastStatus === "success" || stored.lastStatus === "error"
            ? stored.lastStatus
            : undefined,
        lastError: stored.lastError ?? null,
        models,
      };
    });

    const configuredDefault =
      cfg.defaultProvider &&
      providers.find((p) => p.provider === cfg.defaultProvider && p.hasApiKey)
        ? cfg.defaultProvider
        : providers.find((p) => p.hasApiKey)?.provider ?? PROVIDER_IDS[0] ?? null;

    return { defaultProvider: configuredDefault, providers };
  }

  public async getRuntimeCredentials(
    provider: ProviderId,
  ): Promise<ProviderRuntimeCredentials> {
    const cfg = await this.readConfig();
    const stored = cfg.providers[provider] ?? {};
    const customModels = Array.isArray(stored.customModels) ? stored.customModels : [];
    return {
      apiKey: normalizeStoredKey(stored.apiKey),
      displayName: stored.displayName,
      baseUrl: stored.baseUrl,
      model: resolvePreset(
        provider,
        stored.defaultModel || stored.model || getDefaultModel(provider) || "",
        customModels,
      ),
      customModels,
    };
  }

  public async saveProvider(
    provider: ProviderId,
    input: {
      apiKey?: string;
      displayName?: string;
      baseUrl?: string;
      model?: string;
      customModels?: CustomProviderModel[];
      setAsDefault?: boolean;
    },
  ): Promise<ProviderConfigSnapshot> {
    const cfg = await this.readConfig();
    const prev = cfg.providers[provider] ?? {};
    if (provider === "openai-compatible") {
      const error = compatibleError(input, prev);
      if (error) throw kernelError("BAD_REQUEST", probeMessages[error]);
    }
    const nextApiKey =
      typeof input.apiKey === "string" && input.apiKey.trim()
        ? `plain:${input.apiKey.trim()}`
        : prev.apiKey;
    const trimmedModel = input.model !== undefined ? input.model.trim() : undefined;
    cfg.providers[provider] = {
      ...prev,
      ...(nextApiKey ? { apiKey: nextApiKey } : {}),
      ...(input.displayName !== undefined ? { displayName: input.displayName.trim() } : {}),
      ...(input.baseUrl !== undefined ? { baseUrl: input.baseUrl.trim() } : {}),
      ...(trimmedModel !== undefined ? { defaultModel: trimmedModel, model: trimmedModel } : {}),
      ...(input.customModels !== undefined ? { customModels: input.customModels } : {}),
      updatedAt: new Date().toISOString(),
    };
    if (input.setAsDefault || !cfg.defaultProvider) {
      cfg.defaultProvider = provider;
    }
    await this.writeConfig(cfg);
    return this.getPublicSnapshot();
  }

  public async deleteProvider(provider: ProviderId): Promise<ProviderConfigSnapshot> {
    const cfg = await this.readConfig();
    delete cfg.providers[provider];
    if (cfg.defaultProvider === provider) {
      cfg.defaultProvider = null;
    }
    await this.writeConfig(cfg);
    return this.getPublicSnapshot();
  }

  public async updateStatus(
    provider: ProviderId,
    status: "success" | "error",
    errorMessage?: string,
  ): Promise<void> {
    const cfg = await this.readConfig();
    const prev = cfg.providers[provider] ?? {};
    cfg.providers[provider] = {
      ...prev,
      lastStatus: status,
      lastCheckedAt: new Date().toISOString(),
      lastError: status === "error" ? errorMessage ?? "Generation failed" : null,
      updatedAt: new Date().toISOString(),
    };
    await this.writeConfig(cfg).catch(() => {});
  }
}
