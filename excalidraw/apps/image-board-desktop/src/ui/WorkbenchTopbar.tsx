import { useEffect, useRef, useState, type ReactNode } from "react";

import { copy } from "./copy";
import {
  chevronDownIcon,
  imageAssetsIcon,
  projectFolderIcon,
  agentBridgeIcon,
  copyIcon,
  exportImageIcon,
  fitImageIcon,
  gridViewIcon,
  helpIcon,
  revealProjectIcon,
  settingsGearIcon,
} from "./CoreStudioIcons";
import "./WorkbenchTopbar.css";

interface WorkbenchTopbarProps {
  projectName: string;
  onGallery?: (scope: "canvas" | "project") => void;
  navigationToggle?: ReactNode;
  onWorkspace?: (anchor: HTMLElement) => void;
  workspaceLabel?: string;
  onFit: () => void;
  onExport?: () => void;
  exportLabel?: string;
  onToggleGrid?: () => void;
  onRevealProject?: () => void;
  onShowHelp?: () => void;
  receiving?: boolean;
  onToggleReceiving?: () => void;
  onCopyForAgent?: () => void;
  onSettings: () => void;
  children?: ReactNode;
}

export function WorkbenchTopbar({
  projectName,
  onGallery,
  navigationToggle,
  onWorkspace,
  workspaceLabel,
  onFit,
  onExport,
  exportLabel = copy.menu.exportImage,
  onToggleGrid,
  onRevealProject,
  onShowHelp,
  receiving,
  onToggleReceiving,
  onCopyForAgent,
  onSettings,
  children,
}: WorkbenchTopbarProps) {
  const trigger = useRef<HTMLButtonElement>(null);
  const menu = useRef<HTMLDivElement>(null);
  const [open, setOpen] = useState(false);
  useEffect(() => {
    const el = menu.current;
    if (!open || !el) return;
    const doc = el.ownerDocument;
    const close = (e: Event) => {
      if (!el.contains(e.target as Node)) setOpen(false);
    };
    doc.addEventListener("pointerdown", close, true);
    doc.addEventListener("focusin", close);
    return () => {
      doc.removeEventListener("pointerdown", close, true);
      doc.removeEventListener("focusin", close);
    };
  }, [open]);
  const dismiss = () => {
    setOpen(false);
    trigger.current?.focus({ preventScroll: true });
  };
  const item = (icon: ReactNode, label: string, run?: () => void) =>
    run && (
      <button
        type="button"
        role="menuitem"
        onClick={() => {
          dismiss();
          run();
        }}
      >
        {icon}
        {label}
      </button>
    );
  return (
    <header className="workbench-topbar">
      <div className="workbench-topbar__left">
        {navigationToggle}
        <div
          className="workbench-menu"
          ref={menu}
          onKeyDown={(e) => {
            if (!open) return;
            if (e.key === "Escape") {
              e.preventDefault();
              e.stopPropagation();
              dismiss();
            }
            if (e.key === "ArrowDown" || e.key === "ArrowUp") {
              e.preventDefault();
              e.stopPropagation();
              const entries = Array.from(
                e.currentTarget.querySelectorAll<HTMLButtonElement>(
                  '[role="menuitem"]',
                ),
              );
              const idx = entries.indexOf(e.target as HTMLButtonElement);
              entries[
                idx < 0
                  ? e.key === "ArrowDown"
                    ? 0
                    : entries.length - 1
                  : (idx + (e.key === "ArrowDown" ? 1 : -1) + entries.length) %
                    entries.length
              ]?.focus();
            }
          }}
        >
          <button
            ref={trigger}
            type="button"
            className="workbench-topbar__menu-trigger"
            title={`${projectName} · ${copy.workbench.menu}`}
            aria-label={`${projectName} · ${copy.workbench.menu}`}
            aria-haspopup="menu"
            aria-expanded={open}
            onClick={() => setOpen(!open)}
          >
            {projectFolderIcon}
            <span className="workbench-topbar__title">{projectName}</span>
            {chevronDownIcon()}
          </button>
          {open && (
            <div role="menu" aria-label={copy.workbench.menu}>
              {onWorkspace && item(projectFolderIcon, workspaceLabel ?? copy.projectMenu.switchProject, () => onWorkspace(trigger.current!))}
              {onGallery && item(imageAssetsIcon, copy.gallery.title, () => onGallery("canvas"))}
              {item(fitImageIcon, copy.workbench.fitCanvas, onFit)}
              {item(gridViewIcon, copy.projectMenu.toggleGrid, onToggleGrid)}
              {item(exportImageIcon, exportLabel, onExport)}
              {item(revealProjectIcon, copy.projectMenu.reveal, onRevealProject)}
              {item(
                copyIcon,
                copy.applicationSettings.agentPage.copyToAgent,
                onCopyForAgent,
              )}
              {item(agentBridgeIcon, receiving ? copy.projectMenu.pause : copy.projectMenu.resume, onToggleReceiving)}
              <hr />
              {item(helpIcon, copy.projectMenu.help, onShowHelp)}
              {item(
                settingsGearIcon,
                copy.workbench.projectSettings,
                onSettings,
              )}
            </div>
          )}
        </div>
      </div>
      {children}
    </header>
  );
}
