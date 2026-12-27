import React, { useEffect, useState } from "react";
import type { ProviderId } from "../../kernel/generation/providerTypes";
import type { ProviderConfigSnapshot } from "../../kernel/generation/settingsStore";

import { DesktopButton } from "../ui/DesktopButton";

export interface ProviderSettingsModalProps {
  config: ProviderConfigSnapshot | null;
  onSave: (
    provider: ProviderId,
    input: {
      apiKey?: string;
      baseUrl?: string;
      displayName?: string;
      model?: string;
      setAsDefault?: boolean;
    },
  ) => Promise<void>;
  onDelete: (provider: ProviderId) => Promise<void>;
  onClose: () => void;
}

export const ProviderSettingsModal: React.FC<ProviderSettingsModalProps> = ({
  config,
  onSave,
  onDelete,
  onClose,
}) => {
  const [selected, setSelected] = useState<ProviderId>(
    config?.defaultProvider || "gemini",
  );
  const [apiKey, setApiKey] = useState("");
  const [baseUrl, setBaseUrl] = useState("");
  const [displayName, setDisplayName] = useState("");
  const [model, setModel] = useState("");
  const [saving, setSaving] = useState(false);

  const current = config?.providers.find((p) => p.provider === selected) ?? null;

  useEffect(() => {
    if (!current) return;
    setApiKey("");
    setBaseUrl(current.baseUrl ?? "");
    setDisplayName(current.displayName ?? "");
    setModel(current.model ?? current.models[0]?.id ?? "");
  }, [current]);

  if (!config) return null;

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      await onSave(selected, {
        ...(apiKey.trim() ? { apiKey: apiKey.trim() } : {}),
        ...(selected === "openai-compatible"
          ? { baseUrl: baseUrl.trim(), displayName: displayName.trim() }
          : {}),
        model: model.trim(),
        setAsDefault: true,
      });
      setApiKey("");
    } finally {
      setSaving(false);
    }
  };

  return (
    <div
      className="v2-quicklook-backdrop"
      role="dialog"
      aria-modal="true"
      aria-label="AI 生图服务设置"
      onClick={onClose}
    >
      <div className="v2-settings-modal" onClick={(e) => e.stopPropagation()}>
        <header className="v2-settings-modal__header">
          <strong>AI 生图服务设置（兼容现有密钥配置）</strong>
          <button type="button" className="v2-icon-btn" onClick={onClose}>
            ×
          </button>
        </header>

        <div className="v2-settings-modal__body">
          <nav className="v2-settings-modal__nav">
            {config.providers.map((p) => (
              <button
                key={p.provider}
                type="button"
                className={p.provider === selected ? "is-active" : ""}
                onClick={() => setSelected(p.provider)}
              >
                <span>{p.label}</span>
                {p.hasApiKey && <span className="v2-dot-ok" title="已配置" />}
              </button>
            ))}
          </nav>

          {current && (
            <form className="v2-settings-modal__form" onSubmit={handleSave}>
              <h3>{current.label}</h3>
              <p className="v2-muted">
                {current.hasApiKey
                  ? `已保存密钥：${current.apiKeyPreview}`
                  : "尚未配置 API Key"}
                {current.lastError ? ` · 最近错误：${current.lastError}` : ""}
              </p>

              <label className="v2-field">
                <span>API Key {current.hasApiKey ? "（留空保留已存密钥）" : ""}</span>
                <input
                  type="password"
                  placeholder="sk-..."
                  value={apiKey}
                  onChange={(e) => setApiKey(e.target.value)}
                />
              </label>

              {selected === "openai-compatible" && (
                <>
                  <label className="v2-field">
                    <span>服务名称</span>
                    <input
                      type="text"
                      placeholder="例如：自建网关"
                      value={displayName}
                      onChange={(e) => setDisplayName(e.target.value)}
                    />
                  </label>
                  <label className="v2-field">
                    <span>Base URL</span>
                    <input
                      type="url"
                      placeholder="https://api.example.com/v1"
                      value={baseUrl}
                      onChange={(e) => setBaseUrl(e.target.value)}
                    />
                  </label>
                </>
              )}

              <label className="v2-field">
                <span>默认模型</span>
                {current.models.length > 0 ? (
                  <select
                    value={model}
                    onChange={(e) => setModel(e.target.value)}
                  >
                    {current.models.map((m) => (
                      <option key={m.id} value={m.id}>
                        {m.label}
                      </option>
                    ))}
                  </select>
                ) : (
                  <input
                    type="text"
                    placeholder="输入模型 ID"
                    value={model}
                    onChange={(e) => setModel(e.target.value)}
                  />
                )}
              </label>

              <div className="v2-settings-modal__footer">
                {current.hasApiKey && (
                  <DesktopButton
                    size="compact"
                    onClick={() => void onDelete(selected)}
                  >
                    清除配置
                  </DesktopButton>
                )}
                <button
                  type="submit"
                  className="v2-primary-btn"
                  disabled={saving}
                >
                  {saving ? "保存中…" : "保存并设为默认"}
                </button>
              </div>
            </form>
          )}
        </div>
      </div>
    </div>
  );
};
