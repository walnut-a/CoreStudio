import { useEffect, useState } from "react";

import type {
  AgentIntegrationCheck,
  AgentIntegrationInstallResult,
  AgentIntegrationStatus,
  DesktopAgentBridgeStatus,
  DesktopAgentIntegrationSettings,
} from "../../shared/desktopBridgeTypes";
import { copy } from "../copy";
import { useAgentIntegrationStatus } from "../useAgentIntegrationStatus";
import { DesktopButton } from "./DesktopButton";

export interface AgentIntegrationSettingsProps {
  open: boolean;
  inspect: () => Promise<AgentIntegrationStatus>;
  install: () => Promise<AgentIntegrationInstallResult>;
  removeAgentIntegration?: () => Promise<AgentIntegrationInstallResult>;
  getBoardInstruction?: () => Promise<string>;
  connected?: boolean;
  copyText: (text: string) => Promise<boolean | void>;
  loadAgentIntegrationSettings?: () => Promise<DesktopAgentIntegrationSettings>;
  setAgentImageGenerationEnabled?: (
    enabled: boolean,
  ) => Promise<DesktopAgentIntegrationSettings>;
  providerConfigured?: boolean;
  agentBridgeEnabled?: boolean;
  loadAgentBridgeStatus?: () => Promise<DesktopAgentBridgeStatus>;
  onOpenImageIntegrations?: () => void;
}

const getCheckPresentation = (
  check: AgentIntegrationCheck,
  integrationVersion: string,
) => {
  const { checkDetail, checkLabel } = copy.applicationSettings.agentPage;

  if (check.id === "cli") {
    const executablePath = check.executablePath ?? "corestudio";
    return {
      label: checkLabel.cli,
      detail:
        check.status !== "missing"
          ? checkDetail.cliReady(executablePath)
          : checkDetail.cliMissing(executablePath),
    };
  }

  if (check.id === "skill") {
    return {
      label: checkLabel.skill,
      detail:
        check.status === "ready"
          ? checkDetail.skillReady
          : checkDetail.skillMissing,
    };
  }

  const detail =
    check.status === "ready"
      ? checkDetail.compatibilityReady(
          check.installedIntegrationVersion ?? integrationVersion,
        )
      : check.status === "outdated"
      ? checkDetail.compatibilityOutdated(
          check.installedIntegrationVersion ?? checkDetail.unknownVersion,
          integrationVersion,
        )
      : check.status === "broken"
      ? checkDetail.compatibilityBroken
      : checkDetail.compatibilityMissing;

  return {
    label: checkLabel.compatibility,
    detail,
  };
};

export const AgentIntegrationSettings = ({
  open,
  inspect,
  install,
  removeAgentIntegration,
  copyText,
  connected = false,
  getBoardInstruction,
  loadAgentIntegrationSettings,
  setAgentImageGenerationEnabled,
  providerConfigured = false,
  agentBridgeEnabled = true,
  loadAgentBridgeStatus,
  onOpenImageIntegrations,
}: AgentIntegrationSettingsProps) => {
  const { status, loading, error, refresh } = useAgentIntegrationStatus({
    open,
    inspect,
  });
  const [copied, setCopied] = useState<"install" | "prompt" | "skill" | null>(
    null,
  );
  const [integrationAction, setIntegrationAction] = useState<
    "install" | "remove" | null
  >(null);
  const [integrationError, setIntegrationError] = useState<{
    action: "install" | "remove";
    message: string;
  } | null>(null);
  const [imageGenerationAllowed, setImageGenerationAllowed] = useState(false);
  const [notice, setNotice] = useState("");
  const [permissionSaving, setPermissionSaving] = useState(false);
  const [permissionError, setPermissionError] = useState<string | null>(null);
  const [bridgeEnabled, setBridgeEnabled] = useState(agentBridgeEnabled);
  const cliPath = status?.checks.find(
    (check) => check.id === "cli",
  )?.executablePath;
  const skillPath = status?.skillPath ?? "";
  const connectionInfo = cliPath
    ? JSON.stringify(
        {
          mcpServers: {
            corestudio: {
              command: cliPath,
              args: ["mcp"],
            },
          },
        },
        null,
        2,
      )
    : "";
  const labels = copy.applicationSettings.agentPage;
  const [copyError, setCopyError] = useState("");
  const copyValue = async (
    key: "prompt" | "install" | "skill",
    getValue: () => string | Promise<string>,
  ) => {
    setCopyError("");
    setCopied(null);
    try {
      const text = await getValue();
      if (!text || (await copyText(text)) === false)
        throw new Error(copy.clipboard.writeFailed);
      setCopied(key);
    } catch (error) {
      setCopyError(
        error instanceof Error ? error.message : copy.clipboard.writeFailed,
      );
    }
  };

  useEffect(() => {
    if (!open || !loadAgentIntegrationSettings) {
      return;
    }
    let active = true;
    setPermissionError(null);
    void loadAgentIntegrationSettings()
      .then((settings) => {
        if (active) {
          setImageGenerationAllowed(settings.allowImageGeneration === true);
        }
      })
      .catch((error) => {
        if (active) {
          setPermissionError(
            error instanceof Error
              ? error.message
              : copy.applicationSettings.agentPage
                  .imageGenerationPermissionSaveFailed,
          );
        }
      });
    return () => {
      active = false;
    };
  }, [loadAgentIntegrationSettings, open]);

  useEffect(() => {
    if (!open || !loadAgentBridgeStatus) {
      setBridgeEnabled(agentBridgeEnabled);
      return;
    }
    let active = true;
    void loadAgentBridgeStatus()
      .then((bridgeStatus) => {
        if (active) {
          setBridgeEnabled(bridgeStatus.enabled);
        }
      })
      .catch(() => undefined);
    return () => {
      active = false;
    };
  }, [agentBridgeEnabled, loadAgentBridgeStatus, open]);

  const installButton = status && (
    <DesktopButton
      type="button"
      size="small"
      variant={status.state === "ready" ? "default" : "primary"}
      disabled={integrationAction !== null}
      onClick={async () => {
        setIntegrationAction("install");
        setIntegrationError(null);
        setNotice("");
        try {
          const result = await install();
          if (!result.ok) {
            setIntegrationError({
              action: "install",
              message: result.details || result.error,
            });
            return;
          }
          if (result.warning) setNotice(result.warning);
          await refresh();
        } catch (nextError) {
          setIntegrationError({
            action: "install",
            message:
              nextError instanceof Error
                ? nextError.message
                : copy.applicationSettings.agentPage.installFailed,
          });
        } finally {
          setIntegrationAction(null);
        }
      }}
    >
      {integrationAction === "install"
        ? copy.applicationSettings.agentPage.installing
        : copy.applicationSettings.agentPage.installAction[status.state]}
    </DesktopButton>
  );
  return (
    <section className="settings-page settings-agent-page">
      <header className="settings-page__header">
        <div>
          <h3>{copy.applicationSettings.agentIntegration}</h3>
          <p>{copy.applicationSettings.agentPage.description}</p>
        </div>
        <DesktopButton
          type="button"
          size="small"
          disabled={loading}
          onClick={() => void refresh()}
        >
          {copy.applicationSettings.agentPage.refresh}
        </DesktopButton>
      </header>

      {loading && !status ? (
        <div className="settings-detection-loading">
          {copy.applicationSettings.agentPage.loading}
        </div>
      ) : error ? (
        <section className="settings-callout settings-callout--error">
          <strong>{copy.applicationSettings.agentPage.detectionFailed}</strong>
          <p>{error}</p>
        </section>
      ) : status ? (
        <>
          <section className="settings-install-card">
            <div>
              <span className="settings-section-label">
                {copy.applicationSettings.agentPage.installOnDevice}
              </span>
              <h4>
                {copy.applicationSettings.agentPage.stateTitle[status.state]}
              </h4>
              <p>
                {!getBoardInstruction
                  ? labels.projectNeeded
                  : connected
                  ? labels.connected
                  : labels.disconnected}
              </p>
            </div>
            {notice && <p role="status">{notice}</p>}
            {integrationError ? (
              <section className="settings-callout settings-callout--error">
                <strong>
                  {integrationError.action === "remove"
                    ? copy.applicationSettings.agentPage.removeFailed
                    : copy.applicationSettings.agentPage.installFailed}
                </strong>
                <p>{integrationError.message}</p>
              </section>
            ) : null}
            {copyError && <p role="alert">{copyError}</p>}
            {(status.state !== "ready" || getBoardInstruction) && (
              <div className="settings-install-actions">
                {status.state !== "ready" && installButton}
                {getBoardInstruction && (
                  <DesktopButton
                    type="button"
                    size="small"
                    variant={status.state === "ready" ? "primary" : "default"}
                    onClick={() =>
                      void copyValue("prompt", getBoardInstruction)
                    }
                  >
                    {copied === "prompt" ? labels.copied : labels.copyToAgent}
                  </DesktopButton>
                )}
              </div>
            )}
          </section>
          <details className="settings-advanced">
            <summary>{copy.applicationSettings.advanced}</summary>
            <div className="settings-install-actions">
              {status.state === "ready" && installButton}
              {"canRemove" in status &&
              status.canRemove &&
              removeAgentIntegration ? (
                <DesktopButton
                  type="button"
                  size="small"
                  disabled={integrationAction !== null}
                  onClick={async () => {
                    setIntegrationAction("remove");
                    setIntegrationError(null);
                    setNotice("");
                    try {
                      const result = await removeAgentIntegration();
                      if (!result.ok) {
                        setIntegrationError({
                          action: "remove",
                          message: result.details || result.error,
                        });
                        return;
                      }
                      if (result.warning) setNotice(result.warning);
                      await refresh();
                    } catch (nextError) {
                      setIntegrationError({
                        action: "remove",
                        message:
                          nextError instanceof Error
                            ? nextError.message
                            : copy.applicationSettings.agentPage.removeFailed,
                      });
                    } finally {
                      setIntegrationAction(null);
                    }
                  }}
                >
                  {integrationAction === "remove"
                    ? copy.applicationSettings.agentPage.removing
                    : copy.applicationSettings.agentPage.removeAction}
                </DesktopButton>
              ) : null}
            </div>
            {"canRemove" in status && status.canRemove ? (
              <p className="settings-inline-note">
                {copy.applicationSettings.agentPage.removeDescription}
              </p>
            ) : null}
            <div className="settings-agent-prompt">
              <span className="settings-section-label">{"MCP · stdio"}</span>
              <pre>{connectionInfo}</pre>
              <DesktopButton
                type="button"
                size="small"
                disabled={!connectionInfo}
                onClick={() => void copyValue("install", () => connectionInfo)}
              >
                {copied === "install" ? labels.copied : labels.copyMcp}
              </DesktopButton>
              <p>{skillPath}</p>
              <DesktopButton
                type="button"
                size="small"
                disabled={!skillPath}
                onClick={() => void copyValue("skill", () => skillPath)}
              >
                {copied === "skill" ? labels.copied : labels.copySkill}
              </DesktopButton>
            </div>
            <div className="settings-list-header">
              <div>
                <h4>{copy.applicationSettings.agentPage.environmentChecks}</h4>
                <p>
                  {
                    copy.applicationSettings.agentPage
                      .environmentChecksDescription
                  }
                </p>
              </div>
            </div>
            <div className="settings-check-list">
              {status.checks.map((check) => {
                const presentation = getCheckPresentation(
                  check,
                  status.integrationVersion,
                );
                return (
                  <div className="settings-check-row" key={check.id}>
                    <span
                      className={`settings-check-row__icon settings-check-row__icon--${check.status}`}
                      aria-hidden="true"
                    >
                      {check.status === "ready" ? "✓" : "!"}
                    </span>
                    <span>
                      <strong>{presentation.label}</strong>
                      <small>{presentation.detail}</small>
                      {check.id === "skill" && "skillPath" in status ? (
                        <small>{String(status.skillPath)}</small>
                      ) : null}
                    </span>
                    <em>
                      {
                        copy.applicationSettings.agentPage.checkStatus[
                          check.status
                        ]
                      }
                    </em>
                  </div>
                );
              })}
            </div>
          </details>
        </>
      ) : null}

      <section>
        <div className="settings-list-header">
          <div>
            <h4>{copy.applicationSettings.agentPage.agentPermissions}</h4>
          </div>
        </div>
        <div className="app-settings-section">
          <div className="app-settings-section__copy">
            <span>
              {
                copy.applicationSettings.agentPage
                  .imageGenerationPermissionTitle
              }
            </span>
            <p>
              {
                copy.applicationSettings.agentPage
                  .imageGenerationPermissionDescription
              }
            </p>
            {!providerConfigured ? (
              <p className="settings-inline-note">
                {
                  copy.applicationSettings.agentPage
                    .imageGenerationNotConfigured
                }{" "}
                {onOpenImageIntegrations ? (
                  <button
                    type="button"
                    className="settings-about-link"
                    onClick={onOpenImageIntegrations}
                  >
                    {copy.applicationSettings.agentPage.openImageIntegrations}
                  </button>
                ) : null}
              </p>
            ) : null}
            {!bridgeEnabled && imageGenerationAllowed ? (
              <p className="settings-inline-note">
                {
                  copy.applicationSettings.agentPage
                    .bridgeDisabledPermissionNote
                }
              </p>
            ) : null}
            {permissionError ? (
              <p className="settings-inline-error" role="alert">
                {permissionError}
              </p>
            ) : null}
          </div>
          <button
            type="button"
            role="switch"
            className="app-settings-section__switch"
            aria-label={
              copy.applicationSettings.agentPage.imageGenerationPermissionLabel
            }
            aria-checked={imageGenerationAllowed}
            disabled={permissionSaving || !setAgentImageGenerationEnabled}
            onClick={() => {
              const savePermission = setAgentImageGenerationEnabled;
              if (!savePermission) {
                return;
              }
              setPermissionSaving(true);
              setPermissionError(null);
              void savePermission(!imageGenerationAllowed)
                .then((settings) => {
                  setImageGenerationAllowed(
                    settings.allowImageGeneration === true,
                  );
                })
                .catch((error) => {
                  setPermissionError(
                    error instanceof Error
                      ? error.message
                      : copy.applicationSettings.agentPage
                          .imageGenerationPermissionSaveFailed,
                  );
                })
                .finally(() => {
                  setPermissionSaving(false);
                });
            }}
          />
        </div>
      </section>
    </section>
  );
};
