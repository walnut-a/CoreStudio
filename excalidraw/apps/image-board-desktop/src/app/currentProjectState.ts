import type { DesktopProjectBundle } from "../shared/desktopBridgeTypes";
import { unmarkMissingRecentProjectMessage } from "../shared/recentProjectErrors";
import { formatUnknownErrorMessage } from "./generationErrorViewModel";
import { copy } from "./copy";

export interface CurrentProjectLifecycleState {
  previousProjectPath: string | null;
  nextProjectPath: string | null;
  projectChanged: boolean;
}

export interface CurrentProjectChangedResetState {
  projectHealthReport: null;
  projectRepairReport: null;
  projectHealthReportOpen: false;
}

export interface CurrentProjectUpdateState
  extends CurrentProjectLifecycleState {
  project: DesktopProjectBundle | null;
  resetState: CurrentProjectChangedResetState | null;
}

export const buildCurrentProjectLifecycleState = ({
  previousProject,
  nextProject,
}: {
  previousProject: DesktopProjectBundle | null;
  nextProject: DesktopProjectBundle | null;
}): CurrentProjectLifecycleState => {
  const previousProjectPath = previousProject?.projectPath ?? null;
  const nextProjectPath = nextProject?.projectPath ?? null;

  return {
    previousProjectPath,
    nextProjectPath,
    projectChanged: previousProjectPath !== nextProjectPath,
  };
};

export const buildCurrentProjectChangedResetState =
  (): CurrentProjectChangedResetState => ({
    projectHealthReport: null,
    projectRepairReport: null,
    projectHealthReportOpen: false,
  });

export const buildCurrentProjectUpdateState = ({
  previousProject,
  nextProject,
}: {
  previousProject: DesktopProjectBundle | null;
  nextProject: DesktopProjectBundle | null;
}): CurrentProjectUpdateState => {
  const lifecycle = buildCurrentProjectLifecycleState({
    previousProject,
    nextProject,
  });

  return {
    ...lifecycle,
    project: nextProject,
    resetState: lifecycle.projectChanged
      ? buildCurrentProjectChangedResetState()
      : null,
  };
};

export const getNextProjectOpenSequence = (currentSequence: number) =>
  currentSequence + 1;

export const isProjectOpenSequenceCurrent = ({
  currentSequence,
  sequence,
}: {
  currentSequence: number;
  sequence: number;
}) => currentSequence === sequence;

export const formatProjectSaveError = (error: unknown) =>
  formatUnknownErrorMessage(error, copy.startup.saveProjectFailed);

export const formatProjectSaveBeforeOpenError = (error: unknown) =>
  `${copy.startup.saveBeforeOpenFailed} ${formatProjectSaveError(error)}`;

export const projectErrorMessage = (error: unknown, fallback: string) =>
  formatUnknownErrorMessage(error, fallback).replace(
    /^(?:Error:\s*)?Error invoking remote method '[^']+':\s*(?:Error:\s*)?/,
    "",
  );

export const formatProjectOpenError = (error: unknown) => {
  const message = projectErrorMessage(error, copy.startup.openProjectFailed);
  return (
    (unmarkMissingRecentProjectMessage(message) ?? message).trim() ||
    copy.startup.openProjectFailed
  );
};

export const formatProjectCreateError = (error: unknown) =>
  formatUnknownErrorMessage(error, copy.startup.createProjectFailed);

export const formatProjectImportImagesError = (error: unknown) =>
  formatUnknownErrorMessage(error, copy.startup.importImagesFailed);

export const formatProjectRevealError = (error: unknown) =>
  formatUnknownErrorMessage(error, copy.startup.revealProjectFailed);

export interface EditorInitializingUpdatePlan {
  shouldApply: boolean;
  nextInitializing: boolean;
  nextRenderNonce: number | null;
}

export const buildEditorInitializingUpdatePlan = ({
  currentRenderNonce,
  initializing,
  renderNonce,
}: {
  currentRenderNonce: number | null;
  initializing: boolean;
  renderNonce?: number;
}): EditorInitializingUpdatePlan => {
  if (
    !initializing &&
    renderNonce !== undefined &&
    currentRenderNonce !== renderNonce
  ) {
    return {
      shouldApply: false,
      nextInitializing: false,
      nextRenderNonce: currentRenderNonce,
    };
  }

  return {
    shouldApply: true,
    nextInitializing: initializing,
    nextRenderNonce: initializing ? renderNonce ?? currentRenderNonce : null,
  };
};

export const shouldHideEditorLoading = ({
  currentRenderNonce,
  renderNonce,
}: {
  currentRenderNonce: number | null;
  renderNonce: number;
}) => currentRenderNonce === renderNonce;

export const EDITOR_INITIALIZING_FALLBACK_DELAY_MS = 3000;

export const scheduleEditorReadyInitializingClearAction = <TimerId>({
  renderNonce,
  requestAnimationFrame,
  scheduleTimeout,
  clearInitializing,
}: {
  renderNonce: number;
  requestAnimationFrame:
    | ((callback: FrameRequestCallback) => number)
    | null
    | undefined;
  scheduleTimeout: (callback: () => void, delayMs: number) => TimerId;
  clearInitializing: (renderNonce: number) => void;
}) => {
  const clearInitializingForRender = () => {
    clearInitializing(renderNonce);
  };

  if (typeof requestAnimationFrame === "function") {
    requestAnimationFrame(clearInitializingForRender);
    return;
  }

  scheduleTimeout(clearInitializingForRender, 0);
};

export const scheduleEditorInitializingFallbackClearAction = <TimerId>({
  isEditorInitializing,
  renderNonce,
  getCurrentRenderNonce,
  hasEditorApi,
  scheduleTimeout,
  clearTimeout,
  hideEditorLoading,
  delayMs = EDITOR_INITIALIZING_FALLBACK_DELAY_MS,
}: {
  isEditorInitializing: boolean;
  renderNonce: number;
  getCurrentRenderNonce: () => number;
  hasEditorApi: () => boolean;
  scheduleTimeout: (callback: () => void, delayMs: number) => TimerId;
  clearTimeout: (timerId: TimerId) => void;
  hideEditorLoading: (renderNonce: number) => void;
  delayMs?: number;
}): (() => void) | null => {
  if (!isEditorInitializing) {
    return null;
  }

  const fallbackTimer = scheduleTimeout(() => {
    if (renderNonce === getCurrentRenderNonce() && hasEditorApi()) {
      hideEditorLoading(renderNonce);
    }
  }, delayMs);

  return () => {
    clearTimeout(fallbackTimer);
  };
};
