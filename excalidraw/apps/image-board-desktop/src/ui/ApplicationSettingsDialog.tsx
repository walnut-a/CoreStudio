import { SoftwareUpdate } from "./SoftwareUpdate";
import type { AppUpdateControl } from "./useAppUpdate";
import { getFavoriteDirectoryCopy } from "./favoriteDirectoryCopy";
import type { KernelHttpClient } from "../client/kernelClient";
import { FavoriteSettings, FavoriteStar } from "./FavoriteDirectories";
import { useFavoriteDirectories } from "./useFavoriteDirectories";
import React, { useState } from "react";
import { GenerationSettings } from "./GenerationSettings";
import type {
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
  ) => Promise<import("../../kernel/generation/providerProbe").ProbeResult>;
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
  const [updatingDirectory, setUpdatingDirectory] = useState(false);
  const [enterPath, setEnterPath] = useState(false);
  const [directoryError, setDirectoryError] = useState("");
  const dialog = useModalFocus<HTMLDivElement>({ open: true, onEscape: onClose });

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
              <GenerationSettings
                providerConfig={providerConfig}
                onSaveProvider={onSaveProvider}
                onDeleteProvider={onDeleteProvider}
                onTestProvider={onTestProvider}
              />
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
