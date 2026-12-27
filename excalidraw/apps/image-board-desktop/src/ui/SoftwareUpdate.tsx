import React from "react";
import { copy, DESKTOP_LANG_CODE, formatFileSize } from "./copy";
import { DesktopButton } from "./DesktopButton";
import type { AppUpdateControl } from "./useAppUpdate";

export function SoftwareUpdate({ control }: { control: AppUpdateControl }) {
  const ui = copy.applicationSettings.aboutPage.update;
  const { phase, summary, version, minimum, size, progress, error } =
    control.state;
  const busy = ["checking", "downloading", "verifying", "installing"].includes(
    phase,
  );
  const action =
    phase === "available"
      ? "download"
      : phase === "ready"
      ? "install"
      : "check";
  const labels = {
    checking: ui.checking,
    downloading: progress + "%",
    verifying: ui.verifying,
    installing: ui.installing,
    ready: ui.restart,
    available: ui.download,
    idle: ui.check,
    current: ui.check,
    incompatible: ui.check,
  };
  const message = error
    ? {
        check: ui.failureTitle,
        download: ui.downloadFailed,
        install: ui.installFailed,
        save: ui.saveFailed,
      }[error]
    : phase === "incompatible"
    ? ui.incompatibleDescription(minimum!)
    : phase === "current"
    ? ui.upToDate
    : phase === "ready"
    ? ui.ready
    : !version
    ? ui.description
    : undefined;
  return (
    <div className="v2-settings-row settings-update">
      <div aria-live="polite">
        <strong>{version ? "CoreStudio " + version : ui.title}</strong>
        {size && <span> · {formatFileSize(size)}</span>}
        {message && <p>{message}</p>}
        {summary && (
          <ul>
            {summary[DESKTOP_LANG_CODE].map((line, i) => (
              <li key={i}>{line}</li>
            ))}
          </ul>
        )}
        {phase === "downloading" && (
          <progress max={100} value={progress} aria-label={ui.download} />
        )}
      </div>
      <DesktopButton
        size="small"
        variant={action === "check" ? "default" : "primary"}
        disabled={busy}
        onClick={() => void control.run(action)}
      >
        {labels[phase]}
      </DesktopButton>
    </div>
  );
}
