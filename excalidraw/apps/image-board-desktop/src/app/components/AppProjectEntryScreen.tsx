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
  content?: ReactNode;
  startupError: string | null;
  projectError: string | null;
  loadingProject: boolean;
  recentProjects: RecentProjectEntry[];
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
  content,
  startupError,
  projectError,
  loadingProject,
  recentProjects,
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
  <div className="image-board-app" data-theme={theme}>
    {navigation}
    <AppErrorBanners startupError={startupError} projectError={projectError} />
    {content ?? (
      <WelcomePane
        loading={loadingProject}
        onCreateProject={onCreateProject}
        onOpenProject={onOpenProject}
        onReloadRecentProjects={onReloadRecentProjects}
        recentProjects={recentProjects}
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
