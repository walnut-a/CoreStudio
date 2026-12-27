import { SoftwareUpdate } from "./SoftwareUpdate";
import type { AppUpdateControl } from "./useAppUpdate";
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
import { useModalFocus } from "./useModalFocus";
import { isSettingsShortcut } from "./shortcuts";
import { DesktopButton } from "./DesktopButton";
import { DesktopSelect } from "./DesktopSelect";
import {
  copy,
  DESKTOP_APP_NAME,
  getProviderLabel,
  useDesktopLocale,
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
  update?: AppUpdateControl;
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
  update,
  appVersion,
  buildId,
  onClose,
}) => {
  const ui = copy.applicationSettings;
  const [tab, setTab] = useState<SettingsTab>(initialTab);
  const navTab = tab === "favorites" ? "linked" : tab;
  const favorites = useFavoriteDirectories(navTab === "linked" ? directoryClient : undefined);
  const localeChoice = useDesktopLocale();
  const [localeError, setLocaleError] = useState<"localeFailed" | "localeTemporary">();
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

  const dialog = useModalFocus<HTMLDivElement>({ open: true, onEscape: onClose });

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
          ? ui.savedDefault(getProviderLabel(activeProviderView))
          : ui.savedProvider(getProviderLabel(activeProviderView)),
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
    { id: "general", label: ui.general, icon: settingsSlidersIcon },
    { id: "generation", label: ui.imageGeneration, icon: generateImageIcon },
    { id: "linked", label: copy.linked.settings, icon: projectFolderIcon },
    { id: "agent", label: ui.agentIntegration, icon: agentBridgeIcon },
    { id: "about", label: ui.about, icon: <LineIcon><circle cx="12" cy="12" r="9"/><path d="M12 11v5m0-9v.2"/></LineIcon> },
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
      <DesktopButton size="small" onClick={() => { setDirectoryError(""); setEnterPath(true); }}>
        {copy.linked.addByPath}
      </DesktopButton>
      <DesktopButton size="small" variant="primary" onClick={() => void link().catch(e => setDirectoryError(directoryMessage(e)))}>
        {plusIcon} {copy.linked.addDirectory}
      </DesktopButton>
    </div>
  );
  const pathForm = <DirectoryPathForm link={link} close={() => setEnterPath(false)} />;

  return (
    <div
      ref={dialog}
      data-corestudio-modal="true"
      tabIndex={-1}
      className="dialog-backdrop app-settings-backdrop"
      role="dialog"
      aria-modal="true"
      aria-label={copy.projectNavigation.settings}
      onClick={onClose}
      onKeyDown={(event) => {
        if (event.key === "Escape" || isSettingsShortcut(event)) return;
        event.stopPropagation();
      }}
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
            aria-label={ui.close}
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
                data-modal-autofocus={navTab === item.id || undefined}
                aria-selected={navTab === item.id}
                tabIndex={navTab === item.id ? 0 : -1}
                className="app-settings-nav__item"
                onClick={() => { setEnterPath(false); setDirectoryError(""); setTab(item.id); }}
              >
                {item.icon}
                <span>{item.label}</span>
                {item.id === "about" && update?.available && <span className="project-nav__update-indicator" aria-hidden="true" />}
              </button>
            ))}
          </nav>

          <div className="app-settings-content"
            {...(tab === "linked" && activeProjectName ? directoryDrop(link, setDirectoryError) : {})}
            key={tab} role="tabpanel" aria-label={navItems.find(item => item.id === navTab)?.label}>
            {tab === "general" && (
              <div className="settings-page settings-general">
                <div className="settings-page__header"><h3>{ui.general}</h3></div>
                <fieldset className="settings-themes">
                  <legend>{ui.appearance}</legend>
                  {(["light", "dark", "system"] as const).map(mode => (
                    <label key={mode} data-mode={mode}>
                      <input type="radio" name="appearance" checked={themePreference === mode}
                        onChange={() => onThemePreferenceChange(mode)} />
                      <span className="settings-theme-preview" aria-hidden="true"><i /><i /></span>
                      <span className="settings-theme-label">
                        {mode === "system" ? ui.themeSystem : mode === "light" ? ui.themeLight : ui.themeDark}
                        {themePreference === mode && checkIcon}
                      </span>
                    </label>
                  ))}
                </fieldset>

                <div className="app-settings-section app-settings-section--stacked">
                  <div className="app-settings-section__top">
                    <div className="app-settings-section__copy">
                      <span>{ui.language}</span>
                      <p>{localeError ? ui[localeError] : ui.languageDescription}</p>
                    </div>
                    <DesktopSelect
                      className="app-settings-section__select"
                      aria-label={ui.language}
                      value={localeChoice}
                      onChange={async (event) => {
                        const next = event.target.value as DesktopLocale;
                        const host = event.currentTarget.ownerDocument.defaultView;
                        setLocaleError(undefined);
                        try {
                          if (!await setActiveDesktopLocale(next)) return;
                        } catch {
                          setLocaleError("localeFailed");
                          return;
                        }
                        try {
                          host?.localStorage.setItem("corestudio:locale", next);
                        } catch {
                          setLocaleError("localeTemporary");
                        }
                      }}
                    >
                      <option value="zh-CN">{ui.languageChinese}</option>
                      <option value="en">{ui.languageEnglish}</option>
                    </DesktopSelect>
                  </div>
                </div>

                <h4 className="settings-input-heading">{ui.canvasControls}</h4>
                {onInputDeviceModeChange && (
                  <div className="app-settings-section app-settings-section--stacked">
                    <div className="app-settings-section__top">
                      <div className="app-settings-section__copy">
                        <span>{ui.inputDevice}</span>
                        <p>{ui.inputDeviceDescription}</p>
                      </div>
                      <DesktopSelect
                        className="app-settings-section__select"
                        aria-label={ui.inputDevice}
                        value={inputDeviceMode}
                        onChange={(e) =>
                          onInputDeviceModeChange(e.target.value as InputDeviceMode)
                        }
                      >
                        <option value="auto">{ui.inputDeviceAuto}</option>
                        <option value="trackpad">{ui.inputDeviceTrackpad}</option>
                        <option value="mouse">{ui.inputDeviceMouse}</option>
                      </DesktopSelect>
                    </div>
                  </div>
                )}

                <div className="app-settings-section app-settings-section--stacked">
                  <div className="app-settings-section__top">
                    <div className="app-settings-section__copy">
                      <span>{ui.trackpadZoomSpeed}</span>
                      <p>{ui.trackpadZoomSpeedDescription}</p>
                    </div>
                    <DesktopSelect
                      className="app-settings-section__select"
                      aria-label={ui.trackpadZoomSpeed}
                      value={trackpadZoomSpeed}
                      onChange={(e) =>
                        onTrackpadZoomSpeedChange(
                          e.target.value as TrackpadZoomSpeed,
                        )
                      }
                    >
                      <option value="gentle">{ui.trackpadZoomSpeedSlow} (0.65×)</option>
                      <option value="standard">{ui.trackpadZoomSpeedStandard} (1.0×)</option>
                      <option value="fast">{ui.trackpadZoomSpeedFast} (1.5×)</option>
                    </DesktopSelect>
                  </div>
                </div>
              </div>
            )}

            {tab === "generation" && (
              <div className="settings-page">
                <div className="settings-page__header">
                  <div>
                    <h3>{ui.imageGeneration}</h3>
                    <p>{ui.providerHint}</p>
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
                        <span>{getProviderLabel(p)}</span>
                        <small>{p.hasApiKey ? providerConfig?.defaultProvider === p.provider ? ui.imageGenerationPage.defaultStatus : ui.configured : copy.helpers.providerStatus.notConfigured}</small>
                      </button>
                    ))}
                  </div>

                  {activeProviderView && (
                    <div className="v2-gen-settings-form" onChange={() => { setTestResult(null); setMessage(null); }}>
                      <div className="v2-gen-settings-title">
                        <h4>{getProviderLabel(activeProviderView)}</h4>
                        {providerConfig?.defaultProvider ===
                          activeProviderView.provider && (
                          <span className="v2-default-tag">{ui.defaultProvider}</span>
                        )}
                      </div>

                      <label className="v2-field">
                        <span>
                          API Key
                          {activeProviderView.hasApiKey
                            ? ui.currentKey(activeProviderView.apiKeyPreview)
                            : ui.noKey}
                        </span>
                        <input
                          type="password"
                          placeholder={
                            activeProviderView.hasApiKey
                              ? ui.keepKey
                              : copy.providersDialog.pasteApiKey
                          }
                          value={apiKeyDraft}
                          onChange={(e) => setApiKeyDraft(e.target.value)}
                        />
                      </label>

                      {activeProviderView.provider === "openai-compatible" && (
                        <>
                          <label className="v2-field">
                            <span>{ui.providerEditor.displayName}</span>
                            <input
                              type="text"
                              value={displayName}
                              placeholder={ui.nameHint}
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
                        <span>{ui.providerEditor.defaultModel}</span>
                        <DesktopSelect
                          className="app-settings-section__select"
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
                                {cm.label || cm.id} {ui.customSuffix}
                              </option>
                            ))}
                        </DesktopSelect>
                      </label>

                      <div className="v2-field">
                        <span>{ui.customModel}</span>
                        <div className="v2-inline-add">
                          <input
                            type="text"
                            placeholder={ui.modelIdHint}
                            value={customModelInput}
                            onChange={(e) => setCustomModelInput(e.target.value)}
                            onKeyDown={(e) => {
                              if (e.key === "Enter") {
                                e.preventDefault();
                                handleAddCustomModel();
                              }
                            }}
                          />
                          <DesktopSelect
                            className="app-settings-section__select"
                            aria-label={ui.modelTemplate}
                            value={customModelTemplate}
                            onChange={(e) =>
                              setCustomModelTemplate(
                                e.target.value as CustomModelCapabilityTemplateId,
                              )
                            }
                            style={{ maxWidth: 168 }}
                          >
                            {(
                              Object.keys(CUSTOM_MODEL_CAPABILITY_TEMPLATES) as CustomModelCapabilityTemplateId[]
                            ).map((id) => (
                              <option key={id} value={id}>
                                {ui.modelCapabilities[id]}
                              </option>
                            ))}
                          </DesktopSelect>
                          <DesktopButton size="small" onClick={handleAddCustomModel}>
                            {copy.linked.add}
                          </DesktopButton>
                        </div>
                        {customModels.length > 0 && (
                          <div className="v2-custom-model-chips">
                            {customModels.map((cm) => (
                              <span key={cm.id} className="v2-custom-model-chip">
                                {cm.id}
                                <button
                                  type="button"
                                  aria-label={ui.providerEditor.removeModel(cm.label || cm.id)}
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
                          <DesktopButton size="small"
                            disabled={testing || saving}
                            onClick={() => void handleTestProvider()}
                          >
                            {testing ? ui.testing : ui.testConnection}
                          </DesktopButton>
                        )}
                        {activeProviderView.hasApiKey && (
                          <DesktopButton size="small"
                            onClick={async () => {
                              setSaving(true);
                              try {
                                await onDeleteProvider(activeProviderView.provider);
                                drafts.current.delete(activeProviderView.provider);
                                setApiKeyDraft("");
                                setTestResult(null);
                                setMessage(ui.cleared);
                              } catch { setMessage(ui.clearFailed); }
                              finally { setSaving(false); }
                            }}
                          >
                            {ui.clear}
                          </DesktopButton>
                        )}
                        <DesktopButton size="small"
                          disabled={saving}
                          onClick={() => void handleSaveProvider(false)}
                        >
                          {copy.providersDialog.save}
                        </DesktopButton>
                        <DesktopButton size="small"
                          variant="primary"
                          disabled={saving}
                          onClick={() => void handleSaveProvider(true)}
                        >
                          {ui.saveDefault}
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
                    <h3>{ui.agentIntegration}</h3>
                    <p>
                      {ui.agentHint}
                    </p>
                  </div>
                </div>

                <div className="v2-settings-group">
                  <div className="v2-settings-row">
                    <div>
                      <strong>{ui.mcpUrl}</strong>
                      <p className="v2-muted">{kernelBaseUrl}/mcp</p>
                    </div>
                    <DesktopButton size="small"
                      onClick={() =>
                        onCopyText(`${kernelBaseUrl}/mcp`, ui.mcpEndpoint)
                      }
                    >
                      {copyIcon} {ui.copyAddress}
                    </DesktopButton>
                  </div>

                  {activeBoardUrl && (
                    <div className="v2-settings-row">
                      <div>
                        <strong>{ui.boardHeading(activeProjectName)}</strong>
                        <p className="v2-muted">{ui.credentials}</p>
                      </div>
                      <DesktopButton size="small"
                        onClick={() => onCopyText(activeBoardUrl, ui.boardLink)}
                      >
                        {copyIcon} {ui.copyLink}
                      </DesktopButton>
                    </div>
                  )}
                </div>

                <div className="v2-field">
                  <div className="v2-inspector__section-head">
                    <span>{ui.mcpExample}</span>
                    <DesktopButton size="small"
                      onClick={() => onCopyText(mcpSnippet, ui.mcpJson)}
                    >
                      {copyIcon} {ui.copyJson}
                    </DesktopButton>
                  </div>
                  <details className="settings-code"><summary>{ui.viewJson}</summary>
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
                      <DesktopButton size="small" onClick={onRefreshLinked}>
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
                        <strong>{ui.localFiles}</strong>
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
                              <small>{root.status === "missing" ? ui.missingFolder : root.status === "unbound" ? ui.notLinked : root.paused ? ui.pausedScan : copy.linked.fileCount(root.fileCount)}</small>
                            </strong>
                            <p className="v2-muted" title={root.path}>{root.path || root.name}</p>
                            {root.status !== "ready" && <p className="v2-muted">{ui.restoreFolder}</p>}
                          </div>
                          <div className="settings-folder-actions">
                            {directoryClient && root.path && root.status === "ready" && (
                              <FavoriteStar path={root.path} name={root.name} favorites={favorites} />
                            )}
                            {root.path && onRevealPath && (
                              <DesktopButton size="small"
                                onClick={() => onRevealPath(root.path!)}
                              >
                                {revealProjectIcon} {ui.revealFolder}
                              </DesktopButton>
                            )}
                            {onPauseDirectory && root.status === "ready" && <DesktopButton size="small" disabled={updatingDirectory} onClick={async () => {
                              setUpdatingDirectory(true); setDirectoryError("");
                              try { await onPauseDirectory(root.id, !root.paused); }
                              catch { setDirectoryError(ui.scanFailed); }
                              finally { setUpdatingDirectory(false); }
                            }}>{root.paused ? ui.resumeScan : ui.pauseScan}</DesktopButton>}
                            <DesktopButton size="small"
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
                  <DesktopButton size="small" onClick={() => setTab("favorites")}>{getFavoriteDirectoryCopy().manageFavorites}…</DesktopButton>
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
                    <span>{ui.appVersion}</span>
                    <strong>{appVersion}</strong>
                  </div>
                  {update && <SoftwareUpdate control={update} />}
                  <div className="v2-settings-row">
                    <span>{ui.protocol}</span>
                    <strong>CoreStudio Kernel v2.0.0（HTTP + WS + MCP）</strong>
                  </div>
                  <div className="v2-settings-row">
                    <span>{ui.build}</span>
                    <strong>{buildId}</strong>
                  </div>
                  <div className="v2-settings-row">
                    <span>{ui.website}</span>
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
