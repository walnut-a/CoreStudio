import type { ReactNode, Ref } from "react";

import { copy } from "../copy";
import { menuIcon, rightDockIcon, settingsSlidersIcon } from "./CoreStudioIcons";

import "./WorkbenchTopbar.css";

interface WorkbenchTopbarProps {
  projectName: string;
  navigationToggle?: ReactNode;
  browsing: boolean;
  canBrowse: boolean;
  onModeChange: (browsing: boolean) => void;
  inspectorOpen: boolean;
  onToggleInspector: () => void;
  contentOpen: boolean;
  onToggleContent: () => void;
  onOpenMenu: () => void;
  menuButtonRef?: Ref<HTMLButtonElement>;
  contentButtonRef?: Ref<HTMLButtonElement>;
}

export const WorkbenchTopbar = ({
  projectName,
  navigationToggle,
  browsing,
  canBrowse,
  onModeChange,
  inspectorOpen,
  onToggleInspector,
  contentOpen,
  onToggleContent,
  onOpenMenu,
  menuButtonRef,
  contentButtonRef,
}: WorkbenchTopbarProps) => (
  <header className="workbench-topbar">
    <div className="workbench-topbar__left">
      {navigationToggle}
      {!browsing && (
        <button
          type="button"
          className="workbench-topbar__icon-button canvas-inspector-trigger"
          title={copy.inspector.sidebarTitle}
          aria-label={copy.inspector.sidebarTitle}
          aria-pressed={inspectorOpen}
          aria-expanded={inspectorOpen}
          onClick={onToggleInspector}
        >
          {settingsSlidersIcon}
        </button>
      )}
      <span className="workbench-topbar__title" title={projectName}>
        {projectName}
      </span>
      {!browsing && (
        <button
          ref={menuButtonRef}
          type="button"
          className="workbench-topbar__icon-button workbench-topbar__menu-trigger"
          data-prevent-outside-click="true"
          title={copy.workbench.menu}
          aria-label={copy.workbench.menu}
          onClick={onOpenMenu}
        >
          {menuIcon}
        </button>
      )}
    </div>

    <div className="workbench-topbar__center">
      <div
        className="workbench-topbar__mode-tabs"
        role="tablist"
        aria-label={copy.workbench.viewMode}
      >
        <button
          type="button"
          role="tab"
          aria-selected={!browsing}
          onClick={() => onModeChange(false)}
        >
          {copy.workbench.canvas}
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={browsing}
          disabled={!canBrowse}
          onClick={() => onModeChange(true)}
        >
          {copy.workbench.grid}
        </button>
      </div>
    </div>

    <div className="workbench-topbar__right">
      {!browsing && (
        <button
          ref={contentButtonRef}
          type="button"
          className="workbench-topbar__icon-button workbench-topbar__content-trigger"
          title={copy.workbench.assets}
          aria-label={copy.workbench.assets}
          aria-pressed={contentOpen}
          aria-expanded={contentOpen}
          onClick={onToggleContent}
        >
          {rightDockIcon}
        </button>
      )}
    </div>
  </header>
);
