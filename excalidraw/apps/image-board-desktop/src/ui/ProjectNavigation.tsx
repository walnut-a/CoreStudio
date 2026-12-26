import { useCallback, useState } from "react";
import type { DragEvent, KeyboardEvent as ReactKeyboardEvent } from "react";

import type { ActivityCounts } from "../../kernel/roomActivity";
import type { DesktopProjectTheme } from "./uiTypes";
import { copy } from "./copy";
import {
  closeIcon,
  homeIcon,
  leftSidebarIcon,
  projectBoardIcon,
  settingsGearIcon,
} from "./CoreStudioIcons";

import "./ProjectNavigation.css";

import { ProjectCover } from "./ProjectCover";
import { ProjectActivity, tabActivity } from "./ProjectActivity";

export interface DesktopProjectTabItem {
  coverKey?: string;
  activity?: ActivityCounts;
  projectPath: string;
  name: string;
}

interface ProjectNavigationProps {
  collapsed?: boolean;
  tabs: DesktopProjectTabItem[];
  onCollapse: () => void;
  activeProjectPath: string | null;
  loadingPath?: string;
  loadingHome?: boolean;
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
  activeProjectPath,
  loadingPath,
  loadingHome,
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
  const [hint, setHint] = useState<{ path: string; top: number; left: number } | null>(null);
  const hideHint = useCallback(() => setHint(null), []);
  // The list clips overflow. A non-interactive popover can also cover the canvas.
  const showHint = useCallback((node: HTMLDivElement | null) => {
    if (!node) return;
    node.showPopover?.();
    const dismiss = (event: KeyboardEvent) => {
      if (event.key === "Escape") hideHint();
    };
    const doc = node.ownerDocument;
    doc.addEventListener("keydown", dismiss, true);
    return () => doc.removeEventListener("keydown", dismiss, true);
  }, [hideHint]);
  const canReorder = Boolean(onReorderProjects && tabs.length > 1);

  const finishDragging = () => {
    setDraggingProjectPath(null);
    setDropTarget(null);
  };

  const reorderByKeyboard = (
    event: ReactKeyboardEvent<HTMLButtonElement>,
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
    hideHint();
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

  const home = (
    <button
      type="button"
      aria-current={activeProjectPath === null ? "page" : undefined}
      aria-label={copy.projectNavigation.home}
      title={copy.projectNavigation.home}
      onClick={onShowHome}
      aria-busy={loadingHome || undefined}
    >
      {loadingHome ? <span className="project-spinner" aria-hidden="true" /> : homeIcon}
      <span>{copy.projectNavigation.home}</span>
    </button>
  );

  return (
    <nav
      className={["project-nav", collapsed ? "project-nav--collapsed" : ""]
        .filter(Boolean)
        .join(" ")}
      data-theme={theme}
      aria-label={copy.projectNavigation.label}
      aria-hidden={collapsed || undefined}
      inert={collapsed || undefined}
      onDragStartCapture={hideHint}
    >
      <div className="project-nav__cap">
        <NavigationToggle collapsed={false} onClick={onCollapse} />
      </div>
      <div className="project-nav__actions">{home}</div>
      <div
        className="project-nav__list"
        role="tablist"
        aria-label={copy.projectNavigation.openProjects}
        aria-orientation="vertical"
        onScroll={hideHint}
      >
        {tabs.map((tab) => {
          const active = tab.projectPath === activeProjectPath;
          const status = tabActivity(tab.activity);
          const revealHint = (button: HTMLButtonElement) => {
            const rect = button.getBoundingClientRect();
            setHint({ path: tab.projectPath, top: rect.top + rect.height / 2, left: rect.right + 9 });
          };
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
                aria-busy={loadingPath === tab.projectPath || undefined}
                aria-keyshortcuts={
                  canReorder ? "Alt+ArrowUp Alt+ArrowDown" : undefined
                }
                className="project-nav__tab"
                draggable={canReorder}
                aria-description={[status?.text, tab.projectPath].filter(Boolean).join(" · ")}
                onMouseEnter={(event) => revealHint(event.currentTarget)}
                onMouseLeave={hideHint}
                onFocus={(event) => revealHint(event.currentTarget)}
                onBlur={hideHint}
                onClick={() => { hideHint(); onActivateProject(tab.projectPath); }}
                onDragStart={(event) => startDragging(event, tab.projectPath)}
                onDragEnd={finishDragging}
                onKeyDown={(event) => reorderByKeyboard(event, tab.projectPath)}
              >
                {loadingPath === tab.projectPath ? (
                  <span className="project-spinner" aria-hidden="true" />
                ) : tab.coverKey ? (
                  <ProjectCover compact cacheKey={tab.coverKey} fallback={projectBoardIcon("project-nav__board-icon")} />
                ) : projectBoardIcon("project-nav__board-icon")}
                <span className="project-nav__label">{tab.name}</span>
              </button>
              {status && (
                <span className="project-nav__activity" data-state={status.state} aria-hidden="true">
                  <ProjectActivity key={status.state} state={status.state} />
                </span>
              )}
              <button
                type="button"
                className="project-nav__close"
                aria-label={copy.projectNavigation.close(tab.name)}
                title={[copy.projectNavigation.close(tab.name), status?.text].filter(Boolean).join("\n")}
                onClick={(event) => {
                  event.stopPropagation();
                  onCloseProject(tab.projectPath);
                }}
              >
                {closeIcon}
              </button>
              {!collapsed && !draggingProjectPath && hint?.path === tab.projectPath && (
                <div
                  ref={showHint}
                  role="tooltip"
                  popover="manual"
                  className="project-nav__hint"
                  style={{ left: hint.left, top: hint.top }}
                >
                  {status && <ProjectActivity state={status.state} />}
                  <div>
                    <strong>{tab.name}</strong>
                    <span>{status?.text ?? tab.projectPath}</span>
                  </div>
                </div>
              )}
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
                ? copy.projectNavigation.settingsWithUpdate(copy.applicationSettings.aboutPage.update.indicator)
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
      {leftSidebarIcon}
    </button>
  );
}
