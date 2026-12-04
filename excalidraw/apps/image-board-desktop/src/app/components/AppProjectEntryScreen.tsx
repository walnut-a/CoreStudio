import type { ReactNode } from "react";

import type {
  DesktopAgentActiveProject,
  DesktopProjectTheme,
  RecentProjectEntry,
} from "../../shared/desktopBridgeTypes";
import { AppErrorBanners } from "./AppErrorBanners";
import { WelcomePane } from "./WelcomePane";
import type { RecentProjectsLoadStatus } from "../desktopStartupState";

interface AppProjectEntryScreenProps {
  navigation?: ReactNode;
  navigationToggle?: ReactNode;
  navigationCollapsed?: boolean;
  content?: ReactNode;
  startupError: string | null;
  projectError: string | null;
  loadingProject: boolean;
  recentProjects: RecentProjectEntry[];
  openProjectPaths?: string[];
  agentActiveProjects?: DesktopAgentActiveProject[];
  recentProjectsLoadStatus: RecentProjectsLoadStatus;

  onCreateProject: () => void;
  onOpenProject: () => void;
  onReloadRecentProjects?: () => void | Promise<void>;

  onOpenRecentProject: (projectPath: string) => void;
  onEndAgentConnection?: (actorId: string) => Promise<void>;
  onOpenAgentProject?: (projectPath: string) => void;
  onRemoveRecentProject: (projectPath: string) => void | Promise<void>;
  onRevealProject: (projectPath: string) => void | Promise<void>;
  manualProjectActionsVisible: boolean;
  globalDialogs: ReactNode;
  theme?: DesktopProjectTheme;
}

export const AppProjectEntryScreen = ({
  navigation,
  navigationToggle,
  navigationCollapsed = false,
  content,
  startupError,
  projectError,
  loadingProject,
  recentProjects,
  openProjectPaths,
  agentActiveProjects = [],
  recentProjectsLoadStatus,

  onCreateProject,
  onOpenProject,
  onReloadRecentProjects,

  onOpenRecentProject,
  onEndAgentConnection,
  onOpenAgentProject,
  onRemoveRecentProject,
  onRevealProject,
  manualProjectActionsVisible,
  globalDialogs,
  theme = "light",
}: AppProjectEntryScreenProps) => (
  <div
    className={[
      "image-board-app",
      "image-board-app--home",
      navigationCollapsed ? "image-board-app--nav-collapsed" : "",
    ]
      .filter(Boolean)
      .join(" ")}
    data-theme={theme}
  >
    {navigation}
    {content ? navigationToggle : null}
    <AppErrorBanners startupError={startupError} projectError={projectError} />
    {content ?? (
      <WelcomePane
        navigationToggle={navigationToggle}
        loading={loadingProject}
        onCreateProject={onCreateProject}
        onOpenProject={onOpenProject}
        onReloadRecentProjects={onReloadRecentProjects}
        recentProjects={recentProjects}
        openProjectPaths={openProjectPaths}
        agentActiveProjects={agentActiveProjects}
        recentProjectsLoadStatus={recentProjectsLoadStatus}
        onOpenRecentProject={onOpenRecentProject}
        onEndAgentConnection={onEndAgentConnection}
        onOpenAgentProject={onOpenAgentProject}
        onRemoveRecentProject={onRemoveRecentProject}
        onRevealProject={onRevealProject}
        manualProjectActionsVisible={manualProjectActionsVisible}
      />
    )}
    {globalDialogs}
  </div>
);
