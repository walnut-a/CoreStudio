import type { ReactNode, Ref } from "react";

import { copy } from "../copy";
import {
  browsePreviousIcon,
  menuIcon,
  rightDockIcon,
  settingsSlidersIcon,
} from "./CoreStudioIcons";

import { WorkspaceTools } from "./Workspace";
import "./WorkbenchTopbar.css";

interface WorkbenchTopbarProps {
  projectName: string;
  navigationToggle?: ReactNode;
  browsing: boolean;
  onBackToCanvas?: () => void;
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
  onBackToCanvas,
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
      {browsing ? (
        <>
          {onBackToCanvas && (
            <>
              <button
                type="button"
                className="workbench-topbar__back-button"
                onClick={onBackToCanvas}
              >
                {browsePreviousIcon}
                <span>{copy.browse.backToCanvas}</span>
              </button>
              <span className="workbench-topbar__divider" aria-hidden="true" />
            </>
          )}
          <span className="workbench-topbar__title" title={projectName}>
            {projectName}
          </span>
        </>
      ) : (
        <>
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
          <span className="workbench-topbar__title" title={projectName}>
            {projectName}
          </span>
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
        </>
      )}
    </div>

    <div className="workbench-topbar__right">
      <WorkspaceTools />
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
    </div>
  </header>
);
