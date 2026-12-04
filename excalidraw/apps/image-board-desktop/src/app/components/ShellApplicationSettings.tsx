import { useEffect, useMemo, useState } from "react";

import type {
  DesktopAppInfo,
  DesktopBridgeApi,
  ProviderConfigurationSnapshot,
} from "../../shared/desktopBridgeTypes";
import type { DesktopLocalePreference } from "../../shared/desktopLocale";
import type {
  DesktopCanvasInputDevice,
  DesktopCanvasTheme,
  TrackpadZoomSpeed,
} from "../../shared/canvasInteractionSettings";
import {
  CORESTUDIO_OPEN_SOURCE_DEPENDENCIES,
  CORESTUDIO_REPOSITORY_URL,
} from "../aboutMetadata";
import { copyPlainTextToClipboard } from "../clipboardText";
import { copy } from "../copy";
import { createProviderSettingsRendererActions } from "../providerSettingsLoader";
import { applyRemoteModelCatalog } from "../../shared/providerCatalog";
import { useAppUpdate } from "../useAppUpdate";
import { AboutSettingsSection } from "./AboutSettingsSection";
import {
  ApplicationSettingsDialog,
  type ApplicationSettingsCategory,
} from "./ApplicationSettingsDialog";
import { AgentIntegrationSettings } from "./AgentIntegrationSettings";
import { GeneralSettingsSection } from "./GeneralSettingsSection";
import { ImageGenerationSettings } from "./ImageGenerationSettings";

const EMPTY_PROVIDER_CONFIGURATION: ProviderConfigurationSnapshot = {
  schemaVersion: 2,
  defaultProvider: null,
  providers: {},
};

export interface ShellApplicationSettingsProps {
  bridge: DesktopBridgeApi;
  open: boolean;
  activeCategory: ApplicationSettingsCategory;
  localePreference: DesktopLocalePreference;
  onCategoryChange: (category: ApplicationSettingsCategory) => void;
  onLocalePreferenceChange: (
    preference: DesktopLocalePreference,
  ) => Promise<void> | void;
  trackpadZoomSpeed: TrackpadZoomSpeed;
  onTrackpadZoomSpeedChange: (speed: TrackpadZoomSpeed) => Promise<void> | void;
  inputDevice?: DesktopCanvasInputDevice;
  onInputDeviceChange?: (
    device: DesktopCanvasInputDevice,
  ) => Promise<void> | void;
  theme?: DesktopCanvasTheme;
  onThemeChange?: (theme: DesktopCanvasTheme) => Promise<void> | void;
  onClose: () => void;
}

export const ShellApplicationSettings = ({
  bridge,
  open,
  activeCategory,
  localePreference,
  onCategoryChange,
  onLocalePreferenceChange,
  trackpadZoomSpeed,
  onTrackpadZoomSpeedChange,
  inputDevice = "auto",
  onInputDeviceChange,
  theme = "light",
  onThemeChange,
  onClose,
}: ShellApplicationSettingsProps) => {
  const [providerConfiguration, setProviderConfiguration] =
    useState<ProviderConfigurationSnapshot>(EMPTY_PROVIDER_CONFIGURATION);
  const [appInfo, setAppInfo] = useState<DesktopAppInfo | null>(null);
  const [savingProviders, setSavingProviders] = useState(false);
  const [dirty, setDirty] = useState(false);
  const [discardToken, setDiscardToken] = useState(0);
  const appUpdate = useAppUpdate(bridge);
  const [providerLoadError, setProviderLoadError] = useState<string | null>(
    null,
  );
  const providerSettingsActions = useMemo(
    () =>
      createProviderSettingsRendererActions({
        saveProviderSettings: bridge.saveProviderSettings,
        deleteProviderSettings: bridge.deleteProviderSettings,
        setProviderSettings: setProviderConfiguration,
        setSavingProviders,
      }),
    [bridge],
  );

  useEffect(() => {
    if (!open) {
      return;
    }
    let active = true;
    setProviderLoadError(null);
    void bridge
      .loadProviderSettings()
      .then((configuration) => {
        if (active) {
          if (configuration.modelCatalog?.catalog) {
            applyRemoteModelCatalog(configuration.modelCatalog.catalog);
          }
          setProviderConfiguration(configuration);
        }
      })
      .catch((error) => {
        if (active) {
          setProviderLoadError(
            error instanceof Error
              ? error.message
              : copy.startup.providerLoadFailed,
          );
        }
      });
    void bridge
      .loadAppInfo?.()
      .then((nextAppInfo) => {
        if (active) {
          setAppInfo(nextAppInfo);
        }
      })
      .catch(() => undefined);
    return () => {
      active = false;
    };
  }, [bridge, open]);

  useEffect(() => {
    if (!open) {
      appUpdate.resetTransientManualState();
    }
  }, [appUpdate.resetTransientManualState, open]);

  return (
    <ApplicationSettingsDialog
      open={open}
      activeCategory={activeCategory}
      dirty={dirty}
      updateAvailable={Boolean(appUpdate.availability?.hasUnreviewedUpdate)}
      onCategoryChange={onCategoryChange}
      onDiscardChanges={() => {
        setDirty(false);
        setDiscardToken((current) => current + 1);
      }}
      onClose={onClose}
      generalContent={
        <GeneralSettingsSection
          preference={localePreference}
          onPreferenceChange={(preference) => {
            void onLocalePreferenceChange(preference);
          }}
          theme={theme}
          onThemeChange={
            onThemeChange
              ? (nextTheme) => {
                  void onThemeChange(nextTheme);
                }
              : undefined
          }
          inputDevice={inputDevice}
          onInputDeviceChange={
            onInputDeviceChange
              ? (nextDevice) => {
                  void onInputDeviceChange(nextDevice);
                }
              : undefined
          }
          trackpadZoomSpeed={trackpadZoomSpeed}
          onTrackpadZoomSpeedChange={(speed) => {
            void onTrackpadZoomSpeedChange(speed);
          }}
        />
      }
      imageGenerationContent={
        <>
          {providerLoadError ? (
            <section
              className="settings-callout settings-callout--error"
              role="alert"
            >
              <strong>{copy.startup.providerLoadFailed}</strong>
              <p>{providerLoadError}</p>
            </section>
          ) : null}
          <ImageGenerationSettings
            configuration={providerConfiguration}
            saving={savingProviders}
            discardToken={discardToken}
            onSave={async (input) => {
              const result = await providerSettingsActions.saveSettings(input);
            }}
            onDelete={async (input) => {
              const result = await providerSettingsActions.deleteSettings(
                input,
              );
            }}
            onRefreshCatalog={async () => {
              if (!bridge.refreshModelCatalog) {
                throw new Error(
                  copy.applicationSettings.imageGenerationPage.catalogUpdateUnsupported,
                );
              }
              const configuration = await bridge.refreshModelCatalog();
              if (configuration.modelCatalog?.catalog) {
                applyRemoteModelCatalog(configuration.modelCatalog.catalog);
              }
              setProviderConfiguration(configuration);
            }}
            onOpenExternal={(url) => {
              void bridge.openExternal?.(url);
            }}
            onDirtyChange={setDirty}
            onComposerVisibilityChange={async (visible) => {
              if (!bridge.setGenerateComposerVisible) {
                throw new Error(
                  copy.applicationSettings.imageGenerationPage.composerVisibilitySaveFailed,
                );
              }
              const configuration = await bridge.setGenerateComposerVisible(
                visible,
              );
              setProviderConfiguration(configuration);
            }}
          />
        </>
      }
      agentIntegrationContent={
        <AgentIntegrationSettings
          open={open && activeCategory === "agent-integration"}
          inspect={() => bridge.inspectAgentIntegration!()}
          install={() => bridge.installAgentIntegration!()}
          removeAgentIntegration={() => bridge.removeAgentIntegration!()}
          copyText={copyPlainTextToClipboard}
          loadAgentIntegrationSettings={() => {
            if (!bridge.getAgentIntegrationSettings) {
              return Promise.reject(
                new Error("当前版本暂不支持读取 Agent 权限。"),
              );
            }
            return bridge.getAgentIntegrationSettings();
          }}
          setAgentImageGenerationEnabled={(enabled) => bridge.setAgentImageGenerationEnabled!(enabled)}
          loadAgentBridgeStatus={() => {
            if (!bridge.getAgentBridgeStatus) {
              return Promise.reject(
                new Error("当前版本暂不支持读取 Agent Bridge 状态。"),
              );
            }
            return bridge.getAgentBridgeStatus();
          }}
          providerConfigured={Boolean(
            providerConfiguration.defaultProvider &&
              providerConfiguration.providers[
                providerConfiguration.defaultProvider
              ]?.isConfigured &&
              providerConfiguration.providers[
                providerConfiguration.defaultProvider
              ]?.defaultModel,
          )}
          onOpenImageIntegrations={() => onCategoryChange("image-generation")}
        />
      }
      aboutContent={
        <AboutSettingsSection
          appInfo={appInfo}
          repositoryUrl={CORESTUDIO_REPOSITORY_URL}
          dependencies={CORESTUDIO_OPEN_SOURCE_DEPENDENCIES}
          updateAvailability={appUpdate.availability}
          manualUpdateState={appUpdate.manualState}
          onCheckForUpdates={() => {
            void appUpdate.checkManually();
          }}
          onOpenExternal={(url) => {
            void bridge.openExternal?.(url);
          }}
        />
      }
    />
  );
};
