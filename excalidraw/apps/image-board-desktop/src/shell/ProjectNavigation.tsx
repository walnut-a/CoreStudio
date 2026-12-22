import React from "react";
import type { ProjectSummary } from "../client/types";
import {
  closeIcon,
  homeIcon,
  leftSidebarIcon,
  plusIcon,
  projectBoardIcon,
  projectFolderIcon,
  settingsGearIcon,
  themeDarkIcon,
  themeLightIcon,
} from "./CoreStudioIcons";

export interface ProjectNavigationProps {
  collapsed: boolean;
  isMac: boolean;
  tabs: Array<{ projectId: string; name: string; projectPath?: string }>;
  recentProjects: ProjectSummary[];
  activeProjectId: string | null;
  theme: "light" | "dark";
  onToggleCollapse: () => void;
  onSelectHome: () => void;
  onSelectTab: (projectId: string) => void;
  onCloseTab: (projectId: string) => void;
  onOpenRecent: (projectPath: string) => void;
  onOpenFolder: () => void;
  onCreateProject: () => void;
  onOpenSettings: () => void;
  onToggleTheme: () => void;
}

export const ProjectNavigation: React.FC<ProjectNavigationProps> = ({
  collapsed,
  isMac,
  tabs,
  recentProjects,
  activeProjectId,
  theme,
  onToggleCollapse,
  onSelectHome,
  onSelectTab,
  onCloseTab,
  onOpenRecent,
  onOpenFolder,
  onCreateProject,
  onOpenSettings,
  onToggleTheme,
}) => {
  const openPaths = new Set(tabs.map((t) => t.projectPath));
  const quickRecent = recentProjects
    .filter((p) => !openPaths.has(p.projectPath))
    .slice(0, 8);

  return (
    <nav
      className={`v2-proj-nav ${collapsed ? "is-collapsed" : ""} ${
        isMac ? "is-mac" : ""
      }`}
      aria-label="项目导航"
    >
      <div className="v2-proj-nav__inner">
        <div className="v2-proj-nav__cap">
          <button
            type="button"
            className="v2-icon-btn"
            title="收起项目侧栏 (⌘\\)"
            onClick={onToggleCollapse}
          >
            {leftSidebarIcon}
          </button>
        </div>

        <div className="v2-proj-nav__brand">
          <strong className="v2-proj-nav__logo">
            <span className="v2-proj-nav__logo-mark" aria-hidden="true" />
            CoreStudio
          </strong>
          <div className="v2-proj-nav__brand-actions">
            <button
              type="button"
              className="v2-icon-btn"
              title="打开项目文件夹 (⌘O)"
              onClick={onOpenFolder}
            >
              {projectFolderIcon}
            </button>
            <button
              type="button"
              className="v2-icon-btn"
              title="新建项目 (⇧⌘N)"
              onClick={onCreateProject}
            >
              {plusIcon}
            </button>
          </div>
        </div>

        <div className="v2-proj-nav__scroll">
          <button
            type="button"
            className={`v2-proj-nav__item ${
              activeProjectId === null ? "is-active" : ""
            }`}
            onClick={onSelectHome}
          >
            <span className="v2-proj-nav__icon">{homeIcon}</span>
            <span className="v2-proj-nav__label">首页</span>
          </button>

          {tabs.length > 0 && (
            <div className="v2-proj-nav__group">
              <div className="v2-proj-nav__section-label">已打开</div>
              {tabs.map((tab) => (
                <div
                  key={tab.projectId}
                  className={`v2-proj-nav__item ${
                    activeProjectId === tab.projectId ? "is-active" : ""
                  }`}
                >
                  <button
                    type="button"
                    className="v2-proj-nav__item-main"
                    onClick={() => onSelectTab(tab.projectId)}
                    title={tab.projectPath}
                  >
                    <span className="v2-proj-nav__icon">
                      {projectBoardIcon()}
                    </span>
                    <span className="v2-proj-nav__label">{tab.name}</span>
                  </button>
                  <button
                    type="button"
                    className="v2-proj-nav__item-close"
                    title="关闭项目"
                    onClick={() => onCloseTab(tab.projectId)}
                  >
                    {closeIcon}
                  </button>
                </div>
              ))}
            </div>
          )}

          {quickRecent.length > 0 && (
            <div className="v2-proj-nav__group">
              <div className="v2-proj-nav__section-label">最近项目</div>
              {quickRecent.map((proj) => (
                <button
                  key={proj.projectPath}
                  type="button"
                  className="v2-proj-nav__item v2-proj-nav__item--recent"
                  title={proj.projectPath}
                  onClick={() => onOpenRecent(proj.projectPath)}
                >
                  <span className="v2-proj-nav__icon">
                    {projectBoardIcon()}
                  </span>
                  <span className="v2-proj-nav__label">{proj.name}</span>
                </button>
              ))}
            </div>
          )}
        </div>

        <div className="v2-proj-nav__footer">
          <button
            type="button"
            className="v2-proj-nav__item"
            onClick={onOpenSettings}
          >
            <span className="v2-proj-nav__icon">{settingsGearIcon}</span>
            <span className="v2-proj-nav__label">AI 生图设置</span>
          </button>
          <button
            type="button"
            className="v2-icon-btn"
            title={theme === "dark" ? "切换浅色主题" : "切换深色主题"}
            onClick={onToggleTheme}
          >
            {theme === "dark" ? themeLightIcon : themeDarkIcon}
          </button>
        </div>
      </div>
    </nav>
  );
};
