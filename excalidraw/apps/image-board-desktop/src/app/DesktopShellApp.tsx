import { useCallback, useEffect, useState, type CSSProperties } from "react";

import type {
  DesktopAgentActiveProject,
  DesktopProjectBundle,
  DesktopProjectTheme,
  DesktopProjectViewsState,
  RecentProjectEntry,
} from "../shared/desktopBridgeTypes";
import type { DesktopLocalePreference } from "../shared/desktopLocale";
import type {
  DesktopCanvasInputDevice,
  DesktopCanvasTheme,
  TrackpadZoomSpeed,
} from "../shared/canvasInteractionSettings";
import { maybeGetDesktopBridge } from "./desktopBridge";
import { useAppUpdate } from "./useAppUpdate";
import { AppProjectEntryScreen } from "./components/AppProjectEntryScreen";
import type { ApplicationSettingsCategory } from "./components/ApplicationSettingsDialog";
import { DesktopButton } from "./components/DesktopButton";
import { ProjectNavigation, NavigationToggle } from "./components/ProjectNavigation";
import { PROJECT_NAVIGATION_WIDTH } from "../shared/projectNavigationLayout";
import { ShellApplicationSettings } from "./components/ShellApplicationSettings";
import type { RecentProjectsLoadStatus } from "./desktopStartupState";
import { formatProjectOpenError } from "./currentProjectState";

const EMPTY_PROJECT_VIEWS_STATE: DesktopProjectViewsState = {
  activeProjectPath: null,
  projects: [],
};

const getInitialShellTheme = (): DesktopProjectTheme =>
  typeof window !== "undefined" &&
  window.matchMedia?.("(prefers-color-scheme: dark)").matches
    ? "dark"
    : "light";

export interface DesktopShellAppProps {
  navigationCollapsed?: boolean;
  localePreference?: DesktopLocalePreference;
  onLocalePreferenceChange?: (
    preference: DesktopLocalePreference,
  ) => Promise<void> | void;
  trackpadZoomSpeed?: TrackpadZoomSpeed;
  onTrackpadZoomSpeedChange?: (
    speed: TrackpadZoomSpeed,
  ) => Promise<void> | void;
  inputDevice?: DesktopCanvasInputDevice;
  onInputDeviceChange?: (
    device: DesktopCanvasInputDevice,
  ) => Promise<void> | void;
  appTheme?: DesktopCanvasTheme;
  onAppThemeChange?: (theme: DesktopCanvasTheme) => Promise<void> | void;
}

export const DesktopShellApp = ({
  navigationCollapsed = false,
  localePreference = "system",
  onLocalePreferenceChange = () => undefined,
  trackpadZoomSpeed = "standard",
  onTrackpadZoomSpeedChange = () => undefined,
  inputDevice = "auto",
  onInputDeviceChange = () => undefined,
  appTheme,
  onAppThemeChange = () => undefined,
}: DesktopShellAppProps = {}) => {
  const bridge = maybeGetDesktopBridge();
  const appUpdate = useAppUpdate(bridge);
  const [projectViewsState, setProjectViewsState] =
    useState<DesktopProjectViewsState>(EMPTY_PROJECT_VIEWS_STATE);
  const [recentProjects, setRecentProjects] = useState<RecentProjectEntry[]>(
    [],
  );
  const [agentActiveProjects, setAgentActiveProjects] = useState<
    DesktopAgentActiveProject[]
  >([]);
  const [recentProjectsLoadStatus, setRecentProjectsLoadStatus] =
    useState<RecentProjectsLoadStatus>("loading");
  const [loadingProject, setLoadingProject] = useState(false);
  const [startupError, setStartupError] = useState<string | null>(null);
  const [projectError, setProjectError] = useState<string | null>(null);
  const [shellTheme, setShellTheme] =
    useState<DesktopProjectTheme>(getInitialShellTheme);
  const [appSettingsOpen, setAppSettingsOpen] = useState(false);
  const [appSettingsCategory, setAppSettingsCategory] =
    useState<ApplicationSettingsCategory>("general");

  const applyOpenedBundle = useCallback(
    async (bundle: DesktopProjectBundle | null) => {
      if (!bundle || !bridge?.openProjectView) {
        return;
      }
      setProjectViewsState(
        await bridge.openProjectView(
          bundle.projectPath,
          bundle.safeMode ? { safeMode: true } : undefined,
        ),
      );
      setRecentProjects(await bridge.loadRecentProjects());
      setRecentProjectsLoadStatus("loaded");
    },
    [bridge],
  );

  const runProjectAction = useCallback(
    async (action: () => Promise<DesktopProjectBundle | null>) => {
      setLoadingProject(true);
      setProjectError(null);
      try {
        await applyOpenedBundle(await action());
      } catch (error) {
        setProjectError(
          error instanceof Error ? error.message : String(error || ""),
        );
      } finally {
        setLoadingProject(false);
      }
    },
    [applyOpenedBundle],
  );

  const runProjectViewAction = useCallback(
    async (action: () => Promise<DesktopProjectViewsState> | undefined) => {
      setProjectError(null);
      try {
        const nextState = await action();
        if (nextState) {
          setProjectViewsState(nextState);
        }
      } catch (error) {
        setProjectError(
          error instanceof Error ? error.message : String(error || ""),
        );
      }
    },
    [],
  );

  const reloadRecentProjects = useCallback(async () => {
    setRecentProjectsLoadStatus("loading");
    if (!bridge) {
      setRecentProjects([]);
      setRecentProjectsLoadStatus("failed");
      return;
    }
    try {
      setRecentProjects(await bridge.loadRecentProjects());
      setRecentProjectsLoadStatus("loaded");
    } catch {
      setRecentProjects([]);
      setRecentProjectsLoadStatus("failed");
    }
  }, [bridge]);

  const openVisibleProject = useCallback(
    (projectPath: string) => {
      const existingOpenProject = projectViewsState.projects.find(
        (project) =>
          project.projectPath === projectPath && project.status === "ready",
      );
      if (existingOpenProject && bridge?.activateProjectView) {
        void runProjectViewAction(() =>
          bridge.activateProjectView?.(projectPath),
        );
        return;
      }
      if (!bridge?.openProjectView) {
        return;
      }
      setLoadingProject(true);
      setProjectError(null);
      void bridge
        .openProjectView(projectPath)
        .then(async (state) => {
          setProjectViewsState(state);
          setRecentProjects(await bridge.loadRecentProjects());
          setRecentProjectsLoadStatus("loaded");
        })
        .catch((error) => {
          setProjectError(
            error instanceof Error ? error.message : String(error || ""),
          );
        })
        .finally(() => {
          setLoadingProject(false);
        });
    },
    [bridge, projectViewsState.projects, runProjectViewAction],
  );

  useEffect(() => {
    if (!bridge?.loadProjectViewsState) {
      setStartupError("当前 CoreStudio 版本缺少项目视图能力。");
      return;
    }
    let disposed = false;
    void Promise.all([
      bridge.loadProjectViewsState(),
      bridge.loadRecentProjects(),
      bridge.loadAgentActiveProjects
        ? bridge.loadAgentActiveProjects()
        : Promise.resolve([]),
    ])
      .then(
        ([
          nextProjectViewsState,
          nextRecentProjects,
          nextAgentActiveProjects,
        ]) => {
          if (disposed) {
            return;
          }
          setProjectViewsState(nextProjectViewsState);
          setRecentProjects(nextRecentProjects);
          setAgentActiveProjects(nextAgentActiveProjects);
          setRecentProjectsLoadStatus("loaded");
        },
      )
      .catch((error) => {
        if (!disposed) {
          setRecentProjectsLoadStatus("failed");
          setStartupError(
            error instanceof Error ? error.message : String(error || ""),
          );
        }
      });
    const unsubscribeProjectViews =
      bridge.onProjectViewsState?.(setProjectViewsState);
    const unsubscribeAgentActiveProjects =
      bridge.onAgentActiveProjectsChanged?.(setAgentActiveProjects);
    const unsubscribeMenu = bridge.onMenuAction((event) => {
      if (event.action === "project-opened" && event.projectBundle) {
        void applyOpenedBundle(event.projectBundle);
      } else if (event.action === "project-open-failed") {
        setProjectError(event.errorMessage ?? "项目打开失败。");
      } else if (event.action === "app-settings") {
        setAppSettingsCategory("general");
        setAppSettingsOpen(true);
      }
    });
    bridge.notifyRendererReady?.();
    return () => {
      disposed = true;
      unsubscribeProjectViews?.();
      unsubscribeAgentActiveProjects?.();
      unsubscribeMenu();
    };
  }, [applyOpenedBundle, bridge]);

  const activeProject = projectViewsState.activeProjectPath
    ? projectViewsState.projects.find(
        (project) =>
          project.projectPath === projectViewsState.activeProjectPath,
      ) ?? null
    : null;
  const currentShellTheme = appTheme ?? activeProject?.theme ?? shellTheme;

  useEffect(() => {
    if (appTheme) {
      setShellTheme(appTheme);
    } else if (activeProject?.theme) {
      setShellTheme(activeProject.theme);
    }
  }, [activeProject?.theme, appTheme]);

  if (!bridge) {
    return (
      <div className="image-board-app" data-theme={currentShellTheme}>
        <div className="welcome-pane">
          <p role="alert">CoreStudio 桌面桥接不可用。</p>
        </div>
      </div>
    );
  }

  const setNavigationCollapsed = (collapsed: boolean) => {
    void bridge.saveNavigationCollapsed?.(collapsed).catch((error: Error) => {
      setProjectError(error.message);
    });
  };
  const navigation = (
    <ProjectNavigation
      collapsed={navigationCollapsed}
      onCollapse={() => setNavigationCollapsed(true)}
      onCreate={() => void runProjectAction(() => bridge.createProject())}
      onOpen={() => void runProjectAction(() => bridge.openProject())}
      tabs={projectViewsState.projects.map((project) => ({
        projectPath: project.projectPath,
        name: project.name,
      }))}
      activeProjectPath={projectViewsState.activeProjectPath}
      theme={currentShellTheme}
      onShowHome={() => {
        void runProjectViewAction(() => bridge.activateProjectView?.(null));
      }}
      onActivateProject={(projectPath) => {
        void runProjectViewAction(() =>
          bridge.activateProjectView?.(projectPath),
        );
      }}
      onCloseProject={(projectPath) => {
        void runProjectViewAction(() => bridge.closeProjectView?.(projectPath));
      }}
      onReorderProjects={(projectPaths) => {
        void runProjectViewAction(() =>
          bridge.reorderProjectViews?.(projectPaths),
        );
      }}
      onOpenSettings={() => {
        if (bridge.openAppSettings) {
          void bridge.openAppSettings().catch(() => {
            setAppSettingsCategory("general");
            setAppSettingsOpen(true);
          });
          return;
        }
        setAppSettingsCategory("general");
        setAppSettingsOpen(true);
      }}
      updateAvailable={Boolean(appUpdate.availability?.hasUnreviewedUpdate)}
    />
  );
  const restoreNavigationToggle = navigationCollapsed ? (
    <NavigationToggle collapsed onClick={() => setNavigationCollapsed(false)} />
  ) : null;
  const projectFailureContent =
    activeProject?.status === "crashed" ? (
      <div className="welcome-pane">
        <section
          className="welcome-pane__card welcome-pane__diagnostic"
          aria-labelledby="project-renderer-crashed-title"
        >
          <span className="welcome-pane__eyebrow">项目恢复</span>
          <h1 id="project-renderer-crashed-title">项目画布需要重新载入</h1>
          <p>
            “{activeProject.name}”的画布进程已停止。其他已打开项目不受影响。
          </p>
          <div className="welcome-pane__actions">
            <DesktopButton
              type="button"
              variant="primary"
              onClick={() => {
                void runProjectViewAction(() =>
                  bridge.recoverProjectView?.(activeProject.projectPath),
                );
              }}
            >
              重新载入{activeProject.name}
            </DesktopButton>
          </div>
        </section>
      </div>
    ) : undefined;

  const applicationSettings = (
    <ShellApplicationSettings
      bridge={bridge}
      open={appSettingsOpen}
      activeCategory={appSettingsCategory}
      localePreference={localePreference}
      onCategoryChange={setAppSettingsCategory}
      onLocalePreferenceChange={onLocalePreferenceChange}
      trackpadZoomSpeed={trackpadZoomSpeed}
      onTrackpadZoomSpeedChange={onTrackpadZoomSpeedChange}
      inputDevice={inputDevice}
      onInputDeviceChange={onInputDeviceChange}
      theme={currentShellTheme}
      onThemeChange={onAppThemeChange}
      onClose={() => setAppSettingsOpen(false)}
    />
  );

  const projectViewActive =
    Boolean(projectViewsState.activeProjectPath) &&
    activeProject?.status !== "crashed";

  return (
    <div
      className={[
        "desktop-shell",
        projectViewActive ? "desktop-shell--project-active" : "",
      ]
        .filter(Boolean)
        .join(" ")}
      style={{
        "--project-navigation-expanded-width": `${PROJECT_NAVIGATION_WIDTH}px`,
        "--project-navigation-width": `${navigationCollapsed ? 0 : PROJECT_NAVIGATION_WIDTH}px`,
      } as CSSProperties}
    >
      <AppProjectEntryScreen
        navigation={navigation}
        navigationToggle={restoreNavigationToggle}
        navigationCollapsed={navigationCollapsed}
        content={projectFailureContent}
        startupError={startupError}
        projectError={
          projectError ? formatProjectOpenError(projectError) : null
        }
        loadingProject={loadingProject}
        recentProjects={recentProjects}
        openProjectPaths={projectViewsState.projects.map(
          (project) => project.projectPath,
        )}
        agentActiveProjects={agentActiveProjects}
        recentProjectsLoadStatus={recentProjectsLoadStatus}
        onCreateProject={() => {
          void runProjectAction(() => bridge.createProject());
        }}
        onOpenProject={() => {
          void runProjectAction(() => bridge.openProject());
        }}
        onReloadRecentProjects={reloadRecentProjects}

        onOpenRecentProject={openVisibleProject}
        onOpenAgentProject={openVisibleProject}
        onEndAgentConnection={
          bridge.endAgentConnection
            ? async (actorId) => {
                setAgentActiveProjects(
                  await bridge.endAgentConnection!(actorId),
                );
              }
            : undefined
        }
        onRemoveRecentProject={async (projectPath) => {
          if (!bridge.removeRecentProject) {
            return;
          }
          setRecentProjects(await bridge.removeRecentProject(projectPath));
          setRecentProjectsLoadStatus("loaded");
        }}
        onRevealProject={(projectPath) =>
          bridge.revealProjectInFinder(projectPath)
        }
        manualProjectActionsVisible={true}
        globalDialogs={applicationSettings}
        theme={currentShellTheme}
      />
    </div>
  );
};
