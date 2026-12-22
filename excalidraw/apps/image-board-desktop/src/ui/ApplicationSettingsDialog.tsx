import React, { useEffect, useState } from "react";
import { CUSTOM_MODEL_CAPABILITY_TEMPLATES } from "../../kernel/generation/providerCatalog";
import type {
  CustomModelCapabilityTemplateId,
  CustomProviderModel,
  ProviderId,
} from "../../kernel/generation/providerTypes";
import type { ProviderConfigSnapshot } from "../../kernel/generation/settingsStore";
import type { LinkedDirectorySnapshot } from "../client/types";
import { CoreStudioWebsiteLink } from "./CoreStudioHelp";
import {
  closeIcon,
  copyIcon,
  plusIcon,
  projectFolderIcon,
  refreshIcon,
  revealProjectIcon,
} from "./CoreStudioIcons";
import { DesktopButton } from "./DesktopButton";
import {
  copy,
  DESKTOP_APP_NAME,
  DESKTOP_LANG_CODE,
  setActiveDesktopLocale,
} from "./copy";
import type { DesktopLocale } from "./uiTypes";
import "./ApplicationSettingsDialog.css";
import "./AgentSettings.css";

export type SettingsTab = "general" | "generation" | "agent" | "linked" | "about";
export type ThemePreference = "system" | "light" | "dark";
export type TrackpadZoomSpeed = "gentle" | "standard" | "fast";
export type InputDeviceMode = "auto" | "trackpad" | "mouse";

export const ZOOM_SPEED_MULTIPLIER: Record<TrackpadZoomSpeed, number> = {
  gentle: 0.65,
  standard: 1,
  fast: 1.5,
};

export interface ApplicationSettingsDialogProps {
  initialTab?: SettingsTab;
  themePreference: ThemePreference;
  onThemePreferenceChange: (pref: ThemePreference) => void;
  trackpadZoomSpeed: TrackpadZoomSpeed;
  onTrackpadZoomSpeedChange: (speed: TrackpadZoomSpeed) => void;
  inputDeviceMode?: InputDeviceMode;
  onInputDeviceModeChange?: (mode: InputDeviceMode) => void;
  providerConfig: ProviderConfigSnapshot | null;
  onSaveProvider: (
    provider: ProviderId,
    input: {
      apiKey?: string;
      displayName?: string;
      baseUrl?: string;
      model?: string;
      customModels?: CustomProviderModel[];
      setAsDefault?: boolean;
    },
  ) => Promise<void>;
  onDeleteProvider: (provider: ProviderId) => Promise<void>;
  onTestProvider?: (
    provider: ProviderId,
    draft?: { apiKey?: string; baseUrl?: string },
  ) => Promise<{ reachable: boolean; status?: number; message: string }>;
  kernelBaseUrl: string;
  activeProjectName?: string;
  activeBoardUrl?: string;
  linked: LinkedDirectorySnapshot;
  onLinkDirectory: () => void;
  onUnlinkDirectory: (rootId: string) => void;
  onRefreshLinked: () => void;
  onRevealPath?: (fullPath: string) => void;
  onCopyText: (text: string, label: string) => void;
  appVersion: string;
  buildId: string;
  onClose: () => void;
}

export const ApplicationSettingsDialog: React.FC<ApplicationSettingsDialogProps> = ({
  initialTab = "general",
  themePreference,
  onThemePreferenceChange,
  trackpadZoomSpeed,
  onTrackpadZoomSpeedChange,
  inputDeviceMode = "auto",
  onInputDeviceModeChange,
  providerConfig,
  onSaveProvider,
  onDeleteProvider,
  onTestProvider,
  kernelBaseUrl,
  activeProjectName,
  activeBoardUrl,
  linked,
  onLinkDirectory,
  onUnlinkDirectory,
  onRefreshLinked,
  onRevealPath,
  onCopyText,
  appVersion,
  buildId,
  onClose,
}) => {
  const [tab, setTab] = useState<SettingsTab>(initialTab);
  const [localeChoice, setLocaleChoice] = useState<DesktopLocale>(DESKTOP_LANG_CODE);
  const [localeRestartHint, setLocaleRestartHint] = useState(false);
  const [selectedProvider, setSelectedProvider] = useState<ProviderId>(
    providerConfig?.defaultProvider ?? "gemini",
  );
  const [apiKeyDraft, setApiKeyDraft] = useState("");
  const [displayName, setDisplayName] = useState("");
  const [baseUrl, setBaseUrl] = useState("");
  const [model, setModel] = useState("");
  const [customModelInput, setCustomModelInput] = useState("");
  const [customModelTemplate, setCustomModelTemplate] =
    useState<CustomModelCapabilityTemplateId>("image-editing-aspect-ratio");
  const [customModels, setCustomModels] = useState<CustomProviderModel[]>([]);
  const [saving, setSaving] = useState(false);
  const [testing, setTesting] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [testResult, setTestResult] = useState<{ ok: boolean; text: string } | null>(null);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        onClose();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [onClose]);

  const activeProviderView =
    providerConfig?.providers.find((p) => p.provider === selectedProvider) ??
    providerConfig?.providers[0] ??
    null;

  useEffect(() => {
    if (!activeProviderView) return;
    setApiKeyDraft("");
    setDisplayName(activeProviderView.displayName ?? "");
    setBaseUrl(activeProviderView.baseUrl ?? "");
    setModel(activeProviderView.model ?? activeProviderView.models[0]?.id ?? "");
    setCustomModels(activeProviderView.customModels ?? []);
    setMessage(null);
    setTestResult(null);
  }, [activeProviderView?.provider]);

  const handleTestProvider = async () => {
    if (!activeProviderView || !onTestProvider) return;
    setTesting(true);
    setTestResult(null);
    try {
      const res = await onTestProvider(activeProviderView.provider, {
        ...(apiKeyDraft.trim() ? { apiKey: apiKeyDraft.trim() } : {}),
        ...(baseUrl.trim() ? { baseUrl: baseUrl.trim() } : {}),
      });
      setTestResult({ ok: res.reachable, text: res.message });
    } catch (err) {
      setTestResult({
        ok: false,
        text: err instanceof Error ? err.message : String(err),
      });
    } finally {
      setTesting(false);
    }
  };

  const handleSaveProvider = async (setAsDefault = false) => {
    if (!activeProviderView) return;
    setSaving(true);
    setMessage(null);
    try {
      await onSaveProvider(activeProviderView.provider, {
        ...(apiKeyDraft.trim() ? { apiKey: apiKeyDraft.trim() } : {}),
        displayName,
        baseUrl,
        model,
        customModels,
        setAsDefault,
      });
      setApiKeyDraft("");
      setMessage(
        setAsDefault
          ? `已保存并设 ${activeProviderView.label} 为默认生图服务`
          : `已保存 ${activeProviderView.label} 配置`,
      );
    } catch (err) {
      setMessage(err instanceof Error ? err.message : String(err));
    } finally {
      setSaving(false);
    }
  };

  const handleAddCustomModel = () => {
    const trimmed = customModelInput.trim();
    if (!trimmed) return;
    if (customModels.some((m) => m.id === trimmed)) return;
    setCustomModels((prev) => [
      ...prev,
      {
        id: trimmed,
        label: trimmed,
        capabilityTemplate: customModelTemplate,
      },
    ]);
    setModel(trimmed);
    setCustomModelInput("");
  };

  const mcpSnippet = JSON.stringify(
    {
      mcpServers: {
        corestudio: {
          command: "corestudio",
          args: ["mcp"],
        },
      },
    },
    null,
    2,
  );

  const navItems: Array<{ id: SettingsTab; label: string }> = [
    { id: "general", label: "通用" },
    { id: "generation", label: "AI 生图" },
    { id: "agent", label: "Agent 接入" },
    { id: "linked", label: "关联目录" },
    { id: "about", label: "关于" },
  ];

  const activeRoots = linked.roots.filter((r) => r.linked);

  return (
    <div
      className="dialog-backdrop app-settings-backdrop"
      role="dialog"
      aria-modal="true"
      aria-label={copy.projectNavigation.settings}
      onClick={onClose}
    >
      <div
        className="dialog-card dialog-card--application-settings"
        onClick={(e) => e.stopPropagation()}
      >
        <header className="app-settings-header">
          <h2>{copy.projectNavigation.settings}</h2>
          <button
            type="button"
            className="v2-icon-btn"
            aria-label="关闭"
            onClick={onClose}
          >
            {closeIcon}
          </button>
        </header>

        <div className="app-settings-layout">
          <nav className="app-settings-nav" role="tablist" aria-orientation="vertical">
            {navItems.map((item) => (
              <button
                key={item.id}
                type="button"
                role="tab"
                aria-selected={tab === item.id}
                className="app-settings-nav__item"
                onClick={() => setTab(item.id)}
              >
                <span>{item.label}</span>
              </button>
            ))}
          </nav>

          <div className="app-settings-content">
            {tab === "general" && (
              <div className="settings-page">
                <div className="settings-page__header">
                  <div>
                    <h3>{copy.applicationSettings.general}</h3>
                  </div>
                </div>

                <div className="app-settings-section app-settings-section--stacked">
                  <div className="app-settings-section__top">
                    <div className="app-settings-section__copy">
                      <span>{copy.applicationSettings.appearance}</span>
                      <p>{copy.applicationSettings.appearanceDescription}</p>
                    </div>
                    <select
                      className="app-settings-section__select"
                      aria-label={copy.applicationSettings.appearance}
                      value={themePreference}
                      onChange={(e) =>
                        onThemePreferenceChange(e.target.value as ThemePreference)
                      }
                    >
                      <option value="system">跟随系统</option>
                      <option value="light">{copy.applicationSettings.themeLight}</option>
                      <option value="dark">{copy.applicationSettings.themeDark}</option>
                    </select>
                  </div>
                </div>

                <div className="app-settings-section app-settings-section--stacked">
                  <div className="app-settings-section__top">
                    <div className="app-settings-section__copy">
                      <span>{copy.applicationSettings.language}</span>
                      <p>
                        {localeRestartHint
                          ? "已保存语言偏好，刷新或重启后全部生效。"
                          : copy.applicationSettings.languageDescription}
                      </p>
                    </div>
                    <select
                      className="app-settings-section__select"
                      aria-label={copy.applicationSettings.language}
                      value={localeChoice}
                      onChange={(e) => {
                        const next = e.target.value as DesktopLocale;
                        setLocaleChoice(next);
                        setActiveDesktopLocale(next);
                        try {
                          localStorage.setItem("corestudio:locale", next);
                        } catch {
                          // ignore
                        }
                        setLocaleRestartHint(true);
                      }}
                    >
                      <option value="zh-CN">{copy.applicationSettings.languageChinese}</option>
                      <option value="en">{copy.applicationSettings.languageEnglish}</option>
                    </select>
                  </div>
                </div>

                {onInputDeviceModeChange && (
                  <div className="app-settings-section app-settings-section--stacked">
                    <div className="app-settings-section__top">
                      <div className="app-settings-section__copy">
                        <span>{copy.applicationSettings.inputDevice}</span>
                        <p>{copy.applicationSettings.inputDeviceDescription}</p>
                      </div>
                      <select
                        className="app-settings-section__select"
                        aria-label={copy.applicationSettings.inputDevice}
                        value={inputDeviceMode}
                        onChange={(e) =>
                          onInputDeviceModeChange(e.target.value as InputDeviceMode)
                        }
                      >
                        <option value="auto">{copy.applicationSettings.inputDeviceAuto}</option>
                        <option value="trackpad">{copy.applicationSettings.inputDeviceTrackpad}</option>
                        <option value="mouse">{copy.applicationSettings.inputDeviceMouse}</option>
                      </select>
                    </div>
                  </div>
                )}

                <div className="app-settings-section app-settings-section--stacked">
                  <div className="app-settings-section__top">
                    <div className="app-settings-section__copy">
                      <span>{copy.applicationSettings.trackpadZoomSpeed}</span>
                      <p>{copy.applicationSettings.trackpadZoomSpeedDescription}</p>
                    </div>
                    <select
                      className="app-settings-section__select"
                      aria-label={copy.applicationSettings.trackpadZoomSpeed}
                      value={trackpadZoomSpeed}
                      onChange={(e) =>
                        onTrackpadZoomSpeedChange(
                          e.target.value as TrackpadZoomSpeed,
                        )
                      }
                    >
                      <option value="gentle">较慢 (0.65×)</option>
                      <option value="standard">标准 (1.0×)</option>
                      <option value="fast">较快 (1.5×)</option>
                    </select>
                  </div>
                </div>
              </div>
            )}

            {tab === "generation" && (
              <div className="settings-page">
                <div className="settings-page__header">
                  <div>
                    <h3>AI 生图</h3>
                    <p>API Key 仅保存在本机 0600 权限配置文件中，绝不回传前端明文。</p>
                  </div>
                </div>

                <div className="v2-gen-settings-split">
                  <div className="v2-gen-settings-list">
                    {(providerConfig?.providers ?? []).map((p) => (
                      <button
                        key={p.provider}
                        type="button"
                        className={selectedProvider === p.provider ? "is-active" : ""}
                        onClick={() => setSelectedProvider(p.provider)}
                      >
                        <span>{p.label}</span>
                        {p.hasApiKey && <span className="v2-dot-ok" title="已配置" />}
                      </button>
                    ))}
                  </div>

                  {activeProviderView && (
                    <div className="v2-gen-settings-form">
                      <div className="v2-gen-settings-title">
                        <h4>{activeProviderView.label}</h4>
                        {providerConfig?.defaultProvider ===
                          activeProviderView.provider && (
                          <span className="v2-default-tag">默认服务</span>
                        )}
                      </div>

                      <label className="v2-field">
                        <span>
                          API Key
                          {activeProviderView.hasApiKey
                            ? `（当前已配置：${activeProviderView.apiKeyPreview}）`
                            : "（未配置）"}
                        </span>
                        <input
                          type="password"
                          placeholder={
                            activeProviderView.hasApiKey
                              ? "留空保持现有 Key，或输入新 Key 覆盖"
                              : "粘贴 API Key"
                          }
                          value={apiKeyDraft}
                          onChange={(e) => setApiKeyDraft(e.target.value)}
                        />
                      </label>

                      {activeProviderView.provider === "openai-compatible" && (
                        <>
                          <label className="v2-field">
                            <span>显示名称</span>
                            <input
                              type="text"
                              value={displayName}
                              placeholder="例如：公司内部生图网关"
                              onChange={(e) => setDisplayName(e.target.value)}
                            />
                          </label>
                          <label className="v2-field">
                            <span>Base URL</span>
                            <input
                              type="url"
                              value={baseUrl}
                              placeholder="https://api.example.com/v1"
                              onChange={(e) => setBaseUrl(e.target.value)}
                            />
                          </label>
                        </>
                      )}

                      <label className="v2-field">
                        <span>默认模型</span>
                        <select
                          value={model}
                          onChange={(e) => setModel(e.target.value)}
                        >
                          {activeProviderView.models.map((m) => (
                            <option key={m.id} value={m.id}>
                              {m.label}
                            </option>
                          ))}
                          {customModels
                            .filter(
                              (cm) =>
                                !activeProviderView.models.some((m) => m.id === cm.id),
                            )
                            .map((cm) => (
                              <option key={cm.id} value={cm.id}>
                                {cm.label || cm.id} (自定义)
                              </option>
                            ))}
                        </select>
                      </label>

                      <div className="v2-field">
                        <span>自定义模型</span>
                        <div className="v2-inline-add">
                          <input
                            type="text"
                            placeholder="模型 ID，如 gpt-image-1.5"
                            value={customModelInput}
                            onChange={(e) => setCustomModelInput(e.target.value)}
                            onKeyDown={(e) => {
                              if (e.key === "Enter") {
                                e.preventDefault();
                                handleAddCustomModel();
                              }
                            }}
                          />
                          <select
                            aria-label="自定义模型能力模板"
                            value={customModelTemplate}
                            onChange={(e) =>
                              setCustomModelTemplate(
                                e.target.value as CustomModelCapabilityTemplateId,
                              )
                            }
                            style={{ maxWidth: 168 }}
                          >
                            {(
                              Object.entries(CUSTOM_MODEL_CAPABILITY_TEMPLATES) as Array<
                                [
                                  CustomModelCapabilityTemplateId,
                                  { label: string; description: string },
                                ]
                              >
                            ).map(([id, tpl]) => (
                              <option key={id} value={id}>
                                {tpl.label}
                              </option>
                            ))}
                          </select>
                          <DesktopButton onClick={handleAddCustomModel}>
                            添加
                          </DesktopButton>
                        </div>
                        {customModels.length > 0 && (
                          <div className="v2-custom-model-chips">
                            {customModels.map((cm) => (
                              <span key={cm.id} className="v2-custom-model-chip">
                                {cm.id}
                                <button
                                  type="button"
                                  onClick={() =>
                                    setCustomModels((prev) =>
                                      prev.filter((x) => x.id !== cm.id),
                                    )
                                  }
                                >
                                  ×
                                </button>
                              </span>
                            ))}
                          </div>
                        )}
                      </div>

                      {testResult && (
                        <div
                          className={
                            testResult.ok
                              ? "dialog-card__notice"
                              : "dialog-card__error"
                          }
                        >
                          {testResult.text}
                        </div>
                      )}
                      {message && <div className="dialog-card__notice">{message}</div>}

                      <div className="v2-settings-modal__footer">
                        {onTestProvider && (
                          <DesktopButton
                            disabled={testing || saving}
                            onClick={() => void handleTestProvider()}
                          >
                            {testing ? "测试中…" : "测试连接"}
                          </DesktopButton>
                        )}
                        {activeProviderView.hasApiKey && (
                          <DesktopButton
                            onClick={async () => {
                              setSaving(true);
                              await onDeleteProvider(activeProviderView.provider);
                              setMessage("已清除配置");
                              setSaving(false);
                            }}
                          >
                            清除配置
                          </DesktopButton>
                        )}
                        <DesktopButton
                          disabled={saving}
                          onClick={() => void handleSaveProvider(false)}
                        >
                          保存
                        </DesktopButton>
                        <DesktopButton
                          variant="primary"
                          disabled={saving}
                          onClick={() => void handleSaveProvider(true)}
                        >
                          保存并设为默认
                        </DesktopButton>
                      </div>
                    </div>
                  )}
                </div>
              </div>
            )}

            {tab === "agent" && (
              <div className="settings-page">
                <div className="settings-page__header">
                  <div>
                    <h3>Agent 接入</h3>
                    <p>
                      CoreStudio v2 内置纯 MCP 协议（支持 stdio <code>corestudio mcp</code> 与 Streamable HTTP <code>/mcp</code>），无需额外桥接脚本。
                    </p>
                  </div>
                </div>

                <div className="v2-settings-group">
                  <div className="v2-settings-row">
                    <div>
                      <strong>本地 Kernel MCP 端点</strong>
                      <p className="v2-muted">{kernelBaseUrl}/mcp</p>
                    </div>
                    <DesktopButton
                      onClick={() =>
                        onCopyText(`${kernelBaseUrl}/mcp`, "MCP 端点地址")
                      }
                    >
                      {copyIcon} 复制地址
                    </DesktopButton>
                  </div>

                  {activeBoardUrl && (
                    <div className="v2-settings-row">
                      <div>
                        <strong>当前项目内嵌画布链接（{activeProjectName}）</strong>
                        <p className="v2-muted">{activeBoardUrl}</p>
                      </div>
                      <DesktopButton
                        onClick={() => onCopyText(activeBoardUrl, "内嵌画布链接")}
                      >
                        {copyIcon} 复制链接
                      </DesktopButton>
                    </div>
                  )}
                </div>

                <div className="v2-field">
                  <div className="v2-inspector__section-head">
                    <span>MCP 客户端配置示例（Claude Desktop / Codex / Cursor）</span>
                    <button
                      type="button"
                      className="v2-link-btn"
                      onClick={() => onCopyText(mcpSnippet, "MCP JSON 配置")}
                    >
                      复制 JSON
                    </button>
                  </div>
                  <pre className="v2-svg-code">{mcpSnippet}</pre>
                </div>
              </div>
            )}

            {tab === "linked" && (
              <div className="settings-page">
                <div className="settings-page__header">
                  <div>
                    <h3>{copy.linked.settings}</h3>
                    <p>
                      {activeProjectName
                        ? copy.linked.scope(activeProjectName)
                        : copy.linked.openProject}
                    </p>
                  </div>
                  {activeProjectName && (
                    <div style={{ display: "flex", gap: 8 }}>
                      <DesktopButton onClick={onRefreshLinked}>
                        {refreshIcon} {copy.linked.rescanAll}
                      </DesktopButton>
                      <DesktopButton variant="primary" onClick={onLinkDirectory}>
                        {plusIcon} {copy.linked.addDirectory}
                      </DesktopButton>
                    </div>
                  )}
                </div>

                {activeProjectName && (
                  <div className="v2-settings-group">
                    {activeRoots.length === 0 ? (
                      <p className="v2-muted">
                        当前项目尚未关联本地目录。点击右上角「添加文件夹」，或直接将文件夹拖入右侧素材面板。
                      </p>
                    ) : (
                      activeRoots.map((root) => (
                        <div key={root.id} className="v2-settings-row">
                          <div className="v2-linked-settings-info">
                            <strong className="v2-linked-root__name">
                              {projectFolderIcon}
                              <span>
                                {root.name}（{root.fileCount} 个文件）
                              </span>
                            </strong>
                            <p className="v2-muted">{root.path || root.name}</p>
                          </div>
                          <div style={{ display: "flex", gap: 6 }}>
                            {root.path && onRevealPath && (
                              <DesktopButton
                                onClick={() => onRevealPath(root.path!)}
                              >
                                {revealProjectIcon} 访达
                              </DesktopButton>
                            )}
                            <DesktopButton
                              onClick={() => onUnlinkDirectory(root.id)}
                            >
                              {copy.linked.remove}
                            </DesktopButton>
                          </div>
                        </div>
                      ))
                    )}
                  </div>
                )}
              </div>
            )}

            {tab === "about" && (
              <div className="settings-page">
                <div className="settings-page__header">
                  <div>
                    <h3>{DESKTOP_APP_NAME}</h3>
                    <p>统一本地内核 · 原生二进制流画布 · 桌面与 Agent 内嵌同构工作台</p>
                  </div>
                </div>
                <div className="v2-settings-group">
                  <div className="v2-settings-row">
                    <span>客户端版本</span>
                    <strong>{appVersion}</strong>
                  </div>
                  <div className="v2-settings-row">
                    <span>内核协议</span>
                    <strong>CoreStudio Kernel v2.0.0（HTTP + WS + MCP）</strong>
                  </div>
                  <div className="v2-settings-row">
                    <span>构建标识</span>
                    <strong>{buildId}</strong>
                  </div>
                  <div className="v2-settings-row">
                    <span>官方网站</span>
                    <CoreStudioWebsiteLink />
                  </div>
                </div>
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
