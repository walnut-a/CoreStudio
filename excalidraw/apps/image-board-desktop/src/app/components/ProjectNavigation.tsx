import { useState } from "react";
import type { DragEvent, KeyboardEvent } from "react";

import type { DesktopProjectTheme } from "../../shared/desktopBridgeTypes";
import { copy } from "../copy";
import {
  closeIcon,
  homeIcon,
  projectFolderIcon,
  settingsGearIcon,
  LineIcon,
} from "./CoreStudioIcons";

import "./ProjectNavigation.css";

export interface DesktopProjectTabItem {
  projectPath: string;
  name: string;
}

interface ProjectNavigationProps {
  collapsed?: boolean;
  tabs: DesktopProjectTabItem[];
  onCollapse: () => void;
  onCreate: () => void;
  onOpen: () => void;
  activeProjectPath: string | null;
  theme?: DesktopProjectTheme;
  onShowHome: () => void;
  onActivateProject: (projectPath: string) => void;
  onCloseProject: (projectPath: string) => void;
  onReorderProjects?: (projectPaths: string[]) => void;
  onOpenSettings?: () => void;
  updateAvailable?: boolean;
}

type ProjectTabDropPosition = "before" | "after";

const buildReorderedProjectPaths = (
  tabs: DesktopProjectTabItem[],
  draggedProjectPath: string,
  targetProjectPath: string,
  position: ProjectTabDropPosition,
) => {
  const remainingProjectPaths = tabs
    .map((tab) => tab.projectPath)
    .filter((projectPath) => projectPath !== draggedProjectPath);
  const targetIndex = remainingProjectPaths.indexOf(targetProjectPath);
  if (targetIndex < 0) {
    return tabs.map((tab) => tab.projectPath);
  }
  remainingProjectPaths.splice(
    targetIndex + (position === "after" ? 1 : 0),
    0,
    draggedProjectPath,
  );
  return remainingProjectPaths;
};

export const ProjectNavigation = ({
  collapsed = false,
  tabs,
  onCollapse,
  onCreate,
  onOpen,
  activeProjectPath,
  theme = "light",
  onShowHome,
  onActivateProject,
  onCloseProject,
  onReorderProjects,
  onOpenSettings,
  updateAvailable = false,
}: ProjectNavigationProps) => {
  const [draggingProjectPath, setDraggingProjectPath] = useState<string | null>(
    null,
  );
  const [dropTarget, setDropTarget] = useState<{
    projectPath: string;
    position: ProjectTabDropPosition;
  } | null>(null);
  const canReorder = Boolean(onReorderProjects && tabs.length > 1);

  const finishDragging = () => {
    setDraggingProjectPath(null);
    setDropTarget(null);
  };

  const reorderByKeyboard = (
    event: KeyboardEvent<HTMLButtonElement>,
    projectPath: string,
  ) => {
    const previous = event.key === "ArrowUp" || event.key === "ArrowLeft";
    const next = event.key === "ArrowDown" || event.key === "ArrowRight";
    if (!canReorder || !event.altKey || (!previous && !next)) {
      return;
    }
    const currentIndex = tabs.findIndex(
      (tab) => tab.projectPath === projectPath,
    );
    const nextIndex = currentIndex + (previous ? -1 : 1);
    if (currentIndex < 0 || nextIndex < 0 || nextIndex >= tabs.length) {
      return;
    }
    event.preventDefault();
    const projectPaths = tabs.map((tab) => tab.projectPath);
    [projectPaths[currentIndex], projectPaths[nextIndex]] = [
      projectPaths[nextIndex],
      projectPaths[currentIndex],
    ];
    onReorderProjects?.(projectPaths);
  };

  const startDragging = (
    event: DragEvent<HTMLButtonElement>,
    projectPath: string,
  ) => {
    if (!canReorder) {
      event.preventDefault();
      return;
    }
    event.dataTransfer.setData("text/plain", projectPath);
    setDraggingProjectPath(projectPath);
    setDropTarget(null);
  };

  const updateDropTarget = (
    event: DragEvent<HTMLDivElement>,
    projectPath: string,
  ) => {
    if (!draggingProjectPath || draggingProjectPath === projectPath) {
      return;
    }
    event.preventDefault();
    const bounds = event.currentTarget.getBoundingClientRect();
    setDropTarget({
      projectPath,
      position:
        event.clientY < bounds.top + bounds.height / 2 ? "before" : "after",
    });
  };

  const dropProjectTab = (
    event: DragEvent<HTMLDivElement>,
    projectPath: string,
  ) => {
    event.preventDefault();
    if (
      draggingProjectPath &&
      draggingProjectPath !== projectPath &&
      dropTarget?.projectPath === projectPath
    ) {
      onReorderProjects?.(
        buildReorderedProjectPaths(
          tabs,
          draggingProjectPath,
          projectPath,
          dropTarget.position,
        ),
      );
    }
    finishDragging();
  };

  return (
    <nav
      className={[
        "project-nav",
        collapsed ? "project-nav--collapsed" : "",
      ]
        .filter(Boolean)
        .join(" ")}
      data-theme={theme}
      aria-label={copy.projectNavigation.label}
      aria-hidden={collapsed || undefined}
      inert={collapsed || undefined}
    >
      <div className="project-nav__cap">
        <NavigationToggle collapsed={false} onClick={onCollapse} />
      </div>
      <div className="project-nav__actions">
        <button
          type="button"
          aria-current={activeProjectPath === null ? "page" : undefined}
          onClick={onShowHome}
        >
          {homeIcon}
          {copy.projectNavigation.home}
        </button>
        <button type="button" onClick={onCreate}>
          <LineIcon>
            <path d="M12 5v14M5 12h14" />
          </LineIcon>
          {copy.menu.newProject}
        </button>
        <button type="button" onClick={onOpen}>
          {projectFolderIcon}
          {copy.menu.openProject}
        </button>
      </div>
      {tabs.length > 0 && (
        <h2 className="project-nav__heading">
          {copy.projectNavigation.openProjects}
        </h2>
      )}
      <div
        className="project-nav__list"
        role="tablist"
        aria-label={copy.projectNavigation.openProjects}
        aria-orientation="vertical"
      >
        {tabs.map((tab) => {
          const active = tab.projectPath === activeProjectPath;
          const dragging = tab.projectPath === draggingProjectPath;
          const dropPosition =
            dropTarget?.projectPath === tab.projectPath
              ? dropTarget.position
              : null;
          return (
            <div
              className={[
                "project-nav__tab-shell",
                active ? "project-nav__tab-shell--active" : "",
                dragging ? "project-nav__tab-shell--dragging" : "",
                dropPosition
                  ? `project-nav__tab-shell--drop-${dropPosition}`
                  : "",
              ]
                .filter(Boolean)
                .join(" ")}
              key={tab.projectPath}
              onDragOver={(event) => updateDropTarget(event, tab.projectPath)}
              onDrop={(event) => dropProjectTab(event, tab.projectPath)}
            >
              <button
                type="button"
                role="tab"
                aria-selected={active}
                aria-keyshortcuts={
                  canReorder ? "Alt+ArrowUp Alt+ArrowDown" : undefined
                }
                className="project-nav__tab"
                draggable={canReorder}
                title={tab.name}
                onClick={() => onActivateProject(tab.projectPath)}
                onDragStart={(event) => startDragging(event, tab.projectPath)}
                onDragEnd={finishDragging}
                onKeyDown={(event) => reorderByKeyboard(event, tab.projectPath)}
              >
                <LineIcon className="project-nav__board-icon">
                  <rect x="3.5" y="4" width="17" height="16" rx="3" />
                  <path d="M7.5 8h4v7h-4zM15 8h2M15 11h2" />
                </LineIcon>
                <span className="project-nav__label">{tab.name}</span>
              </button>
              <button
                type="button"
                className="project-nav__close"
                aria-label={copy.projectNavigation.close(tab.name)}
                title={copy.projectNavigation.close(tab.name)}
                onClick={(event) => {
                  event.stopPropagation();
                  onCloseProject(tab.projectPath);
                }}
              >
                {closeIcon}
              </button>
            </div>
          );
        })}
      </div>
      {onOpenSettings && (
        <div className="project-nav__footer">
          <button
            type="button"
            className="project-nav__settings"
            onClick={onOpenSettings}
            aria-label={
              updateAvailable
                ? `${copy.projectNavigation.settings}，${copy.applicationSettings.aboutPage.update.indicator}`
                : copy.projectNavigation.settings
            }
          >
            {settingsGearIcon}
            <span>{copy.projectNavigation.settings}</span>
            {updateAvailable ? (
              <span
                className="project-nav__update-indicator"
                aria-hidden="true"
              />
            ) : null}
          </button>
        </div>
      )}
    </nav>
  );
};

export function NavigationToggle({
  collapsed,
  onClick,
}: {
  collapsed: boolean;
  onClick: () => void;
}) {
  const label = collapsed
    ? copy.projectNavigation.expand
    : copy.projectNavigation.collapse;
  return (
    <button
      type="button"
      className={
        collapsed
          ? "project-nav-toggle project-nav-toggle--restore"
          : "project-nav-toggle"
      }
      title={label}
      aria-label={label}
      aria-expanded={!collapsed}
      onClick={onClick}
    >
      <LineIcon>
        <rect x="3.5" y="4.5" width="17" height="15" rx="2" />
        <path d="M9 5v14" />
        <path d="M5 6h3v12H5z" fill="currentColor" opacity=".22" stroke="none" />
      </LineIcon>
    </button>
  );
}
