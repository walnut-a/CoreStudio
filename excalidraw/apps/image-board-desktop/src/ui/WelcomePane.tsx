import { useMemo, useRef, useState, type ReactNode } from "react";

import { copy, DESKTOP_LANG_CODE } from "./copy";
import type {
  DesktopAgentActiveProject,
  RecentProjectEntry,
  RecentProjectsLoadStatus,
} from "./uiTypes";
import { DesktopButton } from "./DesktopButton";
import {
  LineIcon,
  plusIcon,
  projectFolderIcon,
  trashProjectIcon,
  revealProjectIcon,
} from "./CoreStudioIcons";
import { useModalFocus } from "./useModalFocus";
import "./WelcomePane.css";

interface WelcomePaneProps {
  navigationToggle?: ReactNode;
  loading: boolean;
  loadingPath?: string;
  creating?: boolean;
  onWorkspace?: (anchor: HTMLElement) => void;
  onCreateProject: () => void;
  onOpenProject: () => void;
  onReloadRecentProjects?: () => void | Promise<void>;
  recentProjects?: RecentProjectEntry[];
  covers?: ReadonlyMap<string, ReactNode>;
  openProjectPaths?: string[];
  agentActiveProjects?: DesktopAgentActiveProject[];
  recentProjectsLoadStatus?: RecentProjectsLoadStatus;
  onOpenRecentProject?: (projectPath: string) => void;
  onEndAgentConnection?: (actorId: string) => Promise<void>;
  onOpenAgentProject?: (projectPath: string) => void;
  onCopyPath?: (path: string) => void;
  onRemoveRecentProject?: (projectPath: string) => void | Promise<void>;
  onRevealProject?: (projectPath: string) => void | Promise<void>;
  manualProjectActionsVisible?: boolean;
}

const PROJECT_TONES = [
  "indigo",
  "blue",
  "teal",
  "sage",
  "amber",
  "plum",
] as const;

const getProjectTone = (seed: string) => {
  let hash = 0;
  for (let i = 0; i < seed.length; i += 1) {
    hash = (hash * 31 + seed.charCodeAt(i)) >>> 0;
  }
  return PROJECT_TONES[hash % PROJECT_TONES.length];
};

const getProjectMonogram = (name: string) => {
  const trimmed = name.trim();
  const match = trimmed.match(/[\p{L}\p{N}]/u);
  if (!match) {
    return "C";
  }
  return match[0].toUpperCase();
};

const formatDisplayPath = (projectPath: string) => {
  const homeShortened = projectPath.replace(
    /^\/(?:Users|home)\/[^/]+\//,
    "~/",
  );
  if (homeShortened !== projectPath) {
    return homeShortened;
  }
  const macTempShortened = projectPath.replace(
    /^\/private\/var\/folders\/[^/]+\/[^/]+\/T\//,
    "tmp/",
  );
  if (macTempShortened !== projectPath) {
    return macTempShortened;
  }
  return projectPath.replace(/^\/private\/tmp\//, "/tmp/");
};

const formatRelativeOpenedAt = (isoDate: string) => {
  const date = new Date(isoDate);
  if (Number.isNaN(date.getTime())) {
    return "";
  }
  const now = new Date();
  const diffMs = now.getTime() - date.getTime();
  if (diffMs >= 0 && diffMs < 60_000) {
    return copy.welcome.justNow;
  }
  if (diffMs >= 0 && diffMs < 60 * 60_000) {
    return copy.welcome.minutesAgo(Math.max(1, Math.floor(diffMs / 60_000)));
  }
  const startOfToday = new Date(
    now.getFullYear(),
    now.getMonth(),
    now.getDate(),
  );
  const startOfDate = new Date(
    date.getFullYear(),
    date.getMonth(),
    date.getDate(),
  );
  const dayDiff = Math.round(
    (startOfToday.getTime() - startOfDate.getTime()) / 86_400_000,
  );
  if (dayDiff === 0) {
    const time = date.toLocaleTimeString(DESKTOP_LANG_CODE, {
      hour: "2-digit",
      minute: "2-digit",
      hour12: false,
    });
    return copy.welcome.todayAt(time);
  }
  if (dayDiff === 1) {
    return copy.welcome.yesterday;
  }
  if (date.getFullYear() === now.getFullYear()) {
    return date.toLocaleDateString(DESKTOP_LANG_CODE, {
      month: "short",
      day: "numeric",
    });
  }
  return date.toLocaleDateString(DESKTOP_LANG_CODE, {
    year: "numeric",
    month: "numeric",
    day: "numeric",
  });
};

export const WelcomePane = ({
  navigationToggle,
  loading,
  loadingPath,
  creating,
  onWorkspace,
  onCreateProject,
  onOpenProject,
  onReloadRecentProjects,
  recentProjects = [],
  openProjectPaths = [],
  agentActiveProjects = [],
  recentProjectsLoadStatus = "loaded",
  onOpenRecentProject,
  onEndAgentConnection,
  onOpenAgentProject,
  onRemoveRecentProject,
  onCopyPath,
  onRevealProject,
  covers,
  manualProjectActionsVisible = true,
}: WelcomePaneProps) => {
  const [endingActor, setEndingActor] = useState<string | null>(null);
  const [endError, setEndError] = useState<string | null>(null);
  const [searchQuery, setSearchQuery] = useState("");
  const searchRef = useRef<HTMLInputElement>(null);
  const clearSearch = () => {
    setSearchQuery("");
    searchRef.current?.focus();
  };
  const endConnection = async (actorId: string) => {
    if (!onEndAgentConnection || endingActor) return;
    setEndingActor(actorId);
    setEndError(null);
    try {
      await onEndAgentConnection(actorId);
    } catch {
      setEndError(copy.welcome.endAgentConnectionFailed);
    } finally {
      setEndingActor(null);
    }
  };
  const [deleteTarget, setDeleteTarget] = useState<RecentProjectEntry | null>(
    null,
  );
  const deleteDialogRef = useModalFocus<HTMLDivElement>({
    open: manualProjectActionsVisible && Boolean(deleteTarget),
    onEscape: () => setDeleteTarget(null),
  });

  const openPathSet = useMemo(
    () => new Set(openProjectPaths),
    [openProjectPaths],
  );
  const [byName, setByName] = useState(false);
  const [showMissing, setShowMissing] = useState(false);
  const missing = recentProjects.filter(p => p.selectionAvailability === "unavailable").length;
  const hideMissing = manualProjectActionsVisible && !showMissing && missing < recentProjects.length;
  const [listView, setListView] = useState(false);
  const normalizedQuery = searchQuery.trim().toLowerCase();
  const filteredProjects = useMemo(() => {
    const ordered = byName ? [...recentProjects].sort((a, b) => a.name.localeCompare(b.name, DESKTOP_LANG_CODE, { numeric: true })) : recentProjects;
    if (!normalizedQuery) return hideMissing ? ordered.filter(p => p.selectionAvailability !== "unavailable") : ordered;
    return ordered.filter(
      (project) =>
        project.name.toLowerCase().includes(normalizedQuery) ||
        project.projectPath.toLowerCase().includes(normalizedQuery),
    );
  }, [normalizedQuery, recentProjects, byName, hideMissing]);

  const deleteDialogTitleId = "welcome-delete-project-title";
  const recentStateTitleId = "welcome-recent-state-title";
  const projectsTitleId = "welcome-projects-title";
  const showGettingStarted =
    manualProjectActionsVisible &&
    recentProjectsLoadStatus === "loaded" &&
    recentProjects.length === 0 &&
    agentActiveProjects.length === 0;
  const projectSelectionMode = !manualProjectActionsVisible;

  return (
    <div className="welcome-pane welcome-pane--workspace">
      <header className="welcome-topbar">
        <div className="welcome-topbar__left">
          {navigationToggle}
        </div>
      </header>
      <main className="welcome-workspace__body" aria-labelledby="welcome-title">
        <div className="welcome-workspace__inner">
          <section className="welcome-hero">
            <div className="welcome-hero__heading">
              <h1 id="welcome-title" className="welcome-hero__title">
                {projectSelectionMode ? copy.welcome.projectSelectionTitle : copy.welcome.recentTitle}
              </h1>
              {projectSelectionMode && <p className="welcome-hero__subtitle">{copy.welcome.projectSelectionDescription}</p>}
            </div>
            {manualProjectActionsVisible ? (
              <div className="welcome-quick-actions">
                {onWorkspace && <DesktopButton size="small" onClick={event => onWorkspace(event.currentTarget)} disabled={loading}>工作空间</DesktopButton>}
                <DesktopButton size="small" onClick={onOpenProject} title={copy.welcome.openProjectHint} disabled={loading}>
                  {projectFolderIcon}{copy.welcome.openProject}
                </DesktopButton>
                <DesktopButton size="small" variant="primary" onClick={onCreateProject} title={copy.welcome.newProjectHint} disabled={loading} aria-busy={creating || undefined}>
                  {creating ? <span className="project-spinner" aria-hidden="true" /> : plusIcon}{copy.welcome.newProject}
                </DesktopButton>
              </div>
            ) : null}
          </section>

          {manualProjectActionsVisible && agentActiveProjects.length > 0 ? (
            <section
              className="welcome-pane__agent-active"
              aria-labelledby="welcome-agent-active-title"
            >
              <div className="welcome-pane__recent-header">
                <div className="welcome-pane__section-title">
                  <h2 id="welcome-agent-active-title">
                    {copy.welcome.agentActiveTitle}
                  </h2>
                  <span className="welcome-pane__section-count">
                    {agentActiveProjects.length}
                  </span>
                </div>
              </div>
              {endError ? <p role="alert">{endError}</p> : null}
              <div className="welcome-pane__agent-active-list">
                {agentActiveProjects.map((project) => {
                  const statusLabel =
                    project.status === "working"
                      ? copy.welcome.agentWorking
                      : project.status === "connected"
                      ? copy.welcome.agentConnected
                      : copy.welcome.agentReconnecting;
                  return (
                    <article
                      key={project.projectId}
                      className="welcome-pane__agent-active-item"
                    >
                      <div className="welcome-pane__agent-active-copy">
                        <div className="welcome-pane__agent-active-heading">
                          <strong>{project.name}</strong>
                          <span
                            className={`welcome-pane__agent-status welcome-pane__agent-status--${project.status}`}
                          >
                            {statusLabel}
                          </span>
                        </div>
                        <span className="welcome-pane__agent-summary">
                          {copy.welcome.agentCount(project.agentCount)}
                          {!onEndAgentConnection
                            ? ` · ${project.agents
                                .map((agent) => agent.displayLabel)
                                .join("、")}`
                            : ""}
                        </span>
                      </div>
                      <DesktopButton
                        size="small"
                        onClick={() =>
                          onOpenAgentProject?.(project.projectPath)
                        }
                        disabled={loading}
                      >
                        {copy.welcome.openAgentProject}
                      </DesktopButton>
                      {onEndAgentConnection ? (
                        <ul className="welcome-pane__agent-connections">
                          {project.agents.map((agent) => (
                            <li key={agent.actorId}>
                              <span>{agent.displayLabel}</span>
                              <DesktopButton
                                size="small"
                                title={copy.welcome.endAgentConnectionHint}
                                aria-label={`${copy.welcome.endAgentConnection}：${agent.displayLabel}`}
                                disabled={loading || endingActor !== null}
                                onClick={() => {
                                  void endConnection(agent.actorId);
                                }}
                              >
                                {endingActor === agent.actorId
                                  ? copy.welcome.endingAgentConnection
                                  : copy.welcome.endAgentConnection}
                              </DesktopButton>
                            </li>
                          ))}
                        </ul>
                      ) : null}
                    </article>
                  );
                })}
              </div>
            </section>
          ) : null}

          {showGettingStarted ? (
            <section
              className="welcome-pane__getting-started"
              aria-labelledby="welcome-getting-started-title"
            >
              <header className="welcome-pane__getting-started-header">
                <div>
                  <h2 id="welcome-getting-started-title">
                    {copy.welcome.gettingStartedTitle}
                  </h2>
                  <p>{copy.welcome.gettingStartedDescription}</p>
                </div>
              </header>
              <ol className="welcome-pane__steps">
                {[
                  [
                    copy.welcome.createFirstProjectTitle,
                    copy.welcome.createFirstProjectDescription,
                  ],
                  [
                    copy.workbench.arrangeTitle,
                    copy.workbench.arrangeDescription,
                  ],
                  [copy.workbench.agentTitle, copy.workbench.agentDescription],
                ].map(([title, description], index) => (
                  <li className="welcome-pane__step" key={title}>
                    <span
                      className="welcome-pane__step-marker"
                      aria-hidden="true"
                    >
                      {index + 1}
                    </span>
                    <div className="welcome-pane__step-copy">
                      <strong>{title}</strong>
                      <p>{description}</p>
                    </div>
                  </li>
                ))}
              </ol>
            </section>
          ) : (
            <section
              className="welcome-pane__projects"
              data-grid={!listView && !projectSelectionMode || undefined}
              aria-labelledby={projectsTitleId}
            >
              <div className="welcome-pane__recent-header">
                <div className="welcome-pane__section-title">
                  <h2 id={projectsTitleId}>
                    {projectSelectionMode
                      ? copy.welcome.projectSelectionListTitle
                      : <button type="button" className="library-toggle" onClick={() => setByName(v => !v)} title={copy.welcome.sort}>
                          {byName ? copy.welcome.byName : copy.welcome.lastOpenedAt} <span aria-hidden="true">{byName ? "↑" : "↓"}</span>
                        </button>}
                  </h2>
                  {recentProjects.length > 0 ? (
                    <span className="welcome-pane__section-count">
                      {filteredProjects.length}
                    </span>
                  ) : null}
                </div>
                {recentProjects.length > 0 ? (
                  <div className="library-controls">
                  {manualProjectActionsVisible && missing > 0 && missing < recentProjects.length && !normalizedQuery && (
                    <button type="button" className="library-toggle library-missing" aria-pressed={showMissing} onClick={() => setShowMissing(v => !v)}>
                      {copy.welcome.projectUnavailable} · {missing} {showMissing ? "−" : "+"}
                    </button>
                  )}
                  <div className="welcome-search">
                    <span className="welcome-search__icon" aria-hidden="true">
                      <LineIcon size={14}>
                        <circle cx="11" cy="11" r="6.5" />
                        <path d="M16 16l4 4" />
                      </LineIcon>
                    </span>
                    <input
                      type="search"
                      ref={searchRef}
                      className="welcome-search__input"
                      value={searchQuery}
                      onKeyDown={event => {
                        if (event.nativeEvent.isComposing) return;
                        if (event.key === "Escape") {
                          event.preventDefault();
                          event.stopPropagation();
                          clearSearch();
                        }
                        if (event.key === "Enter" && normalizedQuery && !loading && filteredProjects.length === 1) {
                          const [match] = filteredProjects;
                          if (!match.selectionAvailability || match.selectionAvailability === "available") {
                            onOpenRecentProject?.(match.projectPath);
                          }
                        }
                      }}
                      onChange={(event) => setSearchQuery(event.target.value)}
                      placeholder={copy.welcome.searchPlaceholder}
                      aria-label={copy.welcome.searchPlaceholder}
                    />
                    {searchQuery ? (
                      <button
                        type="button"
                        className="welcome-search__clear"
                        onClick={clearSearch}
                        aria-label={copy.welcome.clearSearch}
                      >
                        <LineIcon size={12}>
                          <path d="M6 6l12 12M18 6L6 18" />
                        </LineIcon>
                      </button>
                    ) : null}
                  </div>
                  {!projectSelectionMode && <button className="library-toggle" type="button" title={copy.welcome.view} aria-label={copy.welcome.view} aria-pressed={listView} onClick={() => setListView(v => !v)}>
                    <LineIcon size={16}><path d={listView ? "M3 3h7v7H3zM14 3h7v7h-7zM3 14h7v7H3zM14 14h7v7h-7z" : "M4 5h16M4 12h16M4 19h16"} /></LineIcon>
                  </button>}
                  </div>
                ) : null}
              </div>

              {recentProjects.length ? (
                filteredProjects.length ? (
                  <div className="welcome-pane__recent-list">
                    {filteredProjects.map((project) => {
                      const selectionAvailability = projectSelectionMode
                        ? project.selectionAvailability ?? "available"
                        : project.selectionAvailability === "unavailable" ? "unavailable" : undefined;
                      const cover = !projectSelectionMode && covers?.get(project.projectPath);
                      const selectionLabel =
                        selectionAvailability === "current"
                          ? copy.welcome.projectCurrent
                          : selectionAvailability === "unavailable"
                          ? copy.welcome.projectUnavailable
                          : copy.welcome.projectAvailable;
                      const projectNotSelectable =
                        selectionAvailability === "current" ||
                        selectionAvailability === "unavailable";
                      const isCurrentlyOpen =
                        !projectSelectionMode &&
                        openPathSet.has(project.projectPath);
                      const tone = getProjectTone(project.name);
                      const monogram = getProjectMonogram(project.name);
                      const displayPath = formatDisplayPath(
                        project.projectPath,
                      );
                      const fullTimestamp = new Date(
                        project.lastOpenedAt,
                      ).toLocaleString(DESKTOP_LANG_CODE);
                      const relativeTime = formatRelativeOpenedAt(
                        project.lastOpenedAt,
                      );

                      return (
                        <div
                          key={project.projectPath}
                          data-cover={cover ? true : undefined}
                          className={[
                            "welcome-pane__recent-item",
                            selectionAvailability
                              ? `welcome-pane__recent-item--${selectionAvailability}`
                              : "",
                          ]
                            .filter(Boolean)
                            .join(" ")}
                        >
                          <button
                            type="button"
                            className="welcome-pane__recent-open"
                            aria-busy={loadingPath === project.projectPath || undefined}
                            onClick={() =>
                              onOpenRecentProject?.(project.projectPath)
                            }
                            disabled={loading || projectNotSelectable}
                            aria-current={
                              selectionAvailability === "current"
                                ? "true"
                                : undefined
                            }
                          >
                            {cover || (
                              <span className={`welcome-pane__recent-emblem welcome-pane__recent-emblem--${tone}`} aria-hidden="true">
                                {monogram}
                              </span>
                            )}
                            <span className="welcome-pane__recent-heading">
                              <span className="welcome-pane__recent-name">
                                {project.name}
                              </span>
                              {isCurrentlyOpen ? (
                                <span className="welcome-pane__open-pill">
                                  <span
                                    className="welcome-pane__open-dot"
                                    aria-hidden="true"
                                  />
                                  {copy.welcome.openBadge}
                                </span>
                              ) : null}
                              {selectionAvailability ? (
                                <span
                                  className={`welcome-pane__recent-availability welcome-pane__recent-availability--${selectionAvailability}`}
                                >
                                  {selectionLabel}
                                </span>
                              ) : null}
                            </span>
                            <span
                              className="welcome-pane__recent-path"
                              title={project.projectPath}
                            >
                              {displayPath}
                            </span>
                            {Date.parse(project.lastOpenedAt) > 0 && <time
                              className="welcome-pane__recent-time"
                              dateTime={project.lastOpenedAt}
                              title={`${copy.welcome.lastOpenedAt} ${fullTimestamp}`}
                            >
                              {relativeTime}
                            </time>}
                          </button>
                          {manualProjectActionsVisible && (onRevealProject || onRemoveRecentProject) && (
                            <div className="welcome-project-actions">
                              {onRevealProject && (
                                <button type="button" title={copy.welcome.revealFolder}
                                  aria-label={`${copy.welcome.revealFolder}：${project.name}`}
                                  onClick={() => void onRevealProject(project.projectPath)}
                                  disabled={loading || projectNotSelectable}>
                                  {revealProjectIcon}
                                </button>
                              )}
                              {onCopyPath && <button type="button" title={copy.welcome.copyPath} aria-label={copy.welcome.copyPath} onClick={() => onCopyPath(project.projectPath)}>
                                <LineIcon size={15}><path d="M9 9h11v12H9zM15 6V3H4v12h2" /></LineIcon>
                              </button>}
                              {onRemoveRecentProject && (
                            <button
                              type="button"
                              className="welcome-pane__recent-delete"
                              aria-label={`${copy.welcome.deleteProject}：${project.name}`}
                              title={`${copy.welcome.deleteProject}：${project.name}`}
                              onClick={() => setDeleteTarget(project)}
                              disabled={loading}
                            >
                              {trashProjectIcon}
                            </button>
                              )}
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                ) : (
                  <div className="welcome-pane__search-empty" role="status">
                    {copy.welcome.searchEmpty(searchQuery.trim())}
                    <button type="button" onClick={clearSearch}>{copy.welcome.clearSearch}</button>
                  </div>
                )
              ) : (
                <section
                  className={[
                    "welcome-pane__recent-state",
                    recentProjectsLoadStatus === "failed"
                      ? "welcome-pane__recent-state--failed"
                      : "",
                  ]
                    .filter(Boolean)
                    .join(" ")}
                  role={
                    recentProjectsLoadStatus === "failed" ? "alert" : "status"
                  }
                  aria-labelledby={recentStateTitleId}
                >
                  <span
                    className="welcome-pane__recent-state-icon"
                    aria-hidden="true"
                  >
                    {projectFolderIcon}
                  </span>
                  <div className="welcome-pane__recent-state-copy">
                    <h3 id={recentStateTitleId}>
                      {recentProjectsLoadStatus === "loading"
                        ? copy.welcome.recentLoadingTitle
                        : recentProjectsLoadStatus === "failed"
                        ? copy.welcome.recentLoadFailedTitle
                        : projectSelectionMode
                        ? copy.welcome.projectSelectionEmptyTitle
                        : copy.welcome.recentEmptyTitle}
                    </h3>
                    <p>
                      {recentProjectsLoadStatus === "loading"
                        ? copy.welcome.recentLoadingDescription
                        : recentProjectsLoadStatus === "failed"
                        ? copy.welcome.recentLoadFailedDescription
                        : projectSelectionMode
                        ? copy.welcome.projectSelectionEmptyDescription
                        : copy.welcome.recentEmptyDescription}
                    </p>
                    {recentProjectsLoadStatus === "failed" ? (
                      <p className="welcome-pane__recent-state-next-step">
                        {copy.welcome.recentLoadFailedInstruction}
                      </p>
                    ) : null}
                  </div>
                  {(recentProjectsLoadStatus === "failed" ||
                    projectSelectionMode) &&
                  onReloadRecentProjects ? (
                    <DesktopButton
                      size="small"
                      variant={
                        recentProjectsLoadStatus === "failed"
                          ? "primary"
                          : "default"
                      }
                      className="welcome-pane__recent-state-action"
                      onClick={() => void onReloadRecentProjects()}
                    >
                      {copy.welcome.recentReload}
                    </DesktopButton>
                  ) : null}
                </section>
              )}
            </section>
          )}
        </div>
      </main>
      {manualProjectActionsVisible && deleteTarget ? (
        <div className="dialog-backdrop">
          <div
            ref={deleteDialogRef}
            className="dialog-card welcome-pane__delete-dialog"
            role="dialog"
            aria-modal="true"
            aria-labelledby={deleteDialogTitleId}
            data-corestudio-modal="true"
            tabIndex={-1}
          >
            <div className="dialog-card__header">
              <div>
                <h2 id={deleteDialogTitleId}>{copy.welcome.deleteProject}</h2>
              </div>
              <DesktopButton
                type="button"
                className="dialog-card__close"
                aria-label={copy.welcome.cancelDeleteProject}
                onClick={() => setDeleteTarget(null)}
              >
                {copy.welcome.cancelDeleteProject}
              </DesktopButton>
            </div>
            <div className="welcome-pane__delete-project">
              <strong>{deleteTarget.name}</strong>
              <span>{deleteTarget.projectPath}</span>
            </div>
            <p>{copy.welcome.deleteProjectRecordHint}</p>

            <div className="dialog-card__footer">
              {onRevealProject && deleteTarget.selectionAvailability !== "unavailable" && (
                <DesktopButton type="button" onClick={() => void onRevealProject(deleteTarget.projectPath)}>
                  {copy.welcome.revealProjectForManualDelete}
                </DesktopButton>
              )}
              <DesktopButton
                type="button"
                variant="primary"
                onClick={() => {
                  void onRemoveRecentProject?.(deleteTarget.projectPath);
                  setDeleteTarget(null);
                }}
              >
                {copy.welcome.deleteProjectRecordOnly}
              </DesktopButton>
            </div>
          </div>
        </div>
      ) : null}
    </div>
  );
};
