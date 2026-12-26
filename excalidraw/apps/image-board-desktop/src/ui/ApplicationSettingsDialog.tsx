import { getFavoriteDirectoryCopy } from "./favoriteDirectoryCopy";
import type { KernelHttpClient } from "../client/kernelClient";
import { FavoriteSettings, FavoriteStar } from "./FavoriteDirectories";
import { useFavoriteDirectories } from "./useFavoriteDirectories";
import React, { useEffect, useRef, useState } from "react";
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
  agentBridgeIcon,
  checkIcon,
  closeIcon,
  copyIcon,
  generateImageIcon,
  LineIcon,
  settingsSlidersIcon,
  plusIcon,
  projectFolderIcon,
  refreshIcon,
  revealProjectIcon,
} from "./CoreStudioIcons";
import { DirectoryPathForm, directoryDrop, directoryMessage, type LinkDirectories } from "./DirectoryLink";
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

export type SettingsTab = "general" | "generation" | "agent" | "linked" | "favorites" | "about";
export type ThemePreference = "system" | "light" | "dark";
export type TrackpadZoomSpeed = "gentle" | "standard" | "fast";
export type InputDeviceMode = "auto" | "trackpad" | "mouse";

export interface ApplicationSettingsDialogProps {
  initialTab?: SettingsTab;
  directoryClient?: KernelHttpClient;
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
  onLinkDirectory: LinkDirectories;
  onPauseDirectory?: (id: string, paused: boolean) => Promise<void>;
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
  directoryClient,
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
  onPauseDirectory,
  onUnlinkDirectory,
  onRefreshLinked,
  onRevealPath,
  onCopyText,
  appVersion,
  buildId,
  onClose,
}) => {
  const [tab, setTab] = useState<SettingsTab>(initialTab);
  const navTab = tab === "favorites" ? "linked" : tab;
  const favorites = useFavoriteDirectories(navTab === "linked" ? directoryClient : undefined);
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
  const [updatingDirectory, setUpdatingDirectory] = useState(false);
  const [enterPath, setEnterPath] = useState(false);
  const [directoryError, setDirectoryError] = useState("");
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

  // Only retain unsaved keys in memory for the lifetime of this dialog.
  const drafts = useRef(new Map<ProviderId, {
    apiKeyDraft: string; displayName: string; baseUrl: string; model: string;
    customModels: CustomProviderModel[]; customModelInput: string; customModelTemplate: CustomModelCapabilityTemplateId;
  }>());
  const activeProviderView =
    providerConfig?.providers.find((p) => p.provider === selectedProvider) ??
    providerConfig?.providers[0] ??
    null;

  useEffect(() => {
    if (!activeProviderView) return;
    const draft = drafts.current.get(activeProviderView.provider);
    setApiKeyDraft(draft?.apiKeyDraft ?? "");
    setDisplayName(draft?.displayName ?? activeProviderView.displayName ?? "");
    setBaseUrl(draft?.baseUrl ?? activeProviderView.baseUrl ?? "");
    setModel(draft?.model ?? activeProviderView.model ?? activeProviderView.models[0]?.id ?? "");
    setCustomModels(draft?.customModels ?? activeProviderView.customModels ?? []);
    setCustomModelInput(draft?.customModelInput ?? "");
    setCustomModelTemplate(draft?.customModelTemplate ?? "image-editing-aspect-ratio");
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
      drafts.current.delete(activeProviderView.provider);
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

  const navItems: Array<{ id: SettingsTab; label: string; icon: React.ReactNode }> = [
    { id: "general", label: copy.applicationSettings.general, icon: settingsSlidersIcon },
    { id: "generation", label: "AI 生图", icon: generateImageIcon },
    { id: "linked", label: copy.linked.settings, icon: projectFolderIcon },
    { id: "agent", label: "Agent 接入", icon: agentBridgeIcon },
    { id: "about", label: "关于", icon: <LineIcon><circle cx="12" cy="12" r="9"/><path d="M12 11v5m0-9v.2"/></LineIcon> },
  ];

  const activeRoots = linked.roots.filter((r) => r.linked);
  const link: LinkDirectories = async paths => {
    setDirectoryError("");
    const ids = await onLinkDirectory(paths);
    if (ids.length) setEnterPath(false);
    return ids;
  };
  const directoryButtons = (
    <div className="settings-folder-actions">
      <DesktopButton onClick={() => { setDirectoryError(""); setEnterPath(true); }}>
        {copy.linked.addByPath}
      </DesktopButton>
      <DesktopButton variant="primary" onClick={() => void link().catch(e => setDirectoryError(directoryMessage(e)))}>
        {plusIcon} {copy.linked.addDirectory}
      </DesktopButton>
    </div>
  );
  const pathForm = <DirectoryPathForm link={link} close={() => setEnterPath(false)} />;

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
          <nav className="app-settings-nav" role="tablist" aria-orientation="vertical" onKeyDown={e => {
            if (!["ArrowDown", "ArrowUp", "Home", "End"].includes(e.key)) return;
            e.preventDefault(); e.stopPropagation();
            const index = navItems.findIndex(item => item.id === navTab);
            const next = e.key === "Home" ? 0 : e.key === "End" ? navItems.length - 1 : (index + (e.key === "ArrowDown" ? 1 : -1) + navItems.length) % navItems.length;
            setTab(navItems[next]!.id);
            e.currentTarget.querySelectorAll<HTMLButtonElement>('[role="tab"]')[next]?.focus();
          }}>
            {navItems.map((item) => (
              <button
                key={item.id}
                type="button"
                role="tab"
                aria-selected={navTab === item.id}
                tabIndex={navTab === item.id ? 0 : -1}
                className="app-settings-nav__item"
                onClick={() => { setEnterPath(false); setDirectoryError(""); setTab(item.id); }}
              >
                {item.icon}
                <span>{item.label}</span>
              </button>
            ))}
          </nav>

          <div className="app-settings-content"
            {...(tab === "linked" && activeProjectName ? directoryDrop(link, setDirectoryError) : {})}
            key={tab} role="tabpanel" aria-label={navItems.find(item => item.id === navTab)?.label}>
            {tab === "general" && (
              <div className="settings-page settings-general">
                <div className="settings-page__header"><h3>{copy.applicationSettings.general}</h3></div>
                <fieldset className="settings-themes">
                  <legend>{copy.applicationSettings.appearance}</legend>
                  {(["light", "dark", "system"] as const).map(mode => (
                    <label key={mode} data-mode={mode}>
                      <input type="radio" name="appearance" checked={themePreference === mode}
                        onChange={() => onThemePreferenceChange(mode)} />
                      <span className="settings-theme-preview" aria-hidden="true"><i /><i /></span>
                      <span className="settings-theme-label">
                        {mode === "system" ? "跟随系统" : mode === "light" ? copy.applicationSettings.themeLight : copy.applicationSettings.themeDark}
                        {themePreference === mode && checkIcon}
                      </span>
                    </label>
                  ))}
                </fieldset>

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

                <h4 className="settings-input-heading">画布操作</h4>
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
                    <p>选择生图服务和默认模型。API Key 仅保存在本机。</p>
                  </div>
                </div>

                <div className="v2-gen-settings-split">
                  <div className="v2-gen-settings-list">
                    {(providerConfig?.providers ?? []).map((p) => (
                      <button
                        key={p.provider}
                        type="button"
                        className={selectedProvider === p.provider ? "is-active" : ""}
                        disabled={saving || testing}
                        aria-pressed={selectedProvider === p.provider}
                        onClick={() => {
                          drafts.current.set(selectedProvider, { apiKeyDraft, displayName, baseUrl, model, customModels, customModelInput, customModelTemplate });
                          setSelectedProvider(p.provider);
                        }}
                      >
                        <span>{p.label}</span>
                        <small>{p.hasApiKey ? providerConfig?.defaultProvider === p.provider ? "默认" : "已配置" : "未配置"}</small>
                      </button>
                    ))}
                  </div>

                  {activeProviderView && (
                    <div className="v2-gen-settings-form" onChange={() => { setTestResult(null); setMessage(null); }}>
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
                              try {
                                await onDeleteProvider(activeProviderView.provider);
                                drafts.current.delete(activeProviderView.provider);
                                setApiKeyDraft("");
                                setTestResult(null);
                                setMessage("已清除配置");
                              } catch { setMessage("清除失败，请重试"); }
                              finally { setSaving(false); }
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
                      通过 MCP 连接本机的 Agent。使用 HTTP 地址，或复制下方的 stdio 配置。
                    </p>
                  </div>
                </div>

                <div className="v2-settings-group">
                  <div className="v2-settings-row">
                    <div>
                      <strong>本地 MCP 地址</strong>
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
                        <p className="v2-muted">链接包含访问凭据，仅分享给受信任的 Agent。</p>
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
                  <details className="settings-code"><summary>查看 JSON 配置</summary>
                    <pre className="v2-svg-code">{mcpSnippet}</pre>
                  </details>
                </div>
              </div>
            )}

            {tab === "favorites" && (
              <FavoriteSettings favorites={favorites} back={() => setTab("linked")} />
            )}
            {tab === "linked" && (
              <div className="settings-page">
                {favorites.error && <p role="alert" className="dialog-card__error">{favorites.error}</p>}
                {directoryError && <p role="alert" className="dialog-card__error">{directoryError}</p>}
                <div className="settings-page__header">
                  <div>
                    <h3>{copy.linked.settings}</h3>
                    <p>
                      {activeProjectName
                        ? copy.linked.scope
                        : copy.linked.openProject}
                    </p>
                  </div>
                  {activeProjectName && activeRoots.length > 0 && (
                    <div className="settings-folder-actions">
                      <DesktopButton onClick={onRefreshLinked}>
                        {refreshIcon} {copy.linked.rescanAll}
                      </DesktopButton>
                      {!enterPath && directoryButtons}
                    </div>
                  )}
                </div>

                {activeProjectName && enterPath && activeRoots.length > 0 && pathForm}
                {activeProjectName && (
                  <div className="v2-settings-group">
                    {activeRoots.length === 0 ? (
                      <div className="settings-folder-empty">
                        <span aria-hidden="true">{projectFolderIcon}</span>
                        <strong>在素材浏览器中查看本地文件</strong>
                        <p>{copy.linked.dropFolders}</p>
                        {enterPath ? pathForm : directoryButtons}
                      </div>
                    ) : (
                      activeRoots.map((root) => (
                        <div key={root.id} className="v2-settings-row">
                          <div className="v2-linked-settings-info">
                            <strong className="v2-linked-root__name">
                              {projectFolderIcon}
                              <span>{root.name}</span>
                              <small>{root.status === "missing" ? "找不到目录" : root.status === "unbound" ? "本机未关联" : root.paused ? "已暂停扫描" : `${root.fileCount} 个文件`}</small>
                            </strong>
                            <p className="v2-muted" title={root.path}>{root.path || root.name}</p>
                            {root.status !== "ready" && <p className="v2-muted">恢复原路径后重新扫描，或添加新的目录。</p>}
                          </div>
                          <div className="settings-folder-actions">
                            {directoryClient && root.path && root.status === "ready" && (
                              <FavoriteStar path={root.path} name={root.name} favorites={favorites} />
                            )}
                            {root.path && onRevealPath && (
                              <DesktopButton
                                onClick={() => onRevealPath(root.path!)}
                              >
                                {revealProjectIcon} 访达
                              </DesktopButton>
                            )}
                            {onPauseDirectory && root.status === "ready" && <DesktopButton disabled={updatingDirectory} onClick={async () => {
                              setUpdatingDirectory(true); setDirectoryError("");
                              try { await onPauseDirectory(root.id, !root.paused); }
                              catch { setDirectoryError("未能更新扫描状态，请重试"); }
                              finally { setUpdatingDirectory(false); }
                            }}>{root.paused ? "恢复扫描" : "暂停扫描"}</DesktopButton>}
                            <DesktopButton
                              disabled={updatingDirectory}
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
                {directoryClient && <div className="settings-folder-actions">
                  <DesktopButton onClick={() => setTab("favorites")}>{getFavoriteDirectoryCopy().manageFavorites}…</DesktopButton>
                </div>}
              </div>
            )}

            {tab === "about" && (
              <div className="settings-page">
                <div className="settings-page__header">
                  <div>
                    <h3 className="settings-brand">{DESKTOP_APP_NAME}</h3>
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
