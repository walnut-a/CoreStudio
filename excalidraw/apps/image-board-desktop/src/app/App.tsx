import {
  defaultCardSizeForAsset,
  documentAssetFromLink,
  markdownTitle,
  noteLink,
} from "../shared/projectDocumentAsset";
import { AgentBoardMaterialsDrawer } from "./components/AgentBoardMaterialsDrawer";
import type { LinkedFile } from "../shared/linkedDirectories";
import { ProjectFileCard, SvgSource } from "./components/ProjectFileCard";
import { NavigationToggle } from "./components/ProjectNavigation";
import { WorkspaceProvider, WorkspaceRail } from "./components/Workspace";
import { WorkbenchTopbar } from "./components/WorkbenchTopbar";
import {
  HtmlPresentationCard,
  PresentationInspectorHost,
} from "./components/HtmlPresentationCard";
import { MaterialsBrowser } from "./components/MaterialsBrowser";
import { fitBoard } from "./canvasViewport";
import {
  projectAssetDragType,
  useProjectAssetPlacement,
} from "./useProjectAssetPlacement";
import { buildProjectAssetList } from "./projectAssetList";
import { usePresentationLibrary } from "./usePresentationLibrary";
import { routeProjectFileDrop } from "./projectFileDrop";
import { dropHtmlPresentations } from "./htmlPresentationDrop";
import {
  isHtmlFile,
  PRESENTATION_LINK_PREFIX,
  presentationAssetFromLink,
} from "../shared/htmlPresentation";
import { useStableCallback } from "@excalidraw/excalidraw/hooks/useStableCallback";
import { createImageRenditionRuntime } from "./imageRenditionScheduler";
import {
  Suspense,
  lazy,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";

import type { ExcalidrawElement, FileId } from "@excalidraw/element/types";
import {
  CaptureUpdateAction,
  newElementWith,
  newEmbeddableElement,
  newImageElement,
  normalizeSVG,
} from "@excalidraw/element";

import type {
  AppState,
  BinaryFileData,
  BinaryFiles,
  ExcalidrawProps,
  ExcalidrawImperativeAPI,
  ExcalidrawInitialDataState,
} from "@excalidraw/excalidraw/types";
import type { ClipboardData } from "@excalidraw/excalidraw/clipboard";

import {
  AGENT_BOARD_ROOM_SESSION_EXPIRED_EVENT,
  buildAgentBrowserRouteState,
  exchangeStableAgentBoardSession,
  getPendingAgentBoardConnection,
  inspectStableAgentBoardIntegration,
  returnToAgentBoardProjectSelection,
} from "./agent/agentBrowserBridge";
import { buildAgentBoardLinkInstruction } from "./agentBoardLinkInstruction";
import {
  getOrCreateStableBoardPageNonce,
  setAgentBrowserRoomResumeToken,
  setStableBoardActorResumeToken,
} from "./agent/agentBrowserRoomCredentials";
import {
  mergeAgentBoardAuthoritativeAppState,
  mergeAgentBoardInitialAppState,
  readAgentBoardViewportState,
  type AgentBoardViewportState,
  writeAgentBoardViewportState,
} from "./agent/agentBoardViewportState";
import { createProjectRoomFlushLifecycleActions } from "./projectRoomFlushLifecycle";
import { createQueuedExcalidrawBinaryFilesRendererActions } from "./canvasImageAssetState";
import {
  createCanvasSceneChangeRendererActions,
  readPendingSelection,
} from "./canvasSceneChangeRendererController";
import { createCanvasNavigationChangeTracker } from "./canvasNavigationChange";
import { createDesktopProjectRoomTransport } from "./desktopProjectRoomTransport";
import {
  createProjectRoomClientController,
  shouldCaptureRoomChange,
  type ProjectRoomClientController,
} from "./projectRoomClientController";
import { createProjectRoomAssetRefreshRendererActions } from "./projectRoomAssetRefreshController";
import { createProjectRoomWebSocketTransport } from "./projectRoomWebSocketTransport";
import { createProjectRoomCollaborators } from "./projectRoomPresence";
import { reconcileProjectRoomScene } from "./projectRoomSceneReconciliation";
import { maybeGetDesktopBridge } from "./desktopBridge";
import { createDesktopMenuEventRendererActions } from "./desktopMenuEventController";
import {
  type ImageBrowseItem,
  isBrowseMenuActionAllowed,
} from "./imageBrowseModel";
import {
  ImageBrowseView,
  type BrowseCollection,
} from "./components/ImageBrowseView";
import { useImageBrowseMode } from "./useImageBrowseMode";
import {
  createDesktopStartupRendererActions,
  type RecentProjectsLoadStatus,
} from "./desktopStartupState";
import { createAppStartupLifecycleRendererActions } from "./appStartupLifecycleController";
import { createAppUnmountCleanupRendererActions } from "./appUnmountCleanupController";
import { createGenerationRequestRendererActions } from "./generationRequestRendererController";
import { runBuiltinGenerationRendererAction } from "./builtinGenerationRendererController";
import { createGenerationSubmitRendererActions } from "./generationSubmitRendererController";
import {
  type GeneratedImagePlacementViewport,
  type SceneBounds,
} from "./project/imagePlacement";
import { createGeneratedImageSceneInsertRendererActions } from "./generatedImageSceneInsertRendererController";
import {
  deserializeSceneFromProject,
  extractSharedSceneConfig,
  serializeSceneForProject,
} from "./project/sceneSerialization";
import {
  shouldApplyProjectMaintenanceResult,
  type ProjectRepairReport,
  type ThumbnailMaintenanceState,
} from "./project/projectMaintenanceController";
import { createProjectImageAssetReader } from "./projectImageAssetReader";
import {
  createProjectMaintenanceActionStateRendererApplier,
  createProjectMaintenanceRendererActions,
  createProjectThumbnailAssetRefreshRendererActions,
  createProjectThumbnailRebuildRendererActions,
} from "./project/projectMaintenanceActionsController";
import { createDesktopProjectRepairSceneRefreshRendererActions } from "./projectRepairSceneRefreshRendererController";
import { createDesktopProjectAssetSceneApplyRendererAction } from "./projectAssetSceneApplyRendererController";
import {
  createGenerationModelSelectionRendererActions,
  resolvePreferredGenerationModelSelection,
  type GenerationModelSelection,
} from "./generationModelSelection";
import { createPlainTextClipboardRendererActions } from "./clipboardText";
import {
  formatProjectCreateError,
  formatProjectImportImagesError,
  formatProjectOpenError,
  formatProjectRevealError,
  formatProjectSaveBeforeOpenError,
  formatProjectSaveError,
} from "./currentProjectState";
import {
  createCurrentProjectEditorInitializingRendererActions,
  createCurrentProjectOpenSequenceRendererActions,
  createCurrentProjectEditorReadyRendererActions,
  createCurrentProjectRenderBoundaryRendererActions,
  createCurrentProjectBundleOpenRendererActions,
  createCurrentProjectEntryRendererActions,
  createCurrentProjectUpdateRendererActions,
  createProjectViewClearRendererActions,
  runCurrentProjectCommandStartAction,
} from "./currentProjectApplyController";
import { createProviderSettingsRendererActions } from "./providerSettingsLoader";
import { applyRemoteModelCatalog } from "../shared/providerCatalog";
import { appendElementsWithSyncedIndices } from "./sceneOrder";
import { createSceneImageFileIdsRendererActions } from "./sceneImageFileIds";
import { buildSelectedImageRelationshipState } from "./imageRecordState";
import { createProjectImageAssetPersistenceRendererActions } from "./projectImageAssetPersistenceController";
import { createProjectImageImportRendererActions } from "./projectImageImportController";
import { createProjectClipboardRendererActions } from "./projectClipboardController";
import { createProjectImageStateResetRendererActions } from "./projectImageStateResetRendererActions";
import { createImageRecordLocatorRendererActions } from "./imageRecordLocator";
import { IMAGE_HIGH_RES_LOAD_DEBOUNCE_MS } from "./imageRenditions";
import { createVisibleImageRenditionLoadRendererActions } from "./imageRenditionLoadPlan";
import { createViewportChangeRendererActions } from "./viewportChangeRendererController";
import { createSelectedInspectorRendererActions } from "./selectedInspectorRendererActions";
import { syncSelectionReferenceIntoRequest } from "./generationRequestState";
import {
  getVisualGenerationScene,
  createSelectionReferenceOriginalSceneRendererActions,
} from "./selectionReference";
import { useDesktopMenuEvents } from "./useDesktopMenuEvents";
import { useDesktopStartupWiring } from "./useDesktopStartupWiring";
import { useProjectRoomFlushWiring } from "./useProjectRoomFlushWiring";
import { useAppUpdate } from "./useAppUpdate";
import { CanvasGenerationPanel } from "./components/CanvasGenerationPanel";
import { AppBridgeUnavailable } from "./components/AppBridgeUnavailable";
import { runProjectImageAssetInsertAction } from "./projectImageImportController";
import {
  PresentationDeck,
  deckSlides,
  sortSpatially,
} from "./components/PresentationDeck";
import {
  CanvasFileHudOverlay,
  extractCanvasFileOverlayItems,
  getCanvasSelectionBounds,
  type CanvasFileOverlayItem,
  type CanvasViewportSnapshot,
} from "./components/CanvasFileHudOverlay";
import { ImageAssetSidebar } from "./components/ImageAssetSidebar";
import { viewportCoordsToSceneCoords } from "@excalidraw/common";
import {
  linkedDragType,
  sourceIdFromLink,
  sourceName,
} from "../shared/linkedDirectories";
import { linkedFileLabel } from "./linkedBrowserModel";
import { useLinkedDirectories } from "./useLinkedDirectories";
import { LinkedDirectorySettings } from "./components/LinkedDirectorySettings";
import {
  LinkedSources,
  LinkedFileCard,
  LinkedInspector,
} from "./components/LinkedFileCard";
import { InspectorSidebar } from "./components/InspectorSidebar";
import { AppErrorBanners } from "./components/AppErrorBanners";
import { AppGlobalDialogs } from "./components/AppGlobalDialogs";
import { type ApplicationSettingsCategory } from "./components/ApplicationSettingsDialog";
import { bindCanvasPreferences } from "./canvasInteraction/canvasPreferences";
import { ImageGenerationSettings } from "./components/ImageGenerationSettings";
import { GeneralSettingsSection } from "./components/GeneralSettingsSection";
import { AboutSettingsSection } from "./components/AboutSettingsSection";
import { AgentIntegrationSettings } from "./components/AgentIntegrationSettings";
import { AppProjectEntryScreen } from "./components/AppProjectEntryScreen";
import { EditorLoadingOverlay } from "./components/EditorLoadingOverlay";
import { ProjectStatusToast } from "./components/ProjectStatusToast";
import { CoreStudioHelpHeader } from "./components/CoreStudioHelp";
import { ProjectRenderBoundary } from "./components/ProjectRenderBoundary";
import { AgentBoardSelectionBar } from "./components/AgentBoardSelectionBar";
import { AgentDeliveryNotice } from "./components/AgentDeliveryNotice";
import { AgentBoardClaimInstructions } from "./components/AgentBoardClaimInstructions";
import { DesktopButton } from "./components/DesktopButton";
import { ExcalidrawThemeTokenBridge } from "./components/ExcalidrawThemeTokenBridge";
import {
  createDesktopProjectRuntime,
  type DesktopProjectRuntime,
} from "./desktopProjectRuntime";
import {
  CORESTUDIO_OPEN_SOURCE_DEPENDENCIES,
  CORESTUDIO_REPOSITORY_URL,
} from "./aboutMetadata";
import {
  createGenerationTrackingRendererActions,
  applyPendingGenerationJobRegistryState,
  type PendingGenerationJob,
} from "./generationJobState";
import { type GenerationTaskRecord } from "./generationTaskState";
import { buildSelectedGenerationTask } from "./selectionState";
import { createBuiltinGenerationJobCompletionRendererActions } from "./builtinGenerationCompletionController";
import { createPendingGenerationCanvasRendererActions } from "./pendingGenerationCanvasController";
import { reconcilePendingGenerationScene } from "./pendingGenerationSceneReconciliation";

import { handleAgentCommandRequest } from "./agent/agentCommandRuntime";
import { handleAgentEditCommand } from "./agent/agentCommandEditRuntime";
import { collectAgentImageFileIds } from "./agent/agentCommandHandlers";
import { createActiveAgentProjectPathRendererActions } from "./agent/agentCommandRuntimeShared";
import { createAgentCommandRequestSubscriptionRendererActions } from "./agent/agentCommandRequestSubscriptionController";
import { handleAgentDesktopBridgeRequest } from "./agent/agentDesktopBridgeRequest";
import {
  createGenerationErrorStateApplier,
  createGenerationErrorRendererActions,
} from "./generationErrorController";
import { type GenerationErrorDetails } from "./generationErrorViewModel";
import {
  buildImageAssetItems,
  createImageAssetRendererActions,
} from "./imageAssetViewModel";
import {
  createImageAssetThumbnailStore,
  type ImageAssetThumbnailStore,
} from "./imageAssetThumbnailStore";
import { createTimedNoticeRendererActions } from "./noticeTimerController";
import {
  buildDefaultGenerationRequest,
  buildGenerationReuseRequest,
} from "./generatePromptRequest";
import { createGenerateDialogReferenceRendererActions } from "./generateDialogReferenceController";
import { createAgentBrowserRuntimePublishRendererActions } from "./agent/agentBrowserRuntimePublishController";
import { createAgentBrowserBridgeStatusRetryLoopRendererActions } from "./agent/agentBrowserBridgeStatusRetryController";
import {
  registerAgentBoardWebMcpTools,
  type ModelContextLike,
} from "./agent/agentBoardWebMcp";
import {
  locateAgentSceneElement,
  selectAgentSceneElements,
} from "./agent/agentSceneNavigation";
import { notifyAgentBridgeProjectState } from "./agent/agentBridgeStatus";
import {
  applyAgentBridgeStatusCurrentProjectUpdate,
  createAgentBridgeStatusRendererActions,
  useAgentBridgeStatusCurrentProjectSyncEffect,
} from "./agent/agentBridgeStatusController";
import { useAgentBridgeConnectionStateController } from "./agent/useAgentBridgeConnectionStateController";
import { useAgentRuntimeRefsController } from "./agent/useAgentRuntimeRefsController";
import { copy, DESKTOP_LANG_CODE, formatFileSize } from "./copy";
import type {
  DesktopLocale,
  DesktopLocalePreference,
} from "../shared/desktopLocale";
import {
  getTrackpadZoomSensitivity,
  type DesktopCanvasInputDevice,
  type DesktopCanvasTheme,
  type TrackpadZoomSpeed,
} from "../shared/canvasInteractionSettings";
import type { GenerationReferencePayload } from "../shared/providerTypes";
import type {
  ProjectRoomParticipant,
  ProjectRoomSceneElement,
} from "../shared/projectRoomProtocol";
import type { StableBoardIntegrationStatus } from "../shared/agentBridgeTypes";
import type { AgentRendererCommandRequest } from "../shared/agentBridgeTypes";

import type {
  ImageAssetRequestRendition,
  ImagePromptReferenceRecord,
  ImageRecord,
} from "../shared/projectTypes";
import type {
  DesktopAppInfo,
  DesktopProjectBundle,
  PersistedImageAssetInput,
  ProviderConfigurationSnapshot,
  ProjectAssetPayload,
  ProjectHealthReport,
  RecentProjectEntry,
} from "../shared/desktopBridgeTypes";

const CANVAS_UI_OPTIONS = {
  defaultSidebar: false,
  canvasActions: {
    clearCanvas: false,
    loadScene: false,
    saveToActiveFile: false,
    export: false,
    saveAsImage: false,
    toggleTheme: true,
  },
} as const;

const LazyExcalidraw = lazy(async () => {
  const { Excalidraw } = await import("@excalidraw/excalidraw");
  return { default: Excalidraw };
});

const LazyProjectImageExportDialog = lazy(
  () => import("./components/ProjectImageExportDialog"),
);

const LazyProjectCanvasToolbar = lazy(
  () => import("./components/ProjectCanvasToolbar"),
);

const LazyProjectMainMenu = lazy(async () => {
  const { ProjectMainMenu } = await import("./components/ProjectMainMenu");
  return { default: ProjectMainMenu };
});

type AppSceneSnapshot = {
  elements: readonly ExcalidrawElement[];
  appState: AppState;
  files: BinaryFiles;
};

type PlacementViewportContext = GeneratedImagePlacementViewport;

const AGENT_BOARD_REOPEN_ERROR_CODES = new Set([
  "AUTH_REQUIRED",
  "TOKEN_EXPIRED",
  "PROJECT_MISMATCH",
  "ROOM_MISMATCH",
  "SESSION_EPOCH_EXPIRED",
  "ROOM_CLOSED",
]);

const shouldReopenAgentBoard = (error: unknown) =>
  Boolean(
    error &&
      typeof error === "object" &&
      "code" in error &&
      typeof error.code === "string" &&
      AGENT_BOARD_REOPEN_ERROR_CODES.has(error.code),
  );

const isTransientAgentBoardConnectionError = (error: unknown) =>
  error instanceof TypeError ||
  (error instanceof Error &&
    /fetch|network|websocket|disconnected/i.test(error.message));

interface AppProps {
  locale?: DesktopLocale;
  localePreference?: DesktopLocalePreference;
  desktopProjectPath?: string;
  navigationCollapsed?: boolean;
  onLocalePreferenceChange?: (
    preference: DesktopLocalePreference,
  ) => void | Promise<void>;
  trackpadZoomSpeed?: TrackpadZoomSpeed;
  onTrackpadZoomSpeedChange?: (
    speed: TrackpadZoomSpeed,
  ) => void | Promise<void>;
  inputDevice?: DesktopCanvasInputDevice;
  onInputDeviceChange?: (
    device: DesktopCanvasInputDevice,
  ) => void | Promise<void>;
  appTheme?: DesktopCanvasTheme;
  onAppThemeChange?: (theme: DesktopCanvasTheme) => void | Promise<void>;
}

const App = ({
  locale = DESKTOP_LANG_CODE,
  localePreference = "system",
  desktopProjectPath,
  navigationCollapsed = false,
  onLocalePreferenceChange = () => undefined,
  trackpadZoomSpeed = "standard",
  onTrackpadZoomSpeedChange = () => undefined,
  inputDevice = "auto",
  onInputDeviceChange = () => undefined,
  appTheme,
  onAppThemeChange = () => undefined,
}: AppProps) => {
  const canvasUIOptions = useMemo(
    () => ({
      ...CANVAS_UI_OPTIONS,
      // A narrow pane still uses the desktop toolbar and inspector.
      defaultToolbar: !desktopProjectPath,
      getFormFactor: desktopProjectPath ? () => "desktop" as const : undefined,
      helpDialogHeader: <CoreStudioHelpHeader locale={locale} />,
    }),
    [locale, desktopProjectPath],
  );
  const {
    isAgentBrowserRoute,
    stableBoardId,
    projectSelectionToken,
    invalidAddress,
  } = buildAgentBrowserRouteState({
    pathname: window.location.pathname,
    href: window.location.href,
  });
  const isAgentProjectSelectionRoute =
    isAgentBrowserRoute && Boolean(projectSelectionToken);
  const pendingAgentBoardConnection = stableBoardId
    ? getPendingAgentBoardConnection(stableBoardId)
    : null;
  const isDesktopProjectRenderer = Boolean(desktopProjectPath);
  if (invalidAddress) {
    return (
      <div className="image-board-app">
        <div className="welcome-pane">
          <div
            className="welcome-pane__card welcome-pane__diagnostic"
            role="alert"
            aria-labelledby="agent-board-expired-title"
          >
            <span className="welcome-pane__eyebrow">Agent Board</span>
            <h1 id="agent-board-expired-title">
              {copy.agentBoard.expiredConnectionTitle}
            </h1>
            <p>{copy.agentBoard.expiredConnectionDescription}</p>
          </div>
        </div>
      </div>
    );
  }
  const bridge = maybeGetDesktopBridge();
  if (!bridge) {
    return <AppBridgeUnavailable isAgentBrowserRoute={isAgentBrowserRoute} />;
  }

  const desktopBridge = bridge;
  const readProjectImageAssets = useMemo(
    () =>
      createProjectImageAssetReader((input) =>
        desktopBridge.readProjectAssetPayloads(input),
      ),
    [desktopBridge],
  );
  const excalidrawAPIRef = useRef<ExcalidrawImperativeAPI | null>(null);
  const [editorApiReadyVersion, setEditorApiReadyVersion] = useState(0);
  const canvasContainerRef = useRef<HTMLDivElement | null>(null);
  const imageAssetDockRef = useRef<HTMLElement | null>(null);
  const inspectorDockRef = useRef<HTMLElement | null>(null);
  const appRootRef = useRef<HTMLDivElement | null>(null);
  const canvasPreferencesCleanupRef = useRef<(() => void) | null>(null);
  useEffect(() => () => canvasPreferencesCleanupRef.current?.(), []);
  const isEditorInitializingRef = useRef(false);
  const initializingRenderNonceRef = useRef<number | null>(null);
  const projectRenderNonceRef = useRef(0);
  const projectOpenSequenceRef = useRef(0);
  const lastReportedDesktopThemeRef = useRef<{
    projectPath: string;
    theme: "light" | "dark";
  } | null>(null);
  const agentRuntimeRefsController = useAgentRuntimeRefsController();
  const latestMenuProjectOpenRequestIdRef = useRef(0);
  const rememberedGenerationModelSelectionRef =
    useRef<GenerationModelSelection | null>(null);
  const generationModelSelectionProjectPathRef = useRef<string | null>(null);
  const generationModelSelectionLockedRef = useRef(false);
  const currentProjectRef = useRef<DesktopProjectBundle | null>(null);
  const projectRoomClientRef = useRef<ProjectRoomClientController | null>(null);
  const desktopProjectRuntimeRef = useRef<DesktopProjectRuntime | null>(null);
  const projectRoomAssetTransactionDepthRef = useRef(0);
  const latestSceneRef = useRef<{
    elements: readonly ExcalidrawElement[];
    appState: AppState;
    files: BinaryFiles;
  } | null>(null);
  const lastCanvasPointerRef = useRef<{ x: number; y: number } | null>(null);
  const lastBatchBoundsRef = useRef<SceneBounds | null>(null);
  const pendingGenerationJobsRef = useRef<Map<string, PendingGenerationJob>>(
    new Map(),
  );
  const removedSelectionReferenceSignatureRef = useRef<string | null>(null);
  const agentBoardSelectionSignatureRef = useRef<string | null>(null);
  const agentBoardSelectedIdsSignatureRef = useRef<string>("");
  const [agentBoardSelectedIds, setAgentBoardSelectedIds] = useState<
    Readonly<Record<string, boolean>>
  >({});
  const generationTaskByElementIdRef = useRef<
    Map<string, GenerationTaskRecord>
  >(new Map());
  const isGenerationPlaceholder = useCallback(
    (id: string) => generationTaskByElementIdRef.current.has(id),
    [],
  );
  const highResImageLoadTimerRef = useRef<number | null>(null);
  const loadedPreviewImageFileIdsRef = useRef<Set<string>>(new Set());
  const loadingPreviewImageFileIdsRef = useRef<Set<string>>(new Set());
  const loadedOriginalImageFileIdsRef = useRef<Set<string>>(new Set());
  const loadingOriginalImageFileIdsRef = useRef<Set<string>>(new Set());
  const pendingImageFilesToAddRef = useRef<BinaryFileData[]>([]);
  const imageAssetThumbnailStoreRef = useRef<ImageAssetThumbnailStore | null>(
    null,
  );
  if (!imageAssetThumbnailStoreRef.current) {
    imageAssetThumbnailStoreRef.current = createImageAssetThumbnailStore();
  }
  const imageAssetThumbnailStore = imageAssetThumbnailStoreRef.current;
  const loadingImageAssetThumbnailKeysRef = useRef<Set<string>>(new Set());

  const selectionReferenceOriginalSceneActions = useMemo(
    () =>
      createSelectionReferenceOriginalSceneRendererActions({
        getProject: () => currentProjectRef.current,
        readOriginalAssets: (project, fileIds) =>
          readProjectImageAssets(project, fileIds, "original"),
      }),
    [readProjectImageAssets],
  );
  const projectClipboardRendererActions = useMemo(
    () =>
      createProjectClipboardRendererActions({
        getProject: () => currentProjectRef.current,
        writeProjectClipboard: desktopBridge.writeProjectClipboard,
        readProjectAssets: readProjectImageAssets,
        getFallbackCreatedAt: () => Date.now(),
      }),
    [desktopBridge.writeProjectClipboard, readProjectImageAssets],
  );
  const openQuickLookRef = useRef<((ids: string[]) => void) | null>(null);
  const canvasHudSigRef = useRef("");
  const [canvasHudState, setCanvasHudState] = useState<{
    items: CanvasFileOverlayItem[];
    viewport: CanvasViewportSnapshot | null;
    selectedIds: string[];
    selectionBounds?: SceneBounds | null;
  }>({ items: [], viewport: null, selectedIds: [] });
  const [currentProject, setCurrentProject] =
    useState<DesktopProjectBundle | null>(null);
  const presentationImageOptions = useMemo(
    () =>
      Object.values(currentProject?.imageRecords ?? {}).map((record) => ({
        id: record.fileId,
        name: record.displayName ?? record.sourceFileName ?? record.fileId,
      })),
    [currentProject?.imageRecords],
  );
  const [initialData, setInitialData] =
    useState<ExcalidrawInitialDataState | null>(null);
  const [deliveredIds, setDeliveredIds] = useState<string[]>([]);
  const [deliveryRefreshSeq, setDeliveryRefreshSeq] = useState(0);
  const pushDeliveredId = useCallback((id: string) => {
    setDeliveredIds((prev) => (prev.includes(id) ? prev : [...prev, id]));
    setDeliveryRefreshSeq((seq) => seq + 1);
  }, []);
  const dismissDelivery = useCallback(() => setDeliveredIds([]), []);
  const [agentBoardSelectionReference, setAgentBoardSelectionReference] =
    useState<GenerationReferencePayload | null>(null);
  const [providerConfiguration, setProviderConfiguration] =
    useState<ProviderConfigurationSnapshot | null>(null);
  const providerSettings = providerConfiguration?.providers ?? null;
  const agentBridgeConnectionStateController =
    useAgentBridgeConnectionStateController();
  const { status: agentBridgeStatus } =
    agentBridgeConnectionStateController.state;
  const { setStatus: setAgentBridgeStatus } =
    agentBridgeConnectionStateController.setters;
  const [appInfo, setAppInfo] = useState<DesktopAppInfo | null>(null);
  const [recentProjects, setRecentProjects] = useState<RecentProjectEntry[]>(
    [],
  );
  const [recentProjectsLoadStatus, setRecentProjectsLoadStatus] =
    useState<RecentProjectsLoadStatus>("loading");
  const [selectedRecord, setSelectedRecord] = useState<ImageRecord | null>(
    null,
  );
  const [selectedTask, setSelectedTask] = useState<GenerationTaskRecord | null>(
    null,
  );
  const selectedInspectorRendererActions =
    createSelectedInspectorRendererActions({
      getGenerationTasks: () => generationTaskByElementIdRef.current,
      setSelectedRecord,
      setSelectedTask,
    });
  const [sceneImageFileIds, setSceneImageFileIds] = useState<string[]>([]);
  const {
    browsing,
    split: workspaceSplit,
    restoreCanvas,
    locateImage,
    locateElement,
    workspace,
  } = useImageBrowseMode(
    currentProject?.projectPath ?? null,
    excalidrawAPIRef,
    isDesktopProjectRenderer ? canvasContainerRef : undefined,
  );
  const split = workspaceSplit && isDesktopProjectRenderer;
  const readImageOriginal = useCallback(
    async (fileId: string) => {
      const project = currentProjectRef.current;
      if (!project) {
        return undefined;
      }
      const assets = await readProjectImageAssets(
        project,
        [fileId],
        "original",
      );
      return assets.find((asset) => asset.fileId === fileId);
    },
    [readProjectImageAssets],
  );
  const [generateRequest, setGenerateRequest] = useState(() =>
    buildDefaultGenerationRequest(
      null,
      rememberedGenerationModelSelectionRef.current,
    ),
  );
  const [loadingProject, setLoadingProject] = useState(false);
  const [projectRoomReady, setProjectRoomReady] = useState(false);
  const [agentConnectionEnded, setAgentConnectionEnded] = useState(false);
  const [agentBoardRefreshRequired, setAgentBoardRefreshRequired] =
    useState(false);

  useEffect(() => {
    if (!isAgentBrowserRoute) {
      return;
    }
    const handleRoomSessionExpired = () => {
      setProjectRoomReady(false);
      setProjectRoomError(null);
      setAgentBoardRefreshRequired(true);
    };
    window.addEventListener(
      AGENT_BOARD_ROOM_SESSION_EXPIRED_EVENT,
      handleRoomSessionExpired,
    );
    return () => {
      window.removeEventListener(
        AGENT_BOARD_ROOM_SESSION_EXPIRED_EVENT,
        handleRoomSessionExpired,
      );
    };
  }, [isAgentBrowserRoute]);
  const [projectRoomParticipants, setProjectRoomParticipants] = useState<
    ProjectRoomParticipant[]
  >([]);
  const projectRoomCollaborators = useMemo(
    () => createProjectRoomCollaborators(projectRoomParticipants),
    [projectRoomParticipants],
  );
  const applyProjectRoomCollaborators = useCallback(
    (api: ExcalidrawImperativeAPI | null) => {
      if (!api) {
        return;
      }
      api.updateScene({
        collaborators: projectRoomCollaborators,
        captureUpdate: CaptureUpdateAction.NEVER,
      });
    },
    [projectRoomCollaborators],
  );
  useEffect(() => {
    applyProjectRoomCollaborators(excalidrawAPIRef.current);
  }, [applyProjectRoomCollaborators]);
  const [savingProviders, setSavingProviders] = useState(false);
  const providerSettingsRendererActions = useMemo(
    () =>
      createProviderSettingsRendererActions({
        saveProviderSettings: desktopBridge.saveProviderSettings,
        deleteProviderSettings: desktopBridge.deleteProviderSettings,
        setProviderSettings: setProviderConfiguration,
        setSavingProviders,
      }),
    [
      desktopBridge.saveProviderSettings,
      desktopBridge.deleteProviderSettings,
      setProviderConfiguration,
      setSavingProviders,
    ],
  );
  const [pendingGenerationCount, setPendingGenerationCount] = useState(0);
  const [projectError, setProjectError] = useState<string | null>(null);
  const generationModelSelectionRendererActions = useMemo(
    () =>
      createGenerationModelSelectionRendererActions({
        selectionLockedRef: generationModelSelectionLockedRef,
        rememberedSelectionRef: rememberedGenerationModelSelectionRef,
        rememberSelection: (selection) => {
          const project = currentProjectRef.current;
          if (!project || !desktopBridge.saveProjectGenerationModelSelection) {
            return;
          }
          void desktopBridge
            .saveProjectGenerationModelSelection({
              projectPath: project.projectPath,
              selection,
            })
            .catch((error) => {
              setProjectError(
                error instanceof Error ? error.message : String(error),
              );
            });
        },
      }),
    [desktopBridge.saveProjectGenerationModelSelection],
  );
  useEffect(() => {
    const projectPath = currentProject?.projectPath ?? null;
    if (generationModelSelectionProjectPathRef.current !== projectPath) {
      generationModelSelectionProjectPathRef.current = projectPath;
      rememberedGenerationModelSelectionRef.current =
        currentProject?.project.generationModelSelection ?? null;
      generationModelSelectionLockedRef.current = Boolean(
        currentProject?.project.generationModelSelection,
      );
    }
    if (!providerConfiguration) {
      return;
    }
    const preferredSelection = resolvePreferredGenerationModelSelection({
      configuration: providerConfiguration,
      rememberedSelection: rememberedGenerationModelSelectionRef.current,
    });
    if (!preferredSelection) {
      return;
    }
    setGenerateRequest((current) => {
      if (
        current.provider === preferredSelection.provider &&
        current.model === preferredSelection.model
      ) {
        return current;
      }
      const next = buildDefaultGenerationRequest(
        providerConfiguration,
        preferredSelection,
      );
      return {
        ...next,
        prompt: current.prompt,
        promptParts: current.promptParts,
        promptReferences: current.promptReferences,
        reference: current.reference,
      };
    });
  }, [currentProject?.projectPath, providerConfiguration]);
  const [projectRoomError, setProjectRoomError] = useState<string | null>(null);
  const [resolvingProjectStorage, setResolvingProjectStorage] = useState(false);
  const resolveProjectStorage = async () => {
    const project = currentProjectRef.current;
    if (
      !project ||
      !desktopBridge.resolveProjectStorage ||
      resolvingProjectStorage
    )
      return;
    setResolvingProjectStorage(true);
    try {
      await projectRoomClientRef.current?.waitForSubmission();
      const result = await desktopBridge.resolveProjectStorage({
        projectPath: project.projectPath,
      });
      if (result.resolved) {
        setProjectRoomError(null);
        setProjectError(null);
      }
    } catch (error) {
      setProjectError(error instanceof Error ? error.message : String(error));
    } finally {
      setResolvingProjectStorage(false);
    }
  };
  const [agentBoardReconnectGeneration, setAgentBoardReconnectGeneration] =
    useState(0);
  const [stableBoardIntegrationStatus, setStableBoardIntegrationStatus] =
    useState<StableBoardIntegrationStatus | null>(null);
  const stableBoardPageNonceRef = useRef<string | null>(
    stableBoardId ? getOrCreateStableBoardPageNonce(stableBoardId) : null,
  );
  const pendingAgentBoardViewportRestoreRef =
    useRef<AgentBoardViewportState | null>(null);
  const [projectNotice, setProjectNotice] = useState<string | null>(null);
  const [projectHealthReport, setProjectHealthReport] =
    useState<ProjectHealthReport | null>(null);
  const [projectRepairReport, setProjectRepairReport] =
    useState<ProjectRepairReport | null>(null);
  const [projectHealthReportOpen, setProjectHealthReportOpen] = useState(false);
  const projectNoticeTimerRef = useRef<number | null>(null);
  const [generationError, setGenerationError] = useState<string | null>(null);
  const [generationErrorDetails, setGenerationErrorDetails] =
    useState<GenerationErrorDetails | null>(null);
  const [generationErrorDetailsOpen, setGenerationErrorDetailsOpen] =
    useState(false);
  const [generationErrorCopied, setGenerationErrorCopied] = useState(false);
  const clipboardTextRendererActions = useMemo(
    () =>
      createPlainTextClipboardRendererActions({
        failureMessage: copy.clipboard.writeFailed,
        onError: setProjectError,
      }),
    [setProjectError],
  );

  const getBoardInstruction =
    currentProject && !isAgentBrowserRoute
      ? async () => {
          const boardUrl = await desktopBridge.getStableAgentBoardUrl?.(
            currentProject.projectPath,
          );
          if (
            !boardUrl ||
            currentProjectRef.current?.projectPath !==
              currentProject.projectPath
          )
            throw new Error(copy.menu.boardAddressUnavailable);
          return buildAgentBoardLinkInstruction({
            boardUrl,
            instruction: copy.menu.boardLinkInstruction,
          });
        }
      : undefined;

  const [generationSession, setGenerationSession] = useState<{
    retryTask?: GenerationTaskRecord;
  } | null>(null);
  const [generationFocus, setGenerationFocus] = useState(0);
  const [startupError, setStartupError] = useState<string | null>(null);
  const [appSettingsOpen, setAppSettingsOpen] = useState(false);
  useEffect(() => {
    if (!isDesktopProjectRenderer || !appSettingsOpen) return;
    desktopBridge.setProjectSettingsVisible?.(true);
    return () => desktopBridge.setProjectSettingsVisible?.(false);
  }, [desktopBridge, isDesktopProjectRenderer, appSettingsOpen]);
  const [appSettingsCategory, setAppSettingsCategory] =
    useState<ApplicationSettingsCategory>("general");
  const [settingsRootId, setSettingsRootId] = useState<string>();
  const openDirectorySettings = (rootId?: string) => {
    setSettingsRootId(rootId);
    setAppSettingsCategory("linked-directories");
    setAppSettingsOpen(true);
  };
  const [appSettingsDirty, setAppSettingsDirty] = useState(false);
  const [appSettingsDiscardToken, setAppSettingsDiscardToken] = useState(0);
  const appUpdate = useAppUpdate(desktopBridge);
  const [assetDockOpen, setAssetDockOpen] = useState(false);
  const [isEditorInitializing, setIsEditorInitializing] = useState(false);
  const [projectRenderNonce, setProjectRenderNonce] = useState(0);
  const [inspectorDockOpen, setInspectorDockOpen] = useState(false);
  useEffect(
    () =>
      desktopBridge.onGenerationEnabledChanged?.((enabled) => {
        setProviderConfiguration(
          (current) => current && { ...current, composerVisible: enabled },
        );
        if (!enabled) setGenerationSession(null);
      }),
    [desktopBridge],
  );

  const generationEnabled =
    !isAgentBrowserRoute &&
    !!providerConfiguration &&
    providerConfiguration.composerVisible !== false;
  const generationActive = generationEnabled && !!generationSession && !browsing;

  useEffect(() => {
    const reference = generationActive
      ? readPendingSelection(
          latestSceneRef.current,
          removedSelectionReferenceSignatureRef.current,
          isGenerationPlaceholder,
        ).reference
      : null;
    setGenerateRequest((current) =>
      syncSelectionReferenceIntoRequest(current, reference),
    );
  }, [generationActive, isGenerationPlaceholder]);

  const [isImageCropping, setIsImageCropping] = useState(false);
  const [thumbnailMaintenance, setThumbnailMaintenance] =
    useState<ThumbnailMaintenanceState | null>(null);

  useEffect(() => {
    setIsImageCropping(false);
  }, [currentProject?.projectPath]);

  useEffect(() => {
    if (!appSettingsOpen) {
      appUpdate.resetTransientManualState();
    }
  }, [appSettingsOpen, appUpdate.resetTransientManualState]);

  useEffect(() => {
    const projectPath = currentProject?.projectPath ?? null;
    if (imageAssetThumbnailStore.getSnapshot().projectPath === projectPath) {
      return;
    }
    imageAssetThumbnailStore.reset(projectPath);
    loadingImageAssetThumbnailKeysRef.current.clear();
  }, [currentProject?.projectPath, imageAssetThumbnailStore]);

  const replaceImageAssetThumbnailPayloads = useCallback(
    (projectPath: string, assets: readonly ProjectAssetPayload[]) => {
      imageAssetThumbnailStore.replace(projectPath, assets);
    },
    [imageAssetThumbnailStore],
  );

  const applyImageAssetThumbnailPayloads = useCallback(
    (projectPath: string, assets: readonly ProjectAssetPayload[]) => {
      if (currentProjectRef.current?.projectPath !== projectPath) {
        return;
      }
      imageAssetThumbnailStore.merge(projectPath, assets);
    },
    [imageAssetThumbnailStore],
  );

  const loadVisibleImageAssetThumbnails = useCallback(
    async (fileIds: string[]) => {
      const project = currentProjectRef.current;
      if (!project || fileIds.length === 0) {
        return;
      }
      const projectPath = project.projectPath;
      imageAssetThumbnailStore.touch(projectPath, fileIds);
      const cached = imageAssetThumbnailStore.getSnapshot();
      const fileIdsToLoad = [...new Set(fileIds)].filter((fileId) => {
        const loadingKey = `${projectPath}\0${fileId}`;
        return (
          project.imageRecords[fileId] &&
          !(cached.projectPath === projectPath && cached.dataUrls[fileId]) &&
          !loadingImageAssetThumbnailKeysRef.current.has(loadingKey)
        );
      });
      if (fileIdsToLoad.length === 0) {
        return;
      }
      const loadingKeys = fileIdsToLoad.map(
        (fileId) => `${projectPath}\0${fileId}`,
      );
      loadingKeys.forEach((key) =>
        loadingImageAssetThumbnailKeysRef.current.add(key),
      );
      try {
        const assets = await readProjectImageAssets(
          project,
          fileIdsToLoad,
          "thumbnail",
          "read-through",
        );
        applyImageAssetThumbnailPayloads(projectPath, assets);
      } catch (error) {
        console.warn("[image-assets:thumbnail-load-failed]", error);
      } finally {
        loadingKeys.forEach((key) =>
          loadingImageAssetThumbnailKeysRef.current.delete(key),
        );
      }
    },
    [
      applyImageAssetThumbnailPayloads,
      imageAssetThumbnailStore,
      readProjectImageAssets,
    ],
  );

  const generationTrackingRendererActions =
    createGenerationTrackingRendererActions({
      setPendingJobs: (pendingJobs) => {
        pendingGenerationJobsRef.current = pendingJobs;
      },
      setGenerationTasks: (generationTasks) => {
        generationTaskByElementIdRef.current = generationTasks;
      },
      setPendingCount: setPendingGenerationCount,
    });

  useAgentBridgeStatusCurrentProjectSyncEffect({
    project: currentProject,
    applyBridgeStatus: setAgentBridgeStatus,
  });
  const selectedImageRelationship = useMemo(
    () =>
      buildSelectedImageRelationshipState({
        imageRecords: currentProject?.imageRecords,
        selectedRecord,
      }),
    [currentProject?.imageRecords, selectedRecord],
  );
  const imageAssetItems = useMemo(
    () =>
      buildImageAssetItems({
        imageRecords: currentProject?.imageRecords,
        sceneImageFileIds,
      }),
    [currentProject?.imageRecords, sceneImageFileIds],
  );
  const presentations = usePresentationLibrary(
    isDesktopProjectRenderer ? currentProject?.projectPath ?? null : null,
    desktopBridge.listHtmlPresentations,
    inspectorDockOpen ||
      workspace.state.panes.some(
        (pane) => pane.kind === "grid" && !pane.hidden,
      ),
    setProjectError,
  );
  const projectAssetItems = useMemo(
    () =>
      isDesktopProjectRenderer || isAgentBrowserRoute
        ? buildProjectAssetList(
            imageAssetItems,
            presentations.cards,
            presentations.files,
          )
        : imageAssetItems,
    [
      imageAssetItems,
      presentations.cards,
      presentations.files,
      isDesktopProjectRenderer,
      isAgentBrowserRoute,
    ],
  );

  const [inspectorHost, setInspectorHost] = useState<HTMLDivElement | null>(
    null,
  );
  const selectedPresentation = useMemo(
    () =>
      presentations.selected
        ? projectAssetItems.find(
            (asset) =>
              !("fileId" in asset) &&
              asset.asset === presentations.selected?.asset,
          )
        : undefined,
    [presentations.selected, projectAssetItems],
  );
  const selectedSource =
    canvasHudState.selectedIds.length === 1
      ? canvasHudState.items.find(
          (item) => item.sourceId && item.id === canvasHudState.selectedIds[0],
        )
      : undefined;
  const fileSelected =
    !!canvasHudState.selectionBounds ||
    (canvasHudState.selectedIds.length === 1 &&
      canvasHudState.items.some(
        (item) => item.id === canvasHudState.selectedIds[0],
      ));
  useEffect(() => {
    if (isDesktopProjectRenderer && !fileSelected) setInspectorDockOpen(false);
  }, [isDesktopProjectRenderer, fileSelected]);
  const inspectorId = selectedSource?.id ?? presentations.selected?.id;
  const inspectorTarget = useMemo(
    () =>
      inspectorHost && inspectorId
        ? { id: inspectorId, node: inspectorHost }
        : null,
    [inspectorHost, inspectorId],
  );

  const sceneImageFileIdsRendererActions =
    createSceneImageFileIdsRendererActions({
      setSceneImageFileIds,
    });

  const currentProjectUpdateRendererActions =
    createCurrentProjectUpdateRendererActions({
      getPreviousProject: () => currentProjectRef.current,
      setCurrentProjectRef: (nextProject) => {
        currentProjectRef.current = nextProject;
      },
      setCurrentProject,
      setProjectHealthReport,
      setProjectRepairReport,
      setProjectHealthReportOpen,
      notifyProjectState: (nextProject) => {
        notifyAgentBridgeProjectState({
          bridge,
          currentProject: nextProject,
        });
      },
      syncAgentBridgeStatus: (nextProject) => {
        applyAgentBridgeStatusCurrentProjectUpdate({
          project: nextProject,
          applyBridgeStatus: setAgentBridgeStatus,
        });
      },
    });
  const updateCurrentProject = currentProjectUpdateRendererActions.update;
  const droppedSvgs = useRef<File[]>([]);
  const registerImage = useStableCallback(async (file: File) => {
    const project = currentProjectRef.current;
    // Excalidraw creates a normalized File for SVG. Archive the original local bytes.
    if (file.type === "image/svg+xml") {
      const candidates = droppedSvgs.current.filter(
        (candidate) => candidate.name === file.name,
      );
      if (candidates.length) {
        const normalized = await file.text();
        for (const candidate of candidates) {
          if (normalizeSVG(await candidate.text()) === normalized) {
            droppedSvgs.current = droppedSvgs.current.filter(
              (other) => other !== candidate,
            );
            file = candidate;
            break;
          }
        }
      }
    }
    const record =
      project &&
      (await desktopBridge.copyDroppedImage?.(project.projectPath, file));
    if (!record) {
      const { generateIdFromFile } = await import(
        "@excalidraw/excalidraw/data/blob"
      );
      return generateIdFromFile(file);
    }
    const active = currentProjectRef.current;
    if (!active || active.projectPath !== project?.projectPath)
      throw new Error(copy.inspector.missingBoardElement);

    if (!active.imageRecords[record.fileId])
      updateCurrentProject({
        ...active,
        imageRecords: { ...active.imageRecords, [record.fileId]: record },
      });
    return record.fileId;
  });

  const currentProjectEditorInitializingRendererActions =
    createCurrentProjectEditorInitializingRendererActions({
      getCurrentRenderNonce: () => initializingRenderNonceRef.current,
      setCurrentRenderNonceRef: (renderNonce) => {
        initializingRenderNonceRef.current = renderNonce;
      },
      setInitializingRef: (initializing) => {
        isEditorInitializingRef.current = initializing;
      },
      setInitializing: setIsEditorInitializing,
      getEditorApi: () => excalidrawAPIRef.current,
      scheduleFallbackTimeout: (callback, delayMs) =>
        window.setTimeout(callback, delayMs),
      clearFallbackTimeout: (timerId) => window.clearTimeout(timerId),
    });

  const currentProjectOpenSequenceRendererActions =
    createCurrentProjectOpenSequenceRendererActions({
      getCurrentSequence: () => projectOpenSequenceRef.current,
      setCurrentSequenceRef: (sequence) => {
        projectOpenSequenceRef.current = sequence;
      },
    });

  const projectNoticeRendererActions = useMemo(
    () =>
      createTimedNoticeRendererActions({
        delayMs: 4200,
        getTimerId: () => projectNoticeTimerRef.current,
        clearTimer: (timerId) => window.clearTimeout(timerId),
        setTimerId: (timerId) => {
          projectNoticeTimerRef.current = timerId;
        },
        setNotice: setProjectNotice,
        scheduleTimeout: (callback, delayMs) =>
          window.setTimeout(callback, delayMs),
      }),
    [setProjectNotice],
  );

  const copyImagePaletteColor = async (hex: string) => {
    await clipboardTextRendererActions.copyWithSuccessNotice(
      hex,
      copy.imageColors.colorCopied(hex),
      projectNoticeRendererActions.show,
    );
  };

  const agentBrowserRuntimePublishRendererActions = useMemo(
    () =>
      createAgentBrowserRuntimePublishRendererActions({
        delayMs: 120,
        isEnabled: () => isAgentBrowserRoute,
        getProjectPath: () => currentProjectRef.current?.projectPath ?? null,
        getUpdatedAt: () => new Date().toISOString(),
        getLatestScene: () => latestSceneRef.current,
        getTimerId: agentRuntimeRefsController.actions.getStatePublishTimerId,
        clearTimer: (timerId) => window.clearTimeout(timerId),
        setTimerId: agentRuntimeRefsController.actions.setStatePublishTimerId,
        scheduleTimeout: (callback, delayMs) =>
          window.setTimeout(callback, delayMs),
        publishRuntimeState: (state) =>
          projectRoomClientRef.current?.updateParticipantSelection(state) ??
          Promise.resolve(),
      }),
    [agentRuntimeRefsController.actions, isAgentBrowserRoute],
  );

  useEffect(() => {
    if (!isAgentBrowserRoute || !stableBoardId) {
      return;
    }

    const modelContext = (
      document as Document & { modelContext?: ModelContextLike }
    ).modelContext;
    return registerAgentBoardWebMcpTools({
      modelContext,
      runtime: {
        getState: () => ({
          isAgentBoardRoute: isAgentBrowserRoute,
          stableBoardId,
          integrationStatus: stableBoardIntegrationStatus,
          projectRoomReady,
          refreshRequired: agentBoardRefreshRequired,
          project: currentProjectRef.current,
          scene: latestSceneRef.current,
          editorReady: Boolean(excalidrawAPIRef.current),
        }),
        locateElement: (input) => {
          const api = excalidrawAPIRef.current;
          const activeProject = currentProjectRef.current;
          if (!api || !activeProject) {
            throw new Error("Agent Board 当前未就绪。");
          }
          const result = locateAgentSceneElement({
            api,
            imageRecords: activeProject.imageRecords,
            ...input,
          });
          latestSceneRef.current = {
            elements: api.getSceneElementsIncludingDeleted(),
            appState: api.getAppState(),
            files: api.getFiles(),
          };
          agentBrowserRuntimePublishRendererActions.schedule(
            latestSceneRef.current,
          );
          return result;
        },
        selectElements: (input) => {
          const api = excalidrawAPIRef.current;
          if (!api || !currentProjectRef.current) {
            throw new Error("Agent Board 当前未就绪。");
          }
          const result = selectAgentSceneElements({ api, ...input });
          latestSceneRef.current = {
            elements: api.getSceneElementsIncludingDeleted(),
            appState: api.getAppState(),
            files: api.getFiles(),
          };
          agentBrowserRuntimePublishRendererActions.schedule(
            latestSceneRef.current,
          );
          return result;
        },
      },
    });
  }, [
    agentBoardRefreshRequired,
    agentBrowserRuntimePublishRendererActions,
    Boolean(currentProject),
    editorApiReadyVersion,
    isAgentBrowserRoute,
    isEditorInitializing,
    projectRoomReady,
    stableBoardId,
    stableBoardIntegrationStatus,
  ]);

  const queuedExcalidrawBinaryFilesRendererActions = useMemo(
    () =>
      createQueuedExcalidrawBinaryFilesRendererActions({
        getQueuedFiles: () => pendingImageFilesToAddRef.current,
        setQueuedFiles: (files) => {
          pendingImageFilesToAddRef.current = files;
        },
        getReplaceFiles: () => {
          const api = excalidrawAPIRef.current;
          return api ? (files) => api.replaceFiles(files) : null;
        },
      }),
    [],
  );

  const projectMaintenanceActionStateApplier =
    createProjectMaintenanceActionStateRendererApplier<DesktopProjectBundle>({
      setProjectHealthReport,
      setProjectHealthReportOpen,
      setProjectRepairReport,
      setThumbnailMaintenance,
      updateCurrentProject,
      setProjectError,
      showProjectNotice: projectNoticeRendererActions.show,
      clearProjectNotice: projectNoticeRendererActions.clear,
    });

  const projectAssetSceneApplyRendererAction = useMemo(
    () =>
      createDesktopProjectAssetSceneApplyRendererAction({
        getActiveProject: () => currentProjectRef.current,
        getLatestScene: () => latestSceneRef.current,
        getFallbackCreatedAt: () => Date.now(),
        getEditorApi: () => excalidrawAPIRef.current,
        queueFiles: queuedExcalidrawBinaryFilesRendererActions.queue,
        setLatestScene: (scene) => {
          latestSceneRef.current = scene;
        },
      }),
    [queuedExcalidrawBinaryFilesRendererActions],
  );

  const projectThumbnailAssetRefreshRendererActions =
    createProjectThumbnailAssetRefreshRendererActions<DesktopProjectBundle>({
      getLoadedPreviewFileIds: () => loadedPreviewImageFileIdsRef.current,
      getLoadedOriginalFileIds: () => loadedOriginalImageFileIdsRef.current,
      readThumbnailAssets: ({ project, fileIds }) =>
        desktopBridge.readProjectAssetPayloads({
          projectPath: project.projectPath,
          fileIds,
          rendition: "thumbnail",
          thumbnailMode: "cache-only",
        }),
      applyThumbnailAssetsToScene: (project, assets) => {
        applyImageAssetThumbnailPayloads(project.projectPath, assets);
        return projectAssetSceneApplyRendererAction(project, assets);
      },
    });

  const projectThumbnailRebuildRendererActions =
    createProjectThumbnailRebuildRendererActions({
      getActiveProject: () => currentProjectRef.current,
      getLoadedPreviewFileIds: () => loadedPreviewImageFileIdsRef.current,
      getLoadedOriginalFileIds: () => loadedOriginalImageFileIdsRef.current,
      rebuildProjectThumbnails: desktopBridge.rebuildProjectThumbnails,
      readThumbnailAssets: ({ project, fileIds }) =>
        desktopBridge.readProjectAssetPayloads({
          projectPath: project.projectPath,
          fileIds,
          rendition: "thumbnail",
          thumbnailMode: "cache-only",
        }),
      applyThumbnailAssetsToScene: (project, assets) => {
        applyImageAssetThumbnailPayloads(project.projectPath, assets);
        return projectAssetSceneApplyRendererAction(project, assets);
      },
      applyThumbnailMaintenance: setThumbnailMaintenance,
    });

  const [imageRenditionRuntime] = useState(createImageRenditionRuntime);
  const diagnosticProjectPath = currentProject?.projectPath;
  useEffect(() => {
    const ownerWindow = appRootRef.current?.ownerDocument.defaultView;
    if (!diagnosticProjectPath || !ownerWindow) return;
    const snapshot = () => imageRenditionRuntime.getDiagnostics?.() ?? null;
    Object.defineProperty(ownerWindow, "corestudioImageRenditionSnapshot", {
      value: snapshot,
      configurable: true,
    });
    return () => {
      Reflect.deleteProperty(ownerWindow, "corestudioImageRenditionSnapshot");
    };
  }, [diagnosticProjectPath, imageRenditionRuntime]);
  const visibleImageRenditionLoadRendererActions = useMemo(
    () =>
      createVisibleImageRenditionLoadRendererActions({
        runtime: imageRenditionRuntime,
        delayMs: IMAGE_HIGH_RES_LOAD_DEBOUNCE_MS,
        getProject: () => currentProjectRef.current,
        getSceneReader: () => excalidrawAPIRef.current,
        getDevicePixelRatio: () => window.devicePixelRatio,
        getLatestScene: () => latestSceneRef.current,
        getTimerId: () => highResImageLoadTimerRef.current,
        clearTimer: (timerId) => window.clearTimeout(timerId),
        setTimerId: (timerId) => {
          highResImageLoadTimerRef.current = timerId;
        },
        scheduleTimeout: (callback, delayMs) =>
          window.setTimeout(callback, delayMs),
        getLoadedPreviewFileIds: () => loadedPreviewImageFileIdsRef.current,
        getLoadingPreviewFileIds: () => loadingPreviewImageFileIdsRef.current,
        getLoadedOriginalFileIds: () => loadedOriginalImageFileIdsRef.current,
        getLoadingOriginalFileIds: () => loadingOriginalImageFileIdsRef.current,
        setLoadedPreviewFileIds: (fileIds) => {
          loadedPreviewImageFileIdsRef.current = fileIds;
        },
        setLoadingPreviewFileIds: (fileIds) => {
          loadingPreviewImageFileIdsRef.current = fileIds;
        },
        setLoadedOriginalFileIds: (fileIds) => {
          loadedOriginalImageFileIdsRef.current = fileIds;
        },
        setLoadingOriginalFileIds: (fileIds) => {
          loadingOriginalImageFileIdsRef.current = fileIds;
        },
        setLatestScene: (scene) => {
          latestSceneRef.current = scene;
        },
        readAssets: ({ project, rendition, fileIds }) =>
          readProjectImageAssets(project, fileIds, rendition),
        applyAssetsToScene: (project, assets) => {
          const thumbnails = assets.filter(
            (asset) =>
              asset.rendition === "thumbnail" ||
              asset.rendition === "placeholder",
          );
          if (thumbnails.length > 0) {
            applyImageAssetThumbnailPayloads(project.projectPath, thumbnails);
          }
          return projectAssetSceneApplyRendererAction(project, assets);
        },
      }),
    [
      applyImageAssetThumbnailPayloads,
      imageRenditionRuntime,
      readProjectImageAssets,
      projectAssetSceneApplyRendererAction,
    ],
  );

  const projectRepairSceneRefreshRendererActions =
    createDesktopProjectRepairSceneRefreshRendererActions({
      getActiveProject: () => currentProjectRef.current,
      getCurrentFiles: () =>
        excalidrawAPIRef.current?.getFiles() ??
        latestSceneRef.current?.files ??
        {},
      getFallbackCreatedAt: () => Date.now(),
      readProjectAssets: (input) =>
        desktopBridge.readProjectAssetPayloads(input),
      getEditorApi: () => excalidrawAPIRef.current,
      queueFiles: queuedExcalidrawBinaryFilesRendererActions.queue,
      setLatestScene: (scene) => {
        latestSceneRef.current = scene;
      },
      updateSceneImageFileIds: sceneImageFileIdsRendererActions.update,
      scheduleVisibleImageRenditionLoad:
        visibleImageRenditionLoadRendererActions.schedule,
      updateCurrentProject,
      updateSelectedInspector: selectedInspectorRendererActions.update,
    });

  const projectMaintenanceRendererActions =
    createProjectMaintenanceRendererActions({
      getProject: () => currentProjectRef.current,
      getActiveProject: () => currentProjectRef.current,
      getLoadedPreviewFileIds: () => loadedPreviewImageFileIdsRef.current,
      getLoadedOriginalFileIds: () => loadedOriginalImageFileIdsRef.current,
      repairProjectThumbnails: desktopBridge.rebuildProjectThumbnails,
      inspectProjectHealth: desktopBridge.inspectProjectHealth,
      cleanProjectCache: desktopBridge.cleanProjectCache,
      messages: copy.projectRepair,
      refreshThumbnailAssets: async ({ project, fileIds }) => {
        await projectThumbnailAssetRefreshRendererActions.refresh({
          project,
          fileIds,
        });
      },
      refreshSceneFromRepair: projectRepairSceneRefreshRendererActions.refresh,
      applyState: projectMaintenanceActionStateApplier,
    });

  const projectImageStateResetRendererActions =
    createProjectImageStateResetRendererActions({
      resetImageRenditionTracking:
        visibleImageRenditionLoadRendererActions.resetTracking,
      resetQueuedFiles: queuedExcalidrawBinaryFilesRendererActions.reset,
      resetThumbnailMaintenance:
        projectMaintenanceRendererActions.resetThumbnailMaintenance,
    });

  const viewportChangeRendererActions = useMemo(
    () =>
      createViewportChangeRendererActions({
        getScene: () => latestSceneRef.current,
        getSceneReader: () => excalidrawAPIRef.current ?? {},
        recordViewportChange: (scrollX, scrollY, zoom) => {
          if (stableBoardId && !isEditorInitializingRef.current) {
            writeAgentBoardViewportState(
              stableBoardId,
              {
                scrollX,
                scrollY,
                zoom,
              },
              {
                pageNonce: stableBoardPageNonceRef.current,
              },
            );
          }
        },
        setLatestScene: (scene) => {
          latestSceneRef.current = scene;
        },
        scheduleVisibleImageRenditionLoad:
          visibleImageRenditionLoadRendererActions.schedule,
        scheduleAgentBrowserRuntimeStatePublish:
          agentBrowserRuntimePublishRendererActions.schedule,
      }),
    [
      stableBoardId,
      visibleImageRenditionLoadRendererActions,
      agentBrowserRuntimePublishRendererActions,
    ],
  );

  const desktopStartupRendererActions = createDesktopStartupRendererActions({
    getBridge: () => bridge,
    isGenerationModelSelectionLocked: () =>
      generationModelSelectionLockedRef.current,
    getRememberedGenerationModelSelection: () =>
      rememberedGenerationModelSelectionRef.current,
    setProviderSettings: setProviderConfiguration,
    setGenerateRequest,
    setStartupError,
    setRecentProjects,
    setRecentProjectsLoadStatus,
    setProjectError,
    setAppInfo,
  });

  const agentBridgeStatusRendererActions =
    createAgentBridgeStatusRendererActions({
      getBridge: () => bridge,
      getCurrentProject: () => currentProjectRef.current,
      getIsAgentBrowserRoute: () => isAgentBrowserRoute,
      getFallbackBoardUrl: () =>
        isAgentBrowserRoute ? window.location.href : null,
      applyBridgeStatus: setAgentBridgeStatus,
      resetAutoOpenProjectPath: () => undefined,
      refreshDesktopStartupState:
        desktopStartupRendererActions.refreshAgentBrowser,
      updateCurrentProject,
      showError: setProjectError,
    });

  const generationErrorRendererActions = createGenerationErrorRendererActions({
    applyState: createGenerationErrorStateApplier({
      setError: setGenerationError,
      setDetails: setGenerationErrorDetails,
      setDetailsOpen: setGenerationErrorDetailsOpen,
      setCopied: setGenerationErrorCopied,
    }),
    getDetails: () => generationErrorDetails,
    setDetailsCopied: setGenerationErrorCopied,
    getTask: () => selectedTask,
    copyText: clipboardTextRendererActions.copy,
  });

  const generationRequestRendererActions =
    createGenerationRequestRendererActions({
      getProviderSettings: () => providerSettings,
      setGenerateRequest,
    });

  function focusGenerationInput() {
    setGenerationFocus((token) => token + 1);
  }

  const generateDialogReferenceRendererActions =
    createGenerateDialogReferenceRendererActions({
      getScene: () =>
        getVisualGenerationScene(
          latestSceneRef.current,
          isGenerationPlaceholder,
        ),
      getImageRecords: () => currentProjectRef.current?.imageRecords || null,
      setRemovedSelectionReferenceSignature: (signature) => {
        removedSelectionReferenceSignatureRef.current = signature;
      },
      getCurrentRequest: () => generateRequest,
      getProviderSettings: () => providerSettings,
      updateGenerateRequest: setGenerateRequest,
      loadOriginalScene: selectionReferenceOriginalSceneActions.load,
    });

  const imageAssetRendererActions = createImageAssetRendererActions({
    getSelectedRecord: () => selectedRecord,
    copyText: clipboardTextRendererActions.copy,
  });

  const imageRecordLocatorRendererActions =
    createImageRecordLocatorRendererActions({
      getApi: () => excalidrawAPIRef.current,
      getImageRecords: () => currentProjectRef.current?.imageRecords,
      setProjectError,
      showProjectNotice: projectNoticeRendererActions.show,
      clearProjectNotice: projectNoticeRendererActions.clear,
    });

  const agentBrowserBridgeStatusRetryLoopRendererActions =
    createAgentBrowserBridgeStatusRetryLoopRendererActions({
      refreshConnection: ({ canApply }) =>
        agentBridgeStatusRendererActions.refreshBrowserConnection({
          refreshDesktopStartupState: isAgentProjectSelectionRoute
            ? desktopStartupRendererActions.refreshAgentBrowser
            : desktopStartupRendererActions.loadAll,
          canApply,
        }),
      scheduleTimeout: (callback, delayMs) =>
        window.setTimeout(callback, delayMs),
      clearTimeout: (timerId) => window.clearTimeout(timerId),
    });

  const appStartupLifecycleRendererActions =
    createAppStartupLifecycleRendererActions({
      getNotifyRendererReady: () => bridge?.notifyRendererReady,
      getIsAgentBrowserRoute: () => isAgentBrowserRoute,
      getIsProjectRoomRoute: () =>
        isAgentBrowserRoute && !isAgentProjectSelectionRoute,
      loadDesktopStartupState: isAgentProjectSelectionRoute
        ? () => {
            void desktopStartupRendererActions.refreshAgentBrowser();
          }
        : desktopStartupRendererActions.loadAll,
      startAgentBrowserBridgeStatusRetryLoop:
        agentBrowserBridgeStatusRetryLoopRendererActions.start,
    });

  const appUnmountCleanupRendererActions =
    createAppUnmountCleanupRendererActions({
      clearProjectNoticeTimer: projectNoticeRendererActions.clearTimer,
      clearVisibleImageRenditionLoadTimer:
        visibleImageRenditionLoadRendererActions.clearTimer,
      clearAgentBrowserRuntimePublishTimer:
        agentBrowserRuntimePublishRendererActions.clearTimer,
    });

  useDesktopStartupWiring({
    bridge,
    appStartupLifecycleRendererActions,
    appUnmountCleanupRendererActions,
  });

  useEffect(() => {
    return currentProjectEditorInitializingRendererActions.startFallbackClear({
      isEditorInitializing,
      renderNonce: projectRenderNonce,
    });
  }, [isEditorInitializing, projectRenderNonce]);

  const waitForCurrentProjectSubmission = async () => {
    await projectRoomClientRef.current?.waitForSubmission();
  };

  const currentProjectBundleOpenRendererActions =
    createCurrentProjectBundleOpenRendererActions({
      beginProjectOpen: currentProjectOpenSequenceRendererActions.begin,
      isCurrentProjectOpen: currentProjectOpenSequenceRendererActions.isCurrent,
      flushProjectRoom: waitForCurrentProjectSubmission,
      getDevicePixelRatio: () => window.devicePixelRatio,
      getFallbackCreatedAt: () => Date.now(),
      readProjectAssets: (input) =>
        desktopBridge.readProjectAssetPayloads(input),
      setLoadingProject,
      setProjectError,
      clearProjectNotice: projectNoticeRendererActions.clear,
      formatSaveBeforeOpenError: formatProjectSaveBeforeOpenError,
      formatOpenError: formatProjectOpenError,
      resetImageRenditionState: projectImageStateResetRendererActions.reset,
      setThumbnailMaintenance,
      markImageAssetRenditionsLoaded:
        visibleImageRenditionLoadRendererActions.markLoaded,
      applyInitialImageAssetThumbnails: replaceImageAssetThumbnailPayloads,
      projectRenderNonceRef,
      editorApiRef: excalidrawAPIRef,
      updateEditorInitializing:
        currentProjectEditorInitializingRendererActions.update,
      updateCurrentProject,
      setInitialData,
      setProjectRenderNonce,
      latestSceneRef,
      updateSceneImageFileIds: sceneImageFileIdsRendererActions.update,
      scheduleVisibleImageRenditionLoad:
        visibleImageRenditionLoadRendererActions.schedule,
      lastCanvasPointerRef,
      setSelectedRecord,
      setSelectedTask,
      lastBatchBoundsRef,
      resetGenerationTrackingState: generationTrackingRendererActions.reset,
      safeModeOpenedMessage: copy.projectRepair.safeModeOpened,
      showProjectNotice: projectNoticeRendererActions.show,
      rebuildMissingThumbnails:
        projectThumbnailRebuildRendererActions.rebuildMissing,
      loadRecentProjectsState: desktopStartupRendererActions.loadRecentProjects,
    });
  const openProjectBundle = async (
    bundle: DesktopProjectBundle | null,
    sequence?: number,
  ) => currentProjectBundleOpenRendererActions.open(bundle, sequence);

  const projectViewClearRendererActions = createProjectViewClearRendererActions(
    {
      beginProjectOpen: currentProjectOpenSequenceRendererActions.begin,
      editorApiRef: excalidrawAPIRef,
      latestSceneRef,
      setSceneImageFileIds,
      updateCurrentProject,
      setInitialData,
      updateEditorInitializing:
        currentProjectEditorInitializingRendererActions.update,
      setSelectedRecord,
      setSelectedTask,
      lastCanvasPointerRef,
      lastBatchBoundsRef,
      resetGenerationTrackingState: generationTrackingRendererActions.reset,
      resetImageRenditionState: projectImageStateResetRendererActions.reset,
    },
  );

  const projectRenderBoundaryRendererActions =
    createCurrentProjectRenderBoundaryRendererActions({
      getCurrentProject: () => currentProjectRef.current,
      logError: console.error,
      updateEditorInitializing:
        currentProjectEditorInitializingRendererActions.update,
      clearProjectViewState: projectViewClearRendererActions.clear,
    });

  const currentProjectEditorReadyRendererActions =
    createCurrentProjectEditorReadyRendererActions<
      ExcalidrawImperativeAPI,
      AppSceneSnapshot,
      number
    >({
      getCurrentRenderNonce: () => projectRenderNonceRef.current,
      getLatestScene: () => latestSceneRef.current,
      setEditorApi: (api) => {
        excalidrawAPIRef.current = api;
        setEditorApiReadyVersion((current) => current + 1);
      },
      flushQueuedImageFilesToCanvas:
        queuedExcalidrawBinaryFilesRendererActions.flush,
      scheduleVisibleImageRenditionLoad:
        visibleImageRenditionLoadRendererActions.schedule,
      requestAnimationFrame: window.requestAnimationFrame,
      scheduleTimeout: (callback, delayMs) =>
        window.setTimeout(callback, delayMs),
      clearInitializing: (nextRenderNonce) => {
        currentProjectEditorInitializingRendererActions.update(
          false,
          nextRenderNonce,
        );
      },
    });

  const activeAgentProjectPathRendererActions =
    createActiveAgentProjectPathRendererActions({
      getActiveProjectPath: () => currentProjectRef.current?.projectPath,
    });

  const generatedImageSceneInsertRendererActions =
    createGeneratedImageSceneInsertRendererActions({
      getEditorApi: () => excalidrawAPIRef.current,
      getActiveProject: () => currentProjectRef.current,
      assertActiveProject:
        activeAgentProjectPathRendererActions.assertActiveProject,
      getPreviousBatchBounds: () => lastBatchBoundsRef.current,
      setPreviousBatchBounds: (bounds) => {
        lastBatchBoundsRef.current = bounds;
      },
      setActiveProject: updateCurrentProject,
      flushProjectRoom: waitForCurrentProjectSubmission,
      getFallbackCreatedAt: () => Date.now(),
    });

  const pendingGenerationCanvasRendererActions =
    createPendingGenerationCanvasRendererActions({
      getEditorApi: () => excalidrawAPIRef.current,
      getActiveProject: () => currentProjectRef.current,
      assertActiveProject:
        activeAgentProjectPathRendererActions.assertActiveProject,
      getFallbackReferenceScene: () => latestSceneRef.current,
      getLastCanvasPointer: () => lastCanvasPointerRef.current,
      getPreviousBatchBounds: () => lastBatchBoundsRef.current,
      setPreviousBatchBounds: (bounds) => {
        lastBatchBoundsRef.current = bounds;
      },
      getGenerationTasks: () => generationTaskByElementIdRef.current,
      setGenerationTasks: (generationTasks) => {
        generationTaskByElementIdRef.current = generationTasks;
      },
    });

  const projectImageAssetPersistenceRendererActions =
    createProjectImageAssetPersistenceRendererActions({
      getActiveProject: () => currentProjectRef.current,
      imageWritebackBridge: desktopBridge,
      persistImageAssets: desktopBridge.persistImageAssets,
      setActiveProject: updateCurrentProject,
    });

  const beginProjectImageWritebackForRoom = async (
    input: Parameters<
      typeof projectImageAssetPersistenceRendererActions.beginProjectImageWriteback
    >[0],
  ) => {
    projectRoomAssetTransactionDepthRef.current += 1;
    const writeback = await projectImageAssetPersistenceRendererActions
      .beginProjectImageWriteback(input)
      .catch((error) => {
        projectRoomAssetTransactionDepthRef.current = Math.max(
          0,
          projectRoomAssetTransactionDepthRef.current - 1,
        );
        throw error;
      });
    let finished = false;
    const finish = () => {
      if (finished) {
        return;
      }
      finished = true;
      projectRoomAssetTransactionDepthRef.current = Math.max(
        0,
        projectRoomAssetTransactionDepthRef.current - 1,
      );
    };
    return {
      ...writeback,
      async commit() {
        try {
          await writeback.commit();
        } finally {
          finish();
        }
      },
      async rollback() {
        try {
          return await writeback.rollback();
        } finally {
          finish();
        }
      },
    };
  };

  const builtinGenerationJobCompletionRendererActions =
    createBuiltinGenerationJobCompletionRendererActions<
      readonly ExcalidrawElement[],
      AppState,
      BinaryFiles
    >({
      getActiveProject: () => currentProjectRef.current,
      beginProjectImageWriteback: beginProjectImageWritebackForRoom,
      isSlotActive: (slot) => {
        const elements =
          excalidrawAPIRef.current?.getSceneElementsIncludingDeleted();
        if (!elements) {
          return false;
        }
        const liveElementIds = new Set(
          elements
            .filter((element) => !element.isDeleted)
            .map((element) => element.id),
        );
        return (
          liveElementIds.has(slot.frameId) && liveElementIds.has(slot.labelId)
        );
      },
      replaceSlot: pendingGenerationCanvasRendererActions.replaceSlot,
      markSlotFailed: pendingGenerationCanvasRendererActions.markFailed,
      getCanvasSnapshot: () => {
        const activeApi = excalidrawAPIRef.current;
        if (!activeApi) {
          return null;
        }
        return {
          elements: activeApi.getSceneElementsIncludingDeleted(),
          appState: activeApi.getAppState(),
          files: activeApi.getFiles(),
        };
      },
      restoreCanvasSnapshot: (snapshot) => {
        const activeApi = excalidrawAPIRef.current;
        if (!activeApi) {
          throw new Error(
            "CoreStudio 画板还没有准备好，无法恢复 placeholder 快照。",
          );
        }
        activeApi.updateScene({
          elements: snapshot.elements,
          appState: snapshot.appState,
          captureUpdate: CaptureUpdateAction.NEVER,
        });
        latestSceneRef.current = snapshot;
      },
      setScene: (scene) => {
        latestSceneRef.current = scene;
      },
      updateSceneImageFileIds: sceneImageFileIdsRendererActions.update,
      scheduleVisibleImageRenditionLoad:
        visibleImageRenditionLoadRendererActions.schedule,
      flushProjectRoom: (options) => flushProjectRoom(options),
    });

  const canvasSceneChangeRendererActions =
    createCanvasSceneChangeRendererActions<
      readonly ExcalidrawElement[],
      AppState,
      BinaryFiles
    >({
      generationActive,
      isGenerationPlaceholder,
      getActiveProject: () => currentProjectRef.current,
      getRemovedSelectionReferenceSignature: () =>
        removedSelectionReferenceSignatureRef.current,
      setRemovedSelectionReferenceSignature: (signature) => {
        removedSelectionReferenceSignatureRef.current = signature;
      },
      setLatestScene: (scene) => {
        latestSceneRef.current = scene;
        presentations.update(scene.elements, scene.appState.selectedElementIds);
        if (isAgentBrowserRoute) {
          const nextIds = scene.appState.selectedElementIds ?? {};
          const sig = Object.keys(nextIds)
            .filter((key) => nextIds[key])
            .sort()
            .join(",");
          if (sig !== agentBoardSelectedIdsSignatureRef.current) {
            agentBoardSelectedIdsSignatureRef.current = sig;
            setAgentBoardSelectedIds({ ...nextIds });
          }
        }
      },
      updateSceneImageFileIds: sceneImageFileIdsRendererActions.update,
      scheduleVisibleImageRenditionLoad:
        visibleImageRenditionLoadRendererActions.schedule,
      scheduleAgentBrowserRuntimeStatePublish:
        agentBrowserRuntimePublishRendererActions.schedule,
      updateSelectionReference: isAgentBrowserRoute
        ? ({ signature, getReference }) => {
            if (signature !== agentBoardSelectionSignatureRef.current) {
              agentBoardSelectionSignatureRef.current = signature;
              setAgentBoardSelectionReference(getReference());
            }
          }
        : undefined,
      setGenerateRequest,
      updateSelectedInspector: selectedInspectorRendererActions.update,
    });

  const ensureProjectRoomAssetsForElements = async (
    elements: readonly ProjectRoomSceneElement[],
    files: Record<string, unknown>,
  ) => {
    const project = currentProjectRef.current;
    if (!project) {
      return;
    }
    return projectImageAssetPersistenceRendererActions.persistUnknownCanvasImages(
      project,
      elements as ExcalidrawElement[],
      files as BinaryFiles,
    );
  };

  const hydrateImageRecords = async (
    project: DesktopProjectBundle,
    fileIds: string[],
  ) => {
    const currentFiles =
      excalidrawAPIRef.current?.getFiles() ??
      latestSceneRef.current?.files ??
      {};
    const missingFileIds = fileIds.filter((fileId) => !currentFiles[fileId]);
    if (missingFileIds.length === 0) {
      return fileIds;
    }

    const assets = await readProjectImageAssets(
      project,
      missingFileIds,
      missingFileIds.length <= 4 ? "preview" : "thumbnail",
    );
    const thumbnails = assets.filter(
      (asset) =>
        asset.rendition === "thumbnail" || asset.rendition === "placeholder",
    );
    if (thumbnails.length > 0) {
      applyImageAssetThumbnailPayloads(project.projectPath, thumbnails);
    }
    const applied = projectAssetSceneApplyRendererAction(project, assets);
    if (!applied) {
      return fileIds.filter((fileId) => !missingFileIds.includes(fileId));
    }

    const hydratedFileIds = assets.map((asset) => asset.fileId);
    visibleImageRenditionLoadRendererActions.markLoaded(assets);
    return [
      ...fileIds.filter((fileId) => !missingFileIds.includes(fileId)),
      ...hydratedFileIds,
    ];
  };

  const onCanvasImages = useMemo(
    () => new Set(sceneImageFileIds),
    [sceneImageFileIds],
  );
  const assetPlacement = useProjectAssetPlacement({
    project: isDesktopProjectRenderer
      ? currentProject?.projectPath ?? null
      : null,
    items: projectAssetItems,
    records: currentProject?.imageRecords ?? {},
    apiRef: excalidrawAPIRef,
    hydrate: async (ids) => {
      const project = currentProjectRef.current;
      return project ? hydrateImageRecords(project, ids) : [];
    },
    notify: projectNoticeRendererActions.show,
    locateImage,
    locateElement,
  });
  const linked = useLinkedDirectories({
    bridge: desktopBridge,
    project: isDesktopProjectRenderer
      ? currentProject?.projectPath ?? null
      : null,
    apiRef: excalidrawAPIRef,
    items: canvasHudState.items,
    selectedIds: canvasHudState.selectedIds,
    notify: projectNoticeRendererActions.show,
    onRefresh: presentations.refresh,
    returnCanvas: restoreCanvas,
    getOffsets: () => ({ left: 36, right: 36, top: 48, bottom: 88 }),
    onLocate: locateElement,
    hydrate: async (id) => {
      const project = currentProjectRef.current;
      return (
        !!project && (await hydrateImageRecords(project, [id])).includes(id)
      );
    },
  });
  const linkedContext = useMemo(
    () => ({
      project: linked.project,
      bridge: desktopBridge,
      files: linked.files,
    }),
    [linked.project, desktopBridge, linked.files],
  );
  const inspectCard = (id?: string) => {
    if (id)
      excalidrawAPIRef.current?.updateScene({
        appState: { selectedElementIds: { [id]: true } },
        captureUpdate: CaptureUpdateAction.NEVER,
      });
    setGenerationSession(null);
    setInspectorDockOpen(true);
  };
  const projectRoomAssetRefreshRendererActions = useMemo(
    () =>
      createProjectRoomAssetRefreshRendererActions({
        getProject: () => currentProjectRef.current,
        getLatestScene: () => latestSceneRef.current,
        updateProject: updateCurrentProject,
        scheduleVisibleImageRenditionLoad:
          visibleImageRenditionLoadRendererActions.schedule,
      }),
    [updateCurrentProject, visibleImageRenditionLoadRendererActions],
  );

  useEffect(() => {
    const projectPath = desktopProjectPath ?? currentProject?.projectPath;
    if (
      isAgentBrowserRoute ||
      !projectPath ||
      currentProject?.projectPath !== projectPath
    ) {
      return;
    }

    const sessionId = crypto.randomUUID();
    const runtime = createDesktopProjectRuntime({
      projectPath,
      sessionId,
      transport: createDesktopProjectRoomTransport({
        bridge: desktopBridge,
        sessionId,
      }),
      ensureAssetsForElements: (elements, files) => {
        const project = currentProjectRef.current;
        if (!project || project.projectPath !== projectPath) {
          return Promise.resolve();
        }
        return projectImageAssetPersistenceRendererActions.persistUnknownCanvasImages(
          project,
          elements as ExcalidrawElement[],
          files as BinaryFiles,
        );
      },
      onParticipants: (participants) => {
        setProjectRoomParticipants(participants);
        runtime.getApi()?.updateScene({
          collaborators: createProjectRoomCollaborators(participants),
          captureUpdate: CaptureUpdateAction.NEVER,
        });
      },
      onArtifactDelivered: pushDeliveredId,
      onImageRecords: (imageRecords) => {
        const project = currentProjectRef.current;
        if (!project || project.projectPath !== projectPath) {
          return;
        }
        projectRoomAssetRefreshRendererActions.applyImageRecords(imageRecords);
      },
      onScene: (scene) => {
        latestSceneRef.current = scene;
        projectRoomAssetRefreshRendererActions.applyAuthoritativeScene(scene);
      },
      onReadyChange: setProjectRoomReady,
      onError: (error) => {
        setProjectRoomError(error ? formatProjectSaveError(error) : null);
      },
      onRoomClosed: () => {
        setProjectRoomReady(false);
      },
    });

    desktopProjectRuntimeRef.current = runtime;
    projectRoomClientRef.current = runtime.getController();
    runtime.attachApi(excalidrawAPIRef.current);
    void runtime.start().catch(() => undefined);

    return () => {
      if (desktopProjectRuntimeRef.current === runtime) {
        desktopProjectRuntimeRef.current = null;
      }
      if (projectRoomClientRef.current === runtime.getController()) {
        projectRoomClientRef.current = null;
      }
      void runtime.stop();
    };
  }, [
    currentProject?.projectPath,
    desktopBridge,
    desktopProjectPath,
    isAgentBrowserRoute,
  ]);

  useEffect(() => {
    if (!isAgentBrowserRoute) {
      return;
    }
    const bridgeBaseUrl = window.location.origin;
    if (projectSelectionToken && !stableBoardId) {
      setProjectRoomReady(false);
      setProjectRoomError(null);
      setAgentBoardRefreshRequired(false);
      return;
    }
    if (!stableBoardId) {
      setProjectRoomError("Agent Board 缺少有效的房间连接凭证。");
      setAgentBoardRefreshRequired(false);
      return;
    }

    let disposed = false;
    let reconnectTimer: number | null = null;
    let hasJoinedStableRoom = false;
    const scheduleStableReconnect = (delayMs: number) => {
      if (reconnectTimer !== null) {
        return;
      }
      reconnectTimer = window.setTimeout(() => {
        reconnectTimer = null;
        if (!disposed) {
          setAgentBoardReconnectGeneration((current) => current + 1);
        }
      }, delayMs);
    };
    const reportConnectionError = (error: unknown) => {
      if (disposed) {
        return;
      }
      setProjectRoomReady(false);
      if (
        error &&
        typeof error === "object" &&
        "code" in error &&
        error.code === "AGENT_CONNECTION_ENDED"
      ) {
        setAgentConnectionEnded(true);
        setProjectRoomError(null);
        return;
      }
      if (hasJoinedStableRoom) {
        setProjectRoomError(null);
        setAgentBoardRefreshRequired(true);
        return;
      }

      if (shouldReopenAgentBoard(error)) {
        setProjectRoomError(null);
        scheduleStableReconnect(0);
      } else if (isTransientAgentBoardConnectionError(error)) {
        setProjectRoomError(
          "正在等待 CoreStudio 恢复连接，画布地址无需重新获取。",
        );
        scheduleStableReconnect(1_000);
      } else {
        setProjectRoomError(formatProjectSaveError(error));
      }
    };
    let controller: ProjectRoomClientController | null = null;
    let unsubscribeAgentCommand: (() => void) | undefined;
    setProjectRoomReady(false);
    setAgentBoardRefreshRequired(false);
    const pageNonce = stableBoardId ? stableBoardPageNonceRef.current : null;
    if (stableBoardId && pageNonce) {
      document.documentElement.dataset.corestudioStableBoardId = stableBoardId;
      document.documentElement.dataset.corestudioPageNonce = pageNonce;
    }
    const waitForActorClaim = () =>
      new Promise<void>((resolve) => window.setTimeout(resolve, 1_000));
    const connect = async () => {
      let launchTicket: string | null = null;
      if (pageNonce) {
        const integrationStatus = await inspectStableAgentBoardIntegration({
          bridge: bridgeBaseUrl,
          stableBoardId,
          pageNonce,
        });
        if (disposed) {
          return;
        }
        setStableBoardIntegrationStatus(integrationStatus);
        if (integrationStatus.state !== "ready") {
          return;
        }
        while (!disposed && !launchTicket) {
          try {
            const exchangedSession = await exchangeStableAgentBoardSession({
              bridge: bridgeBaseUrl,
              stableBoardId,
              pageNonce,
            });
            launchTicket = exchangedSession.launchTicket;
            setStableBoardIntegrationStatus((current) =>
              current
                ? {
                    ...current,
                    actorClaimed: true,
                  }
                : current,
            );
            setStableBoardActorResumeToken(
              stableBoardId,
              exchangedSession.actorResumeToken,
            );
          } catch (error) {
            if (
              error &&
              typeof error === "object" &&
              "code" in error &&
              error.code === "ACTOR_CLAIM_REQUIRED"
            ) {
              await waitForActorClaim();
              continue;
            }
            throw error;
          }
        }
      }
      if (disposed || !launchTicket) {
        return;
      }
      const transport = createProjectRoomWebSocketTransport({
        bridgeBaseUrl,
        launchTicket,
        resumeToken: null,
        onTerminalError: reportConnectionError,
        replaceResumeToken: (nextResumeToken) => {
          setAgentBrowserRoomResumeToken(nextResumeToken);
        },
      });
      unsubscribeAgentCommand = transport.subscribeAgentCommand?.(
        async (request) => {
          const project = currentProjectRef.current;
          if (!project) {
            throw Object.assign(new Error("Agent Board 当前未就绪。"), {
              code: "PROJECT_REQUIRED",
            });
          }
          const result = await handleAgentEditCommand(
            {
              requestId: request.requestId,
              command: request.command,
              payload: request.payload,
            },
            {
              project,
              deps: {
                getExcalidrawAPI: () => excalidrawAPIRef.current,
              },
            },
          );
          if (!result.handled) {
            throw Object.assign(new Error("Agent Board 不支持这个编辑命令。"), {
              code: "UNSUPPORTED_COMMAND",
            });
          }
          return result.value;
        },
      );
      controller = createProjectRoomClientController({
        projectPath: "",
        sessionId: crypto.randomUUID(),
        transport,
        applyParticipants: setProjectRoomParticipants,
        onArtifactDelivered: pushDeliveredId,
        applyImageRecords:
          projectRoomAssetRefreshRendererActions.applyImageRecords,
        ensureAssetsForElements: ensureProjectRoomAssetsForElements,
        onSyncStateChange: (state, error) => {
          if (error) {
            setProjectRoomError(formatProjectSaveError(error));
          } else if (state === "saved") {
            setProjectRoomError(null);
          }
        },
        onRoomClosed: (event) => {
          setProjectRoomReady(false);
          if (stableBoardId && event.reason === "app-closed") {
            setProjectRoomError(null);
            setAgentBoardRefreshRequired(true);
          } else if (stableBoardId) {
            setAgentBoardRefreshRequired(false);
            setProjectRoomError(
              "CoreStudio 已关闭这个项目，协作连接已断开。重新打开项目后可继续使用同一画布地址。",
            );
          }
        },
        applyAuthoritativeScene: ({ elements, sharedSceneConfig, origin }) => {
          const api = excalidrawAPIRef.current;
          if (!api) {
            return;
          }
          const appState = api.getAppState();
          const reconciledElements = reconcileProjectRoomScene({
            localElements: api.getSceneElementsIncludingDeleted(),
            remoteElements: elements as ExcalidrawElement[],
            appState,
            snapshot: origin === "snapshot",
          });
          api.updateScene({
            elements: reconciledElements,
            appState: mergeAgentBoardAuthoritativeAppState(
              appState,
              sharedSceneConfig,
            ),
            captureUpdate: shouldCaptureRoomChange(origin)
              ? CaptureUpdateAction.IMMEDIATELY
              : CaptureUpdateAction.NEVER,
          });
          const latestScene = {
            elements: api.getSceneElementsIncludingDeleted(),
            appState: api.getAppState(),
            files: api.getFiles(),
          };
          latestSceneRef.current = latestScene;
          projectRoomAssetRefreshRendererActions.applyAuthoritativeScene(
            latestScene,
          );
          return reconciledElements as readonly ProjectRoomSceneElement[];
        },
      });
      projectRoomClientRef.current = controller;
      const joined = await controller.start();
      if (!joined.bootstrap) {
        throw new Error("Agent Board 房间缺少项目初始化数据。");
      }
      const savedViewport = readAgentBoardViewportState(stableBoardId, {
        pageNonce: stableBoardPageNonceRef.current,
      });
      pendingAgentBoardViewportRestoreRef.current = savedViewport;
      const sceneJson = JSON.stringify({
        type: "excalidraw",
        version: 2,
        source: "local",
        elements: joined.snapshot.scene.elements,
        appState: mergeAgentBoardInitialAppState(
          joined.snapshot.scene.sharedSceneConfig,
          savedViewport,
        ),
        files: {},
      });
      await currentProjectBundleOpenRendererActions.applyExternalSnapshot({
        ...joined.bootstrap,
        sceneJson,
      });
      if (!disposed) {
        if (latestSceneRef.current) {
          projectRoomAssetRefreshRendererActions.applyAuthoritativeScene(
            latestSceneRef.current,
          );
        }
        hasJoinedStableRoom = true;
        setProjectRoomReady(true);
        setProjectRoomError(null);
        setAgentBoardRefreshRequired(false);
      }
    };
    void connect().catch((error) => {
      if (!disposed) {
        console.error("[project-room:agent-board-join-failed]", error);
        reportConnectionError(error);
      }
    });

    return () => {
      disposed = true;
      if (reconnectTimer !== null) {
        window.clearTimeout(reconnectTimer);
      }
      setAgentBrowserRoomResumeToken(null);
      setDeliveredIds([]);
      projectRoomAssetRefreshRendererActions.reset();
      delete document.documentElement.dataset.corestudioStableBoardId;
      delete document.documentElement.dataset.corestudioPageNonce;
      setProjectRoomParticipants([]);
      if (projectRoomClientRef.current === controller) {
        projectRoomClientRef.current = null;
      }
      unsubscribeAgentCommand?.();
      void controller?.stop();
    };
  }, [
    agentBoardReconnectGeneration,
    isAgentBrowserRoute,
    projectSelectionToken,
    stableBoardId,
  ]);

  const reportDesktopProjectTheme = (appState: Pick<AppState, "theme">) => {
    if (!isDesktopProjectRenderer || !currentProject) {
      return;
    }
    const theme = appState.theme === "dark" ? "dark" : "light";
    const lastReportedTheme = lastReportedDesktopThemeRef.current;
    if (
      lastReportedTheme?.projectPath === currentProject.projectPath &&
      lastReportedTheme.theme === theme
    ) {
      return;
    }
    lastReportedDesktopThemeRef.current = {
      projectPath: currentProject.projectPath,
      theme,
    };
    desktopBridge.notifyProjectThemeChanged?.({
      projectPath: currentProject.projectPath,
      theme,
    });
  };

  const canvasNavigationTracker = useMemo(
    createCanvasNavigationChangeTracker,
    [],
  );

  const handleCanvasSceneChange = useStableCallback(
    (
      elements: readonly ExcalidrawElement[],
      appState: AppState,
      files: BinaryFiles,
    ) => {
      setIsImageCropping(Boolean(appState.croppingElementId));
      reportDesktopProjectTheme(appState);
      if (isDesktopProjectRenderer) {
        const activeEmbed = appState.activeEmbeddable?.element;
        if (
          activeEmbed &&
          (presentationAssetFromLink(activeEmbed.link) ||
            documentAssetFromLink(activeEmbed.link) ||
            sourceIdFromLink(activeEmbed.link) ||
            activeEmbed.link === noteLink)
        ) {
          excalidrawAPIRef.current?.updateScene({
            appState: { activeEmbeddable: null },
            captureUpdate: CaptureUpdateAction.NEVER,
          });
        }
        const selectedIds = Object.keys(
          appState.selectedElementIds ?? {},
        ).filter((id) => appState.selectedElementIds[id]);
        const items = extractCanvasFileOverlayItems(elements);
        const viewport: CanvasViewportSnapshot = {
          scrollX: appState.scrollX,
          scrollY: appState.scrollY,
          zoom: appState.zoom.value,
          offsetLeft: appState.offsetLeft,
          offsetTop: appState.offsetTop,
          width: appState.width,
          height: appState.height,
        };
        const selectionBounds = getCanvasSelectionBounds(
          elements,
          selectedIds,
          !!buildSelectedGenerationTask(
            appState,
            generationTaskByElementIdRef.current,
          ),
        );
        const hudSig = [
          Math.round(viewport.scrollX * 10),
          Math.round(viewport.scrollY * 10),
          Math.round(viewport.zoom * 1000),
          Math.round(viewport.offsetLeft),
          Math.round(viewport.offsetTop),
          Math.round(viewport.width),
          Math.round(viewport.height),
          selectedIds.join(","),
          selectionBounds?.x,
          selectionBounds?.y,
          selectionBounds?.width,
          selectionBounds?.height,
          items
            .map(
              (i) =>
                `${i.id}:${i.sourceId ?? ""}:${i.kind}:${i.name}:${Math.round(
                  i.x,
                )}:${Math.round(i.y)}:${Math.round(i.width)}:${Math.round(
                  i.height,
                )}`,
            )
            .join("|"),
        ].join("#");
        if (hudSig !== canvasHudSigRef.current) {
          canvasHudSigRef.current = hudSig;
          setCanvasHudState({ items, viewport, selectedIds, selectionBounds });
        }
      }
      const getNavigationSnapshot = () => ({
        appState,
        elements,
        dependencies: [
          excalidrawAPIRef.current,
          currentProjectRef.current,
          currentProjectRef.current?.imageRecords,
          elements,
          files,
          removedSelectionReferenceSignatureRef.current,
          pendingGenerationJobsRef.current,
          generationTaskByElementIdRef.current,
          projectRoomReady,
          projectRoomAssetTransactionDepthRef.current,
          isEditorInitializingRef.current,
          isAgentBrowserRoute,
          desktopProjectRuntimeRef.current,
          projectRoomClientRef.current,
        ],
      });
      if (
        currentProjectRef.current &&
        canvasNavigationTracker.isNavigationOnly(getNavigationSnapshot())
      ) {
        const scene = { elements, appState, files };
        latestSceneRef.current = scene;
        visibleImageRenditionLoadRendererActions.schedule(scene);
        agentBrowserRuntimePublishRendererActions.schedule(scene);
        canvasNavigationTracker.remember(getNavigationSnapshot());
        return { status: "updated" as const };
      }
      if (
        currentProjectRef.current &&
        projectRoomAssetTransactionDepthRef.current === 0 &&
        !isEditorInitializingRef.current
      ) {
        const reconciliation = reconcilePendingGenerationScene({
          generationJobs: pendingGenerationJobsRef.current,
          generationTasks: generationTaskByElementIdRef.current,
          elements,
        });
        pendingGenerationJobsRef.current = reconciliation.pendingJobs;
        generationTaskByElementIdRef.current = reconciliation.generationTasks;
        setPendingGenerationCount(reconciliation.pendingCount);
        reconciliation.cancelledJobIds.forEach((jobId) => {
          void desktopBridge.cancelGenerateImages?.(jobId).catch((error) => {
            console.error("取消已删除占位对应的生成任务失败", error);
          });
        });
      }
      const result = canvasSceneChangeRendererActions.changeScene(
        elements,
        appState,
        files,
      );
      if (
        projectRoomReady &&
        projectRoomAssetTransactionDepthRef.current === 0 &&
        !isEditorInitializingRef.current
      ) {
        const sharedSceneConfig = isAgentBrowserRoute
          ? undefined
          : extractSharedSceneConfig(appState);
        const submission =
          !isAgentBrowserRoute && desktopProjectRuntimeRef.current
            ? desktopProjectRuntimeRef.current.handleLocalSceneChange(
                elements,
                files,
                sharedSceneConfig ?? {},
              )
            : projectRoomClientRef.current?.handleLocalSceneChange(
                elements,
                files,
                sharedSceneConfig,
              );
        void submission?.catch((error) => {
          setProjectRoomError(formatProjectSaveError(error));
        });
      }
      // Reconciliation above can replace job maps and selection signatures.
      // Remember the resulting dependencies, not their pre-reconciliation values.
      canvasNavigationTracker.remember(getNavigationSnapshot());
      return result;
    },
  );

  const initializeCanvas = useStableCallback<
    NonNullable<ExcalidrawProps["onInitialize"]>
  >((api) => {
    canvasPreferencesCleanupRef.current?.();
    canvasPreferencesCleanupRef.current = api
      ? bindCanvasPreferences(api, desktopBridge)
      : null;
    const runtime = desktopProjectRuntimeRef.current;
    if (!isAgentBrowserRoute && api && runtime) {
      runtime.attachApi(api);
      projectRoomClientRef.current = runtime.getController();
      void runtime.start().catch(() => undefined);
    }
    applyProjectRoomCollaborators(api ?? null);
    if (api && stableBoardId) {
      const savedViewport = pendingAgentBoardViewportRestoreRef.current;
      if (savedViewport) {
        api.updateScene({
          appState: savedViewport,
          captureUpdate: CaptureUpdateAction.NEVER,
        });
      }
      pendingAgentBoardViewportRestoreRef.current = null;
    }
    // Project exports contain scene coordinates, not a desktop viewport. Fit
    // once on initialization. Subsequent pane changes preserve a manual view.
    if (
      api &&
      isDesktopProjectRenderer &&
      projectRenderNonce === projectRenderNonceRef.current
    ) {
      fitBoard(api);
    }
    currentProjectEditorReadyRendererActions.ready(
      api ?? null,
      projectRenderNonce,
    );
    if (api) {
      reportDesktopProjectTheme(api.getAppState());
    }
  });
  const attachCanvasApi = useStableCallback<
    NonNullable<ExcalidrawProps["onExcalidrawAPI"]>
  >((api) => {
    if (projectRenderNonce !== projectRenderNonceRef.current) {
      return;
    }
    if (excalidrawAPIRef.current !== api) {
      canvasPreferencesCleanupRef.current?.();
      canvasPreferencesCleanupRef.current = null;
    }
    excalidrawAPIRef.current = api;
    if (!isAgentBrowserRoute) {
      const runtime = desktopProjectRuntimeRef.current;
      runtime?.attachApi(api);
      if (runtime) {
        projectRoomClientRef.current = runtime.getController();
      }
    }
    queuedExcalidrawBinaryFilesRendererActions.flush();
    visibleImageRenditionLoadRendererActions.schedule(latestSceneRef.current);
  });
  const trackCanvasPointer = useStableCallback<
    NonNullable<ExcalidrawProps["onPointerUpdate"]>
  >(({ pointer }) => {
    lastCanvasPointerRef.current = {
      x: pointer.x,
      y: pointer.y,
    };
  });

  const finishImageCropping = () => {
    const api = excalidrawAPIRef.current;
    if (!api?.getAppState().croppingElementId) {
      return;
    }
    api.updateScene({
      appState: {
        croppingElementId: null,
        isCropping: false,
      },
      captureUpdate: CaptureUpdateAction.IMMEDIATELY,
    });
  };

  useEffect(() => {
    if (!isAgentBrowserRoute) {
      return;
    }
    agentBoardSelectionSignatureRef.current = null;
    agentBoardSelectedIdsSignatureRef.current = "";
    setAgentBoardSelectionReference(null);
    setAgentBoardSelectedIds({});
  }, [currentProject?.projectPath, isAgentBrowserRoute]);

  const clearAgentBoardSelection = () => {
    const api = excalidrawAPIRef.current;
    if (!api) {
      return;
    }
    api.updateScene({
      appState: {
        selectedElementIds: {},
        selectedGroupIds: {},
      },
      captureUpdate: CaptureUpdateAction.NEVER,
    });
  };

  const flushProjectRoom = async (
    options: {
      strict?: boolean;
    } = {},
  ) => {
    if (projectRoomAssetTransactionDepthRef.current > 0 && !options.strict) {
      return undefined;
    }
    const controller = projectRoomClientRef.current;
    const api = excalidrawAPIRef.current;
    if (!controller || !api) {
      return undefined;
    }
    const elements = api.getSceneElementsIncludingDeleted();
    const appState = api.getAppState();
    const sharedSceneConfig = isAgentBrowserRoute
      ? undefined
      : extractSharedSceneConfig(appState);
    await controller.handleLocalSceneChange(
      elements,
      api.getFiles(),
      sharedSceneConfig,
    );
    return controller.waitForPersistence();
  };

  const projectRoomFlushLifecycleActions =
    createProjectRoomFlushLifecycleActions({
      addEventListener: (eventName, listener) =>
        window.addEventListener(eventName, listener),
      removeEventListener: (eventName, listener) =>
        window.removeEventListener(eventName, listener),
      subscribeFlushRequest: bridge?.onFlushProjectRoomRequest,
      flushBeforeUnload: async () => {
        await flushProjectRoom();
      },
      flushRequest: async () => {
        await flushProjectRoom({ strict: true });
      },
    });

  useProjectRoomFlushWiring({
    bridge,
    actions: projectRoomFlushLifecycleActions,
  });

  const currentProjectEntryRendererActions =
    createCurrentProjectEntryRendererActions({
      getBridge: () => desktopBridge,
      getCurrentProject: () => currentProjectRef.current,
      beginProjectOpen: currentProjectOpenSequenceRendererActions.begin,
      openProjectBundle,
      isCurrentProjectOpen: currentProjectOpenSequenceRendererActions.isCurrent,
      flushProjectRoom: (options) => flushProjectRoom(options),
      clearProjectViewState: projectViewClearRendererActions.clear,
      loadRecentProjectsState: desktopStartupRendererActions.loadRecentProjects,
      formatCreateError: formatProjectCreateError,
      formatOpenError: formatProjectOpenError,
      formatSaveBeforeOpenError: formatProjectSaveBeforeOpenError,
      formatRevealError: formatProjectRevealError,
      setProjectError,
      setLoadingProject,
      updateEditorInitializing:
        currentProjectEditorInitializingRendererActions.update,
      clearProjectNotice: projectNoticeRendererActions.clear,
    });

  useEffect(() => {
    if (
      !desktopProjectPath ||
      currentProjectRef.current?.projectPath === desktopProjectPath
    ) {
      return;
    }
    void currentProjectEntryRendererActions.openRecentProject(
      desktopProjectPath,
    );
  }, [desktopProjectPath]);

  const revealProjectFromList = useCallback(
    async (projectPath: string) => {
      try {
        await desktopBridge.revealProjectInFinder(projectPath);
      } catch (error) {
        setProjectError(formatProjectRevealError(error));
      }
    },
    [desktopBridge],
  );

  const projectImageImportRendererActions =
    createProjectImageImportRendererActions({
      getProject: () => currentProjectRef.current,
      getActiveProject: () => currentProjectRef.current,
      importImages: desktopBridge.importImages,
      readClipboardImage: desktopBridge.readClipboardImage,
      persistImageAssets: desktopBridge.persistImageAssets,
      setActiveProject: updateCurrentProject,
      insertAssetsIntoScene:
        generatedImageSceneInsertRendererActions.insertAssets,
      getClipboardInsertionOptions: () => ({
        anchorPoint: lastCanvasPointerRef.current,
      }),
      formatError: formatProjectImportImagesError,
      setProjectError,
    });

  const generationSubmitRendererActions = createGenerationSubmitRendererActions<
    PlacementViewportContext,
    AppSceneSnapshot
  >({
    getProject: () => currentProjectRef.current,
    getProviderSettings: () => providerSettings,
    clearGenerationError: generationErrorRendererActions.clear,
    assertProjectActive:
      activeAgentProjectPathRendererActions.assertActiveProject,
    startBuiltinGeneration: (request, project, options) =>
      runBuiltinGenerationRendererAction({
        request,
        project,
        providerSettings,
        sourceScene: options.referenceScene ?? latestSceneRef.current,
        referenceScene: options.referenceScene ?? null,
        expectedProjectPath: options.expectedProjectPath,
        placementViewport: options.placementViewport,
        startupGenerateFailedMessage: copy.startup.generateFailed,
        loadOriginalScene: selectionReferenceOriginalSceneActions.load,
        assertProjectActive: () =>
          activeAgentProjectPathRendererActions.assertActiveProject(
            options.expectedProjectPath,
          ),
        setGenerateRequest: (next) => {
          setGenerateRequest(next);
          if (generationSession?.retryTask) {
            setGenerationSession((active) =>
              active === generationSession ? {} : active,
            );
          }
        },
        insertPlaceholders: (preparedRequest, startedAt, placeholderOptions) =>
          pendingGenerationCanvasRendererActions.insertPlaceholders(
            preparedRequest,
            startedAt,
            {
              ...placeholderOptions,
              retryTask: generationSession?.retryTask,
              referenceScene: placeholderOptions.referenceScene ?? undefined,
            },
          ),
        getGenerationJobs: () => pendingGenerationJobsRef.current,
        applyRegistryState: (state) =>
          applyPendingGenerationJobRegistryState({
            state,
            setPendingJobs: (pendingJobs) => {
              pendingGenerationJobsRef.current = pendingJobs;
            },
            setPendingCount: setPendingGenerationCount,
          }),
        generateImages: desktopBridge.generateImages,
        cancelGenerateImages: desktopBridge.cancelGenerateImages,
        finishPendingJob:
          builtinGenerationJobCompletionRendererActions.finishPendingJob,
        markPendingGenerationFailed:
          pendingGenerationCanvasRendererActions.markFailed,
        showGenerationError: generationErrorRendererActions.display,
        loadProviderState: desktopStartupRendererActions.loadProvider,
      }),
    showGenerationError: generationErrorRendererActions.display,
  });

  const openGeneration = (retryTask?: GenerationTaskRecord) => {
    if (!generationEnabled) return;
    if (browsing) restoreCanvas();
    setInspectorDockOpen(false);
    setGenerationSession({ retryTask });
    focusGenerationInput();
  };
  const previousGeneration =
    selectedTask?.status === "error"
      ? selectedTask
      : selectedRecord?.sourceType === "generated"
      ? selectedRecord
      : null;
  const reuseGeneration =
    previousGeneration && generationEnabled
      ? () => {
          generationErrorRendererActions.clear();
          setGenerateRequest(
            buildGenerationReuseRequest(
              previousGeneration,
              generateRequest,
              providerSettings,
            ),
          );
          openGeneration(selectedTask ?? undefined);
        }
      : undefined;
  const desktopMenuEventRendererActions = createDesktopMenuEventRendererActions(
    {
      getLatestOpenRequestId: () => latestMenuProjectOpenRequestIdRef.current,
      setLatestOpenRequestId: (requestId) => {
        latestMenuProjectOpenRequestIdRef.current = requestId;
      },
      projectOpenFailedFallbackMessage: copy.startup.openProjectFailed,
      setProjectError,
      clearProjectNotice: projectNoticeRendererActions.clear,
      createProject: currentProjectEntryRendererActions.createProject,
      openProject: currentProjectEntryRendererActions.openProject,
      openRecentProject: currentProjectEntryRendererActions.openRecentProject,
      beginProjectOpen: currentProjectOpenSequenceRendererActions.begin,
      openProjectBundle,
      repairProjectThumbnails: projectMaintenanceRendererActions.repair,
      inspectProjectHealth: projectMaintenanceRendererActions.inspectHealth,
      cleanProjectCache: projectMaintenanceRendererActions.cleanCache,
      importImages: projectImageImportRendererActions.importImages,
      openGenerateDialog: () => openGeneration(),
      focusProviderSettings: () => {
        setAppSettingsCategory("image-generation");
        setAppSettingsOpen(true);
      },
      openAppSettings: () => {
        setAppSettingsCategory("general");
        setAppSettingsOpen(true);
      },
      setAgentBridgeEnabled: agentBridgeStatusRendererActions.setEnabled,
      revealProject: currentProjectEntryRendererActions.revealProject,
    },
  );

  const agentCommandRequestSubscriptionRendererActions =
    createAgentCommandRequestSubscriptionRendererActions({
      bridge,
      desktopBridge,
      getProject: () => currentProjectRef.current,
      getScene: () => latestSceneRef.current,
      serializeScene: serializeSceneForProject,
      getExcalidrawAPI: () => excalidrawAPIRef.current,
      readProjectImageAssets,
      beginImageWriteback: ({ project, files }) =>
        beginProjectImageWritebackForRoom({
          projectPath: project.projectPath,
          projectImageRecords: project.imageRecords,
          files,
        }),
      insertAssetsIntoScene:
        generatedImageSceneInsertRendererActions.insertAssets,
      restoreScene: (snapshot) => {
        const api = excalidrawAPIRef.current;
        if (!api) {
          throw new Error("CoreStudio 画板还没有准备好，无法恢复写入前快照。");
        }
        api.updateScene({
          elements: snapshot.elements,
          appState: snapshot.appState,
          captureUpdate: CaptureUpdateAction.NEVER,
        });
        latestSceneRef.current = snapshot;
      },
      flushProjectRoom,
      handleDesktopBridgeRequest: (input) =>
        handleAgentDesktopBridgeRequest(input),
      handleCommandRequest: async (
        request: AgentRendererCommandRequest,
        deps,
      ) => handleAgentCommandRequest(request, deps),
    });

  useEffect(
    () => agentCommandRequestSubscriptionRendererActions.start(),
    [
      bridge,
      desktopBridge,
      flushProjectRoom,
      generatedImageSceneInsertRendererActions.insertAssets,
      readProjectImageAssets,
    ],
  );
  useDesktopMenuEvents(
    desktopMenuEventRendererActions.handle,
    (event) => !browsing || isBrowseMenuActionAllowed(event.action),
  );

  const globalDialogs = (
    <AppGlobalDialogs
      appSettings={{
        open: appSettingsOpen,
        activeCategory: appSettingsCategory,
        dirty: appSettingsDirty,
        updateAvailable: Boolean(appUpdate.availability?.hasUnreviewedUpdate),
        onCategoryChange: (category) => {
          setSettingsRootId(undefined);
          setAppSettingsCategory(category);
        },
        onDiscardChanges: () => {
          setAppSettingsDirty(false);
          setAppSettingsDiscardToken((current) => current + 1);
        },
        onClose: () => setAppSettingsOpen(false),
        generalContent: (
          <GeneralSettingsSection
            preference={localePreference}
            onPreferenceChange={(preference) => {
              void onLocalePreferenceChange(preference);
            }}
            theme={
              appTheme ??
              (excalidrawAPIRef.current?.getAppState().theme === "dark"
                ? "dark"
                : "light")
            }
            onThemeChange={(nextTheme) => {
              void onAppThemeChange(nextTheme);
            }}
            inputDevice={inputDevice}
            onInputDeviceChange={(nextDevice) => {
              void onInputDeviceChange(nextDevice);
            }}
            trackpadZoomSpeed={trackpadZoomSpeed}
            onTrackpadZoomSpeedChange={(speed) => {
              void onTrackpadZoomSpeedChange(speed);
            }}
          />
        ),
        linkedDirectoriesContent:
          linked.project &&
          currentProject &&
          desktopBridge.linkedDirectories ? (
            <LinkedDirectorySettings
              key={linked.project}
              linked={linked}
              projectName={currentProject.project.name}
              initialRootId={settingsRootId}
              onDirtyChange={setAppSettingsDirty}
            />
          ) : undefined,
        imageGenerationContent: (
          <ImageGenerationSettings
            configuration={
              providerConfiguration ?? {
                schemaVersion: 2,
                defaultProvider: null,
                providers: {},
              }
            }
            saving={savingProviders}
            discardToken={appSettingsDiscardToken}
            onSave={async (input) => {
              const result = await providerSettingsRendererActions.saveSettings(
                input,
              );
              const selection = resolvePreferredGenerationModelSelection({
                configuration: result.providerConfiguration,
                rememberedSelection: {
                  provider: generateRequest.provider,
                  model: generateRequest.model,
                },
              });
              if (selection) {
                generationRequestRendererActions.changeRequest({
                  ...generateRequest,
                  ...selection,
                });
              }
            }}
            onDelete={async (input) => {
              const result =
                await providerSettingsRendererActions.deleteSettings(input);
              const selection = resolvePreferredGenerationModelSelection({
                configuration: result.providerConfiguration,
                rememberedSelection: {
                  provider: generateRequest.provider,
                  model: generateRequest.model,
                },
              });
              if (selection) {
                generationRequestRendererActions.changeRequest({
                  ...generateRequest,
                  ...selection,
                });
              }
            }}
            onRefreshCatalog={async () => {
              if (!desktopBridge.refreshModelCatalog) {
                throw new Error(
                  copy.applicationSettings.imageGenerationPage.catalogUpdateUnsupported,
                );
              }
              const configuration = await desktopBridge.refreshModelCatalog();
              if (configuration.modelCatalog?.catalog) {
                applyRemoteModelCatalog(configuration.modelCatalog.catalog);
              }
              setProviderConfiguration(configuration);
            }}
            onOpenExternal={(url) => {
              void desktopBridge.openExternal?.(url);
            }}
            onDirtyChange={setAppSettingsDirty}
            onComposerVisibilityChange={async (visible) => {
              if (!desktopBridge.setGenerateComposerVisible) {
                throw new Error(
                  copy.applicationSettings.imageGenerationPage.composerVisibilitySaveFailed,
                );
              }
              const configuration =
                await desktopBridge.setGenerateComposerVisible(visible);
              setProviderConfiguration(configuration);
              if (!visible) setGenerationSession(null);
            }}
          />
        ),
        agentIntegrationContent: (
          <AgentIntegrationSettings
            open={
              appSettingsOpen && appSettingsCategory === "agent-integration"
            }
            getBoardInstruction={getBoardInstruction}
            connected={projectRoomParticipants.some(
              (p) => p.role === "agent-writer" || p.role === "board-editor",
            )}
            inspect={() => desktopBridge.inspectAgentIntegration!()}
            install={() => desktopBridge.installAgentIntegration!()}
            removeAgentIntegration={() =>
              desktopBridge.removeAgentIntegration!()
            }
            copyText={clipboardTextRendererActions.copy}
            loadAgentIntegrationSettings={() => {
              if (!desktopBridge.getAgentIntegrationSettings) {
                return Promise.reject(
                  new Error("当前版本暂不支持读取 Agent 权限。"),
                );
              }
              return desktopBridge.getAgentIntegrationSettings();
            }}
            setAgentImageGenerationEnabled={(enabled) =>
              desktopBridge.setAgentImageGenerationEnabled!(enabled)
            }
            loadAgentBridgeStatus={() => {
              if (!desktopBridge.getAgentBridgeStatus) {
                return Promise.reject(
                  new Error("当前版本暂不支持读取 Agent Bridge 状态。"),
                );
              }
              return desktopBridge.getAgentBridgeStatus();
            }}
            providerConfigured={Boolean(
              providerConfiguration &&
                providerConfiguration.defaultProvider &&
                providerConfiguration.providers[
                  providerConfiguration.defaultProvider
                ]?.isConfigured &&
                providerConfiguration.providers[
                  providerConfiguration.defaultProvider
                ]?.defaultModel,
            )}
            onOpenImageIntegrations={() =>
              setAppSettingsCategory("image-generation")
            }
          />
        ),
        aboutContent: (
          <AboutSettingsSection
            appInfo={appInfo}
            repositoryUrl={CORESTUDIO_REPOSITORY_URL}
            dependencies={CORESTUDIO_OPEN_SOURCE_DEPENDENCIES}
            updateAvailability={appUpdate.availability}
            manualUpdateState={appUpdate.manualState}
            onCheckForUpdates={() => {
              void appUpdate.checkManually();
            }}
            onOpenExternal={(url) => {
              void desktopBridge.openExternal?.(url);
            }}
          />
        ),
      }}
      projectDataReport={{
        open: projectHealthReportOpen,
        healthReport: projectHealthReport,
        repairReport: projectRepairReport,
        onConfirmImage: desktopBridge.confirmProjectImage
          ? async (projectPath, relativePath) => {
              const report = await desktopBridge.confirmProjectImage!({
                projectPath,
                relativePath,
              });
              setProjectHealthReport((current) =>
                current?.projectPath === projectPath ? report : current,
              );
            }
          : undefined,
        onClose: () => setProjectHealthReportOpen(false),
      }}
      generationErrorDetails={{
        open: generationErrorDetailsOpen,
        details: generationErrorDetails,
        copied: generationErrorCopied,
        onCopyDetails: () => {
          void generationErrorRendererActions.copyDetails();
        },
        onClose: () => setGenerationErrorDetailsOpen(false),
      }}
    />
  );

  const renderProjectStatusToast = () => (
    <ProjectStatusToast
      projectNotice={projectNotice}
      thumbnailMaintenance={thumbnailMaintenance}
      projectHealthReport={projectHealthReport}
      projectRepairReport={projectRepairReport}
      onOpenDetails={() => setProjectHealthReportOpen(true)}
    />
  );

  if (
    isAgentBrowserRoute &&
    stableBoardId &&
    stableBoardIntegrationStatus &&
    stableBoardIntegrationStatus.state !== "ready"
  ) {
    const integrationRepairRequired =
      stableBoardIntegrationStatus.state === "repair-required";
    return (
      <div className="image-board-app">
        <div className="welcome-pane">
          <div
            className="welcome-pane__card welcome-pane__diagnostic"
            role="alert"
            aria-labelledby="agent-board-integration-title"
          >
            <span className="welcome-pane__eyebrow">Agent Board</span>
            <div className="welcome-pane__diagnostic-copy">
              <h1 id="agent-board-integration-title">
                {integrationRepairRequired
                  ? "请在 CoreStudio 中更新集成"
                  : "暂时无法打开这个项目"}
              </h1>
              <section className="welcome-pane__diagnostic-section">
                <h2>当前状态</h2>
                {stableBoardIntegrationStatus.issues.map((issue) => (
                  <p key={issue.code}>{issue.message}</p>
                ))}
              </section>
              {integrationRepairRequired ? (
                <section className="welcome-pane__diagnostic-section welcome-pane__diagnostic-next-step">
                  <h2>你需要做什么</h2>
                  <p>
                    回到 CoreStudio，打开“应用设置”中的“Codex
                    集成”，完成更新后再返回这个页面。
                  </p>
                </section>
              ) : null}
              {projectRoomError ? (
                <p className="welcome-pane__error">{projectRoomError}</p>
              ) : null}
            </div>
            {integrationRepairRequired ? (
              <div className="welcome-pane__diagnostic-actions">
                <DesktopButton
                  variant="primary"
                  onClick={() => window.location.reload()}
                >
                  我已更新，重新检查
                </DesktopButton>
                <p className="welcome-pane__diagnostic-hint">
                  更新完成后无需重新复制画布地址。
                </p>
              </div>
            ) : null}
          </div>
        </div>
      </div>
    );
  }

  if (
    isAgentBrowserRoute &&
    !isAgentProjectSelectionRoute &&
    !projectError &&
    !projectRoomError &&
    (!currentProject || !initialData)
  ) {
    const pageNonce = stableBoardPageNonceRef.current;
    if (
      stableBoardId &&
      pageNonce &&
      stableBoardIntegrationStatus?.state === "ready" &&
      !stableBoardIntegrationStatus.actorClaimed
    ) {
      return (
        <div className="image-board-app">
          <div className="welcome-pane">
            <AgentBoardClaimInstructions
              stableBoardId={stableBoardId}
              pageNonce={pageNonce}
              projectName={
                stableBoardIntegrationStatus.projectName ??
                pendingAgentBoardConnection?.projectName
              }
              onReturnToProjectSelection={
                pendingAgentBoardConnection
                  ? () =>
                      returnToAgentBoardProjectSelection(
                        pendingAgentBoardConnection,
                      )
                  : undefined
              }
            />
          </div>
        </div>
      );
    }
    return (
      <div className="image-board-app">
        <div className="welcome-pane">
          <div
            className="welcome-pane__card welcome-pane__diagnostic"
            role="status"
            aria-label="正在连接当前项目…"
          >
            <span className="welcome-pane__eyebrow">Agent Board</span>
            <h1>正在连接当前项目…</h1>
            <p>正在恢复权威画布和项目图片。</p>
          </div>
        </div>
      </div>
    );
  }

  const restoreNavigation = navigationCollapsed && (
    <NavigationToggle
      collapsed
      onClick={() => {
        void desktopBridge
          .saveNavigationCollapsed?.(false)
          .catch((error: Error) => setProjectError(error.message));
      }}
    />
  );

  if (
    isDesktopProjectRenderer &&
    (!currentProject || !initialData) &&
    !projectError &&
    !projectRoomError
  ) {
    const initialTheme =
      typeof window !== "undefined" &&
      window.matchMedia?.("(prefers-color-scheme: dark)").matches
        ? "dark"
        : "light";
    return (
      <div
        className={[
          "image-board-app",
          "image-board-app--project-open",
          "image-board-app--desktop-project",
          navigationCollapsed ? "image-board-app--nav-collapsed" : "",
        ]
          .filter(Boolean)
          .join(" ")}
        data-theme={initialTheme}
      >
        <header className="workbench-topbar">
          <div className="workbench-topbar__left">{restoreNavigation}</div>
        </header>
        <div className="image-board-shell">
          <div className="image-board-canvas">
            <EditorLoadingOverlay />
          </div>
        </div>
      </div>
    );
  }

  if (!currentProject || !initialData) {
    return (
      <AppProjectEntryScreen
        navigationToggle={restoreNavigation}
        navigationCollapsed={navigationCollapsed}
        startupError={startupError}
        projectError={projectError ?? projectRoomError}
        loadingProject={loadingProject}
        recentProjects={recentProjects}
        recentProjectsLoadStatus={recentProjectsLoadStatus}
        onCreateProject={currentProjectEntryRendererActions.createProject}
        onOpenProject={currentProjectEntryRendererActions.openProject}
        onReloadRecentProjects={
          desktopStartupRendererActions.loadRecentProjects
        }
        onOpenRecentProject={
          currentProjectEntryRendererActions.openRecentProject
        }
        onRemoveRecentProject={
          desktopStartupRendererActions.removeRecentProject
        }
        onRevealProject={revealProjectFromList}
        manualProjectActionsVisible={!isAgentBrowserRoute}
        globalDialogs={globalDialogs}
      />
    );
  }

  const projectRenderKey = `${currentProject.projectPath}:${projectRenderNonce}`;
  const generationPanel = (
    <CanvasGenerationPanel
      open={generationActive}
      focusToken={generationFocus}
      initialRequest={generateRequest}
      providerSettings={providerSettings}
      loading={pendingGenerationCount > 0}
      error={generationError}
      onOpenErrorDetails={
        generationErrorDetails
          ? () => setGenerationErrorDetailsOpen(true)
          : undefined
      }
      onOpenProviderSettings={() => {
        setAppSettingsCategory("image-generation");
        setAppSettingsOpen(true);
      }}
      onClose={() => setGenerationSession(null)}
      onRequestChange={generationRequestRendererActions.changeRequest}
      onModelSelectionChange={
        generationModelSelectionRendererActions.rememberSelection
      }
      onReferenceRemove={generateDialogReferenceRendererActions.remove}
      onReferenceCommit={generateDialogReferenceRendererActions.commit}
      onSubmit={generationSubmitRendererActions.submit}
    />
  );
  const appClassName = [
    "image-board-app",
    "image-board-app--project-open",
    isDesktopProjectRenderer ? "image-board-app--desktop-project" : "",
    navigationCollapsed ? "image-board-app--nav-collapsed" : "",
    browsing ? "image-board-app--browsing" : "",
    isAgentBrowserRoute ? "image-board-app--agent-board" : "",
    !isDesktopProjectRenderer && assetDockOpen
      ? "image-board-app--left-dock-open"
      : "",
    !isDesktopProjectRenderer && inspectorDockOpen
      ? "image-board-app--right-dock-open"
      : "",
  ]
    .filter(Boolean)
    .join(" ");
  const canvasClassName = [
    "image-board-canvas",
    browsing ? "image-board-canvas--browsing" : "",
    isEditorInitializing ? "image-board-canvas--editor-initializing" : "",
  ]
    .filter(Boolean)
    .join(" ");

  const insertCardSnapshot = async (
    sourceName: unknown,
    bitmap: import("../shared/htmlPresentation").PresentationBitmap,
    anchorBounds?: { x: number; y: number; width: number; height: number },
  ) => {
    const active = currentProjectRef.current;
    if (!active || active.projectPath !== currentProject.projectPath)
      throw new Error(copy.workbench.fileUnavailable);
    await runProjectImageAssetInsertAction({
      project: active,
      activeProject: active,
      persistImageAssets: desktopBridge.persistImageAssets,
      setActiveProject: (saved) => {
        const latest = currentProjectRef.current;
        if (latest?.projectPath === saved.projectPath)
          updateCurrentProject({
            ...latest,
            imageRecords: {
              ...latest.imageRecords,
              ...saved.imageRecords,
            },
          });
      },
      insertAssetsIntoScene:
        generatedImageSceneInsertRendererActions.insertAssets,
      insertionOptions: {
        expectedProjectPath: active.projectPath,
        anchorBounds,
      },
      files: [
        {
          fileId: crypto.randomUUID(),
          mimeType: "image/png",
          dataBase64: bitmap.dataUrl.split(",")[1],
          width: bitmap.width,
          height: bitmap.height,
          createdAt: new Date().toISOString(),
          sourceType: "imported",
          sourceFileName: String(sourceName ?? "Frame") + ".png",
        },
      ],
    });
  };

  const getBoardSlides = () =>
    deckSlides(
      excalidrawAPIRef.current?.getSceneElements() ?? [],
      (id) =>
        currentProject.imageRecords[id]?.displayName ??
        currentProject.imageRecords[id]?.sourceFileName ??
        id,
      (id) => {
        const file = linked.files.get(id);
        return file
          ? linkedFileLabel(file, linked.roots.get(file.rootId))
          : undefined;
      },
    );
  const openBoardFiles = (ids: string[]) =>
    workspace.dispatch({
      type: "open",
      files: sortSpatially(getBoardSlides()),
      ids,
      replace: ids.length === 2 ? "canvas" : undefined,
    });

  const renderBrowse = (
    items: readonly ImageBrowseItem[],
    collection: BrowseCollection,
  ) => (
    <ImageBrowseView
      key={currentProject.projectPath}
      embeddedInTopbar
      items={items}
      collection={collection}
      imageRecords={currentProject.imageRecords}
      onCopyText={(text) => {
        void clipboardTextRendererActions.copy(text);
      }}
      onCopyColor={(hex) => {
        void copyImagePaletteColor(hex);
      }}
      projectPath={currentProject.projectPath}
      thumbnailStore={imageAssetThumbnailStore}
      onVisibleFileIdsChange={loadVisibleImageAssetThumbnails}
      readOriginal={readImageOriginal}
      onBackToCanvas={restoreCanvas}
      onLocateImage={locateImage}
      statusToast={browsing && renderProjectStatusToast()}
    />
  );
  const panels = (
    <>
      {(isDesktopProjectRenderer || isAgentBrowserRoute) && (
        <PresentationDeck
          images={presentationImageOptions}
          key={currentProject.projectPath}
          project={currentProject.projectPath}
          bridge={desktopBridge}
          disabled={browsing}
          registerLinkedPreview={(fn) => {
            linked.preview.current = fn;
          }}
          directoryActions={
            isDesktopProjectRenderer
              ? {
                  files: linked.files,
                  manage: openDirectorySettings,
                  locate: linked.locate,
                  add: linked.addFromPreview,
                  placements: linked.placements,
                }
              : undefined
          }
          registerQuickLook={(fn) => {
            openQuickLookRef.current = fn;
          }}
          onSnapshot={(slide, bitmap) => {
            const anchor = excalidrawAPIRef.current
              ?.getSceneElements()
              .find((el) => el.id === slide.id && !el.isDeleted);
            return insertCardSnapshot(slide.name || "HTML", bitmap, anchor);
          }}
          getSelectedIds={() => {
            const selected =
              excalidrawAPIRef.current?.getAppState().selectedElementIds ?? {};
            return Object.keys(selected).filter((id) => selected[id]);
          }}
          getSlides={getBoardSlides}
          imageTools={{
            records: currentProject.imageRecords,
            onCopyText: (text) => {
              void clipboardTextRendererActions.copy(text);
            },
            onCopyColor: (hex) => {
              void copyImagePaletteColor(hex);
            },
          }}
          placement={(file) => {
            const item = projectAssetItems.find((asset) =>
              "fileId" in asset
                ? file.kind === "image" && file.asset === asset.fileId
                : file.asset
                ? asset.asset === file.asset
                : asset.elementIds.includes(file.id),
            );
            if (!item) return;
            return {
              onBoard:
                "fileId" in item
                  ? onCanvasImages.has(item.fileId)
                  : !!item.elementIds.length,
              add: () => assetPlacement.add([item.id]),
              locate: () => assetPlacement.locate(item.id),
            };
          }}
          original={readImageOriginal}
        />
      )}
      {isDesktopProjectRenderer &&
        workspace.state.panes.map(
          (pane) =>
            pane.kind === "grid" && (
              <MaterialsBrowser
                key={pane.id}
                pane={pane}
                linked={linked}
                onManage={openDirectorySettings}
                items={projectAssetItems}
                records={currentProject.imageRecords}
                onCanvas={onCanvasImages}
                project={currentProject.projectPath}
                bridge={desktopBridge}
                getSlides={getBoardSlides}
                preview={(files, id) => linked.preview.current?.(files, id)}
                actions={assetPlacement}
                notify={projectNoticeRendererActions.show}
                renderGrid={renderBrowse}
              />
            ),
        )}
    </>
  );
  const placeRoomLinkedFile = async (file: LinkedFile) => {
    const collect = desktopBridge.collectRoomLinkedFile;
    const api = excalidrawAPIRef.current;
    const active = currentProjectRef.current;
    if (!collect || !api || !active) {
      throw new Error(copy.workbench.fileUnavailable);
    }
    const collected = await collect(file.id);
    if (
      excalidrawAPIRef.current !== api ||
      currentProjectRef.current?.projectPath !== active.projectPath
    ) {
      return;
    }
    const appState = api.getAppState();
    const zoom = appState.zoom.value || 1;
    const centerX = -appState.scrollX + appState.width / (2 * zoom);
    const centerY = -appState.scrollY + appState.height / (2 * zoom);
    let nextElement: ExcalidrawElement;
    if (collected.kind === "image") {
      const latest = currentProjectRef.current;
      const mergedProject =
        latest && latest.projectPath === active.projectPath
          ? {
              ...latest,
              imageRecords: {
                ...latest.imageRecords,
                ...collected.imageRecords,
              },
            }
          : null;
      if (mergedProject) {
        updateCurrentProject(mergedProject);
      }
      const maxEdge = 480;
      const rawW = collected.width || 360;
      const rawH = collected.height || 360;
      const scale = Math.min(1, maxEdge / Math.max(rawW, rawH));
      const width = Math.max(1, Math.round(rawW * scale));
      const height = Math.max(1, Math.round(rawH * scale));
      nextElement = newImageElement({
        type: "image",
        fileId: collected.fileId as FileId,
        status: "saved",
        scale: [1, 1],
        x: Math.round(centerX - width / 2),
        y: Math.round(centerY - height / 2),
        width,
        height,
      });
      if (mergedProject) {
        await hydrateImageRecords(mergedProject, [collected.fileId]).catch(
          () => undefined,
        );
      }
      if (
        excalidrawAPIRef.current !== api ||
        currentProjectRef.current?.projectPath !== active.projectPath
      ) {
        return;
      }
    } else if (collected.kind === "html") {
      const { width, height } = defaultCardSizeForAsset(
        collected.asset,
        collected.name,
      );
      nextElement = newEmbeddableElement({
        type: "embeddable",
        x: Math.round(centerX - width / 2),
        y: Math.round(centerY - height / 2),
        width,
        height,
        strokeColor: "transparent",
        roughness: 0,
        link: PRESENTATION_LINK_PREFIX + encodeURIComponent(collected.asset),
        customData: {
          presentationName: collected.name,
          size: collected.size,
        },
      });
    } else {
      const width = 420;
      const height = 320;
      nextElement = newEmbeddableElement({
        type: "embeddable",
        x: Math.round(centerX - width / 2),
        y: Math.round(centerY - height / 2),
        width,
        height,
        strokeColor: "transparent",
        roughness: 0,
        link: noteLink,
        customData: {
          markdown: collected.text,
        },
      });
    }
    api.updateScene({
      elements: appendElementsWithSyncedIndices(
        api.getSceneElementsIncludingDeleted(),
        [nextElement],
      ),
      appState: {
        selectedElementIds: { [nextElement.id]: true },
      },
      captureUpdate: CaptureUpdateAction.IMMEDIATELY,
    });
    projectNoticeRendererActions.show(
      copy.agentBoard.materials.placedNotice(collected.name),
    );
  };
  const agentBoardMaterialsDrawer = (
    <AgentBoardMaterialsDrawer
      rootRef={imageAssetDockRef}
      open={assetDockOpen}
      onOpenChange={setAssetDockOpen}
      items={projectAssetItems}
      onBoardImageFileIds={onCanvasImages}
      selectedFileId={selectedRecord?.fileId}
      selectedElementIds={agentBoardSelectedIds}
      thumbnailProjectPath={currentProject.projectPath}
      thumbnailStore={imageAssetThumbnailStore}
      onVisibleFileIdsChange={loadVisibleImageAssetThumbnails}
      onLocateItem={(item) => {
        if ("fileId" in item) {
          const record = currentProject.imageRecords[item.fileId];
          if (record) {
            setSelectedRecord(record);
            setSelectedTask(null);
          }
          void imageRecordLocatorRendererActions.locateImageRecord(item.fileId);
        } else if (item.elementIds[0]) {
          locateElement(item.elementIds[0]);
        }
      }}
      onQuickLookItem={(item) => {
        if ("fileId" in item) {
          const liveImage = excalidrawAPIRef.current
            ?.getSceneElements()
            .find(
              (el) =>
                !el.isDeleted && el.type === "image" && el.fileId === item.fileId,
            );
          if (liveImage) {
            openQuickLookRef.current?.([liveImage.id]);
          }
        } else if (item.elementIds[0]) {
          openQuickLookRef.current?.([item.elementIds[0]]);
        }
      }}
      readLinkedDirectories={desktopBridge.readRoomLinkedDirectories}
      onPlaceLinkedFile={
        desktopBridge.collectRoomLinkedFile ? placeRoomLinkedFile : undefined
      }
      refreshKey={deliveryRefreshSeq}
    />
  );
  const assetSidebar = (
    <ImageAssetSidebar
      rootRef={imageAssetDockRef}
      open={assetDockOpen}
      onOpenChange={setAssetDockOpen}
      records={imageAssetItems}
      selectedFileId={selectedRecord?.fileId}
      onVisibleFileIdsChange={loadVisibleImageAssetThumbnails}
      thumbnailProjectPath={currentProject.projectPath}
      thumbnailStore={imageAssetThumbnailStore}
      onSelectRecord={(fileId) => {
        const record = currentProject.imageRecords[fileId];
        if (record) {
          setSelectedRecord(record);
          setSelectedTask(null);
          setInspectorDockOpen(true);
        }
        const item = imageAssetItems.find(
          (candidate) => candidate.fileId === fileId,
        );
        if (
          item?.statusLabels.some(
            (label) =>
              label === copy.agentUi.imageAsset.onBoard ||
              label === copy.agentUi.imageAsset.reference,
          )
        ) {
          void imageRecordLocatorRendererActions.locateImageRecord(fileId);
        }
      }}
    />
  );
  const copyForAgent = () => {
    void getBoardInstruction?.()
      .then(clipboardTextRendererActions.copy)
      .then((copied) => {
        if (copied)
          projectNoticeRendererActions.show(
            copy.menu.boardLinkInstructionCopied,
          );
      })
      .catch((error) => {
        projectNoticeRendererActions.show(formatProjectSaveError(error));
      });
  };
  const withCanvas = (
    action: (api: NonNullable<typeof excalidrawAPIRef.current>) => void,
  ) => {
    const run = () => {
      if (excalidrawAPIRef.current) action(excalidrawAPIRef.current);
    };
    if (!browsing) return run();
    restoreCanvas();
    appRootRef.current?.ownerDocument.defaultView?.requestAnimationFrame(run);
  };
  const exportImage = (api: NonNullable<typeof excalidrawAPIRef.current>) =>
    api.updateScene({
      appState: { openDialog: { name: "imageExport" } },
    });
  const workbench = (
    <div
      ref={appRootRef}
      className={appClassName}
      onDragOverCapture={(event) => {
        if (
          browsing &&
          !(event.target as Element).closest?.(".linked-browser")
        ) {
          event.preventDefault();
          event.stopPropagation();
        }
      }}
      onDropCapture={(event) => {
        if (
          browsing &&
          !(event.target as Element).closest?.(".linked-browser")
        ) {
          event.preventDefault();
          event.stopPropagation();
        }
      }}
    >
      {isDesktopProjectRenderer ? (
        <WorkbenchTopbar
          projectName={currentProject.project.name}
          navigationToggle={restoreNavigation}
          onFit={() => withCanvas(fitBoard)}
          onExport={
            desktopBridge.saveProjectImageExport
              ? () => withCanvas(exportImage)
              : undefined
          }
          onCopyForAgent={copyForAgent}
          onSettings={() => {
            setAppSettingsCategory("general");
            setAppSettingsOpen(true);
          }}
        />
      ) : (
        restoreNavigation
      )}
      <AppErrorBanners
        startupError={startupError}
        projectError={
          projectError ??
          (desktopBridge.resolveProjectStorage &&
          currentProject &&
          projectRoomError
            ? null
            : projectRoomError)
        }
        projectRecovery={
          desktopBridge.resolveProjectStorage &&
          currentProject &&
          projectRoomError
            ? {
                message: projectRoomError,
                actionLabel: "处理文件变化",
                actionPendingLabel: "正在处理…",
                pending: resolvingProjectStorage,
                onAction: () => void resolveProjectStorage(),
              }
            : null
        }
      />
      {globalDialogs}
      <ProjectRenderBoundary
        projectKey={projectRenderKey}
        onError={projectRenderBoundaryRendererActions.reportRenderError}
        onReset={projectRenderBoundaryRendererActions.resetProjectView}
      >
        <WorkspaceRail
          panels={panels}
          onCanvasMove={() => excalidrawAPIRef.current?.refresh()}
        >
          <div
            ref={canvasContainerRef}
            onDoubleClickCapture={(event) => {
              if (
                !(isDesktopProjectRenderer || isAgentBrowserRoute) ||
                !(
                  event.target instanceof
                  event.currentTarget.ownerDocument.defaultView!
                    .HTMLCanvasElement
                )
              )
                return;
              const selected =
                excalidrawAPIRef.current?.getAppState().selectedElementIds;
              const cards = event.currentTarget.querySelectorAll<HTMLElement>(
                "[data-file-card-id]",
              );
              for (const node of cards) {
                if (!selected?.[node.dataset.fileCardId!]) continue;
                const r = node.getBoundingClientRect();
                if (
                  event.clientX < r.left ||
                  event.clientX > r.right ||
                  event.clientY < r.top ||
                  event.clientY > r.bottom
                )
                  continue;
                event.preventDefault();
                event.stopPropagation();
                const win = node.ownerDocument.defaultView!;
                node.dispatchEvent(new win.Event("corestudio-file-activate"));
                break;
              }
            }}
            onDragOverCapture={(event) => {
              if (
                !browsing &&
                (event.dataTransfer.types.includes(linkedDragType) ||
                  event.dataTransfer.types.includes(projectAssetDragType))
              ) {
                event.preventDefault();
                event.stopPropagation();
                event.dataTransfer.dropEffect = "copy";
              }
            }}
            onDropCapture={(event) => {
              if ((event.target as Element).closest?.(".linked-browser"))
                return;
              const local =
                event.dataTransfer.types.includes(projectAssetDragType);
              if (local || event.dataTransfer.types.includes(linkedDragType)) {
                event.preventDefault();
                event.stopPropagation();
                const api = excalidrawAPIRef.current;
                if (!browsing && api && projectRoomReady)
                  (local ? assetPlacement : linked).acceptDrop(
                    event.dataTransfer,
                    viewportCoordsToSceneCoords(event, api.getAppState()),
                  );
                return;
              }
              const save = desktopBridge.importHtmlPresentation;
              const api = excalidrawAPIRef.current;
              if (browsing || !api || !save || !projectRoomReady) return;
              const files = Array.from(event.dataTransfer.files);
              droppedSvgs.current = files.filter((file) =>
                /\.svg$/i.test(file.name),
              );
              const projectPath = currentProject.projectPath;
              routeProjectFileDrop(
                event,
                async (cards, point, directories) => {
                  await dropHtmlPresentations(
                    cards,
                    point,
                    api,
                    projectPath,
                    (project, file) =>
                      directories.has(file)
                        ? desktopBridge.importPresentationDirectory!(
                            project,
                            file,
                          )
                        : isHtmlFile(file.name)
                        ? save(project, file)
                        : desktopBridge.importDocument!(project, file),
                    () =>
                      currentProjectRef.current?.projectPath === projectPath &&
                      excalidrawAPIRef.current === api,
                    (message) => projectNoticeRendererActions.show(message),
                  );
                  presentations.refresh();
                },
                (error) =>
                  projectNoticeRendererActions.show(
                    formatProjectSaveError(error),
                  ),
              );
            }}
            className={canvasClassName}
            inert={browsing}
            aria-hidden={browsing || undefined}
          >
            {isEditorInitializing || !projectRoomReady ? (
              <EditorLoadingOverlay
                mode={
                  agentConnectionEnded
                    ? "connection-ended"
                    : isAgentBrowserRoute && agentBoardRefreshRequired
                    ? "refresh-required"
                    : "loading"
                }
                onReload={
                  isAgentBrowserRoute && agentBoardRefreshRequired
                    ? () => window.location.reload()
                    : undefined
                }
              />
            ) : null}
            {!browsing && renderProjectStatusToast()}
            <Suspense fallback={null}>
              <LazyExcalidraw
                onLinkOpen={(element, event) => {
                  if (
                    presentationAssetFromLink(element.link) ||
                    documentAssetFromLink(element.link) ||
                    sourceIdFromLink(element.link) ||
                    element.link === noteLink
                  )
                    event.preventDefault();
                }}
                validateEmbeddable={(link) =>
                  presentationAssetFromLink(link) ||
                  documentAssetFromLink(link) ||
                  sourceIdFromLink(link) ||
                  link === noteLink
                    ? true
                    : undefined
                }
                renderEmbeddable={(element) => {
                  const doc = documentAssetFromLink(element.link);
                  if (doc || element.link === noteLink) {
                    const inline = doc
                      ? undefined
                      : String(element.customData?.markdown ?? "");
                    const metadata = doc
                      ? presentations.files.find((file) => file.asset === doc)
                      : undefined;
                    const cardName =
                      doc?.split("/").pop() ?? markdownTitle(inline ?? "");
                    return (
                      <ProjectFileCard
                        key={currentProject.projectPath + element.id}
                        id={element.id}
                        project={currentProject.projectPath}
                        asset={doc ?? undefined}
                        name={cardName}
                        size={
                          metadata?.size ??
                          (typeof element.customData?.size === "number"
                            ? element.customData.size
                            : undefined)
                        }
                        inline={inline}
                        editable={
                          isDesktopProjectRenderer ||
                          (!doc && element.link === noteLink)
                        }
                        externalHud={isDesktopProjectRenderer}
                        bridge={desktopBridge}
                        onSnapshot={(bitmap) =>
                          insertCardSnapshot(cardName, bitmap, element)
                        }
                        onVideoAspect={(videoWidth, videoHeight) => {
                          if (element.customData?.videoAspectFitted) return;
                          const api = excalidrawAPIRef.current;
                          if (!api) return;
                          const ratio = videoWidth / videoHeight;
                          const nextWidth =
                            ratio >= 1
                              ? 640
                              : Math.max(
                                  240,
                                  Math.min(560, Math.round(560 * ratio)),
                                );
                          const nextHeight =
                            ratio >= 1
                              ? Math.max(
                                  240,
                                  Math.min(640, Math.round(640 / ratio)),
                                )
                              : 560;
                          api.updateScene({
                            elements: api
                              .getSceneElementsIncludingDeleted()
                              .map((el) =>
                                el.id === element.id && !el.isDeleted
                                  ? newElementWith(el, {
                                      width: nextWidth,
                                      height: nextHeight,
                                      customData: {
                                        ...el.customData,
                                        videoAspectFitted: true,
                                      },
                                    })
                                  : el,
                              ),
                            captureUpdate: CaptureUpdateAction.NEVER,
                          });
                        }}
                        onSaveInline={(before, source) => {
                          const api = excalidrawAPIRef.current;
                          const elements =
                            api?.getSceneElementsIncludingDeleted();
                          const live = elements?.find(
                            (el) => el.id === element.id && !el.isDeleted,
                          );
                          if (
                            !api ||
                            !elements ||
                            !live ||
                            live.customData?.markdown !== before
                          )
                            throw new Error(copy.workbench.noteConflict);
                          api.updateScene({
                            elements: elements.map((el) =>
                              el === live
                                ? newElementWith(el, {
                                    customData: {
                                      ...el.customData,
                                      markdown: source,
                                    },
                                  })
                                : el,
                            ),
                            captureUpdate: CaptureUpdateAction.IMMEDIATELY,
                          });
                        }}
                        onSave={presentations.refresh}
                      />
                    );
                  }
                  const renderHtml = (asset: string, name: string) => (
                    <HtmlPresentationCard
                      images={presentationImageOptions}
                      onInspect={() => inspectCard(element.id)}
                      onOpenFullscreen={() =>
                        openQuickLookRef.current?.([element.id])
                      }
                      viewport={element.customData?.presentationViewport}
                      onViewport={(mode) => {
                        const api = excalidrawAPIRef.current;
                        if (!api) return;
                        api.updateScene({
                          elements: api
                            .getSceneElementsIncludingDeleted()
                            .map((el) =>
                              el.id === element.id && !el.isDeleted
                                ? newElementWith(el, {
                                    customData: {
                                      ...el.customData,
                                      presentationViewport: mode,
                                    },
                                  })
                                : el,
                            ),
                          captureUpdate: CaptureUpdateAction.IMMEDIATELY,
                        });
                      }}
                      elementId={element.id}
                      externalHud={isDesktopProjectRenderer}
                      key={currentProject.projectPath + asset}
                      projectPath={currentProject.projectPath}
                      asset={asset}
                      name={typeof name === "string" ? name : asset}
                      permissions={desktopBridge}
                      open={desktopBridge.openHtmlPresentation}
                    />
                  );
                  const source = sourceIdFromLink(element.link);
                  if (source)
                    return (
                      <LinkedFileCard
                        key={source + element.id}
                        id={element.id}
                        sourceId={source}
                        renderHtml={renderHtml}
                        onInspect={() => inspectCard(element.id)}
                        onPreview={() =>
                          openQuickLookRef.current?.([element.id])
                        }
                      />
                    );
                  const asset = presentationAssetFromLink(element.link);
                  const name = element.customData?.presentationName;
                  return asset
                    ? renderHtml(asset, typeof name === "string" ? name : asset)
                    : null;
                }}
                generateIdForFile={
                  isDesktopProjectRenderer ? registerImage : undefined
                }
                interaction={!browsing}
                langCode={locale}
                wheelZoomSensitivity={getTrackpadZoomSensitivity(
                  trackpadZoomSpeed,
                )}
                initialData={initialData}
                onInitialize={initializeCanvas}
                onExcalidrawAPI={attachCanvasApi}
                onPointerUpdate={trackCanvasPointer}
                onScrollChange={(scrollX, scrollY, zoom) => {
                  viewportChangeRendererActions.changeViewport(
                    scrollX,
                    scrollY,
                    zoom,
                  );
                  if (!isDesktopProjectRenderer) return;
                  const api = excalidrawAPIRef.current;
                  if (!api) return;
                  const appState = api.getAppState();
                  const viewport: CanvasViewportSnapshot = {
                    scrollX,
                    scrollY,
                    zoom: zoom.value,
                    offsetLeft: appState.offsetLeft,
                    offsetTop: appState.offsetTop,
                    width: appState.width,
                    height: appState.height,
                  };
                  setCanvasHudState((prev) =>
                    prev.items.length || prev.selectionBounds
                      ? { ...prev, viewport }
                      : prev,
                  );
                }}
                onCopy={projectClipboardRendererActions.copyElements}
                onCopyAsPng={
                  projectClipboardRendererActions.prepareImageExportFiles
                }
                onPaste={projectImageImportRendererActions.pasteClipboardImage}
                onChange={handleCanvasSceneChange}
                UIOptions={canvasUIOptions}
                detectScroll={split}
                handleKeyboardGlobally={!isDesktopProjectRenderer && !browsing}
                autoFocus={true}
                renderSelectedShapeActions={
                  isDesktopProjectRenderer &&
                  ((!fileSelected && !generationActive) || isImageCropping)
                    ? undefined
                    : ({
                        fullSelectedShapeActions,
                        shouldRenderSelectedShapeActions,
                      }) => (
                        <InspectorSidebar
                          desktopWorkbench={isDesktopProjectRenderer}
                          multipleFiles={
                            !selectedTask &&
                            canvasHudState.selectedIds.length > 1
                          }
                          linkedControls={
                            linked.selection.length &&
                            linked.selection.length ===
                              canvasHudState.selectedIds.length ? (
                              <LinkedInspector linked={linked} />
                            ) : undefined
                          }
                          presentation={
                            linked.selection.length
                              ? {
                                  label: copy.linked.external,
                                  name:
                                    linked.selection.length > 1
                                      ? copy.linked.selection +
                                        " " +
                                        linked.selection.length
                                      : linked.selectedFile
                                      ? sourceName(linked.selectedFile)
                                      : linked.selection[0].name,
                                  sizeLabel:
                                    linked.selection.length === 1 &&
                                    linked.selectedFile
                                      ? formatFileSize(linked.selectedFile.size)
                                      : "",
                                }
                              : selectedPresentation
                              ? {
                                  name: selectedPresentation.title,
                                  label: selectedPresentation.sourceLabel,
                                  sizeLabel: selectedPresentation.sizeLabel,
                                }
                              : undefined
                          }
                          presentationControlsRef={setInspectorHost}
                          onReuseGeneration={
                            selectedTask ? undefined : reuseGeneration
                          }
                          svgSource={
                            selectedRecord?.mimeType === "image/svg+xml" ? (
                              <SvgSource
                                fileId={selectedRecord.fileId}
                                readOriginal={readImageOriginal}
                                copyText={clipboardTextRendererActions.copy}
                              />
                            ) : null
                          }
                          readOriginal={readImageOriginal}
                          onCopyColor={(hex) => {
                            void copyImagePaletteColor(hex);
                          }}
                          projectPath={currentProject?.projectPath}
                          rootRef={inspectorDockRef}
                          open={inspectorDockOpen && !generationActive}
                          onOpenChange={setInspectorDockOpen}
                          selectedShapeActions={fullSelectedShapeActions}
                          shouldRenderSelectedShapeActions={
                            shouldRenderSelectedShapeActions
                          }
                          isImageCropping={isImageCropping}
                          onFinishImageCropping={finishImageCropping}
                          record={selectedRecord}
                          ancestorRecords={
                            selectedImageRelationship.ancestorRecords
                          }
                          descendantRecords={
                            selectedImageRelationship.descendantRecords
                          }
                          task={selectedTask}
                          onCopyPrompt={() => {
                            void imageAssetRendererActions.copyPrompt();
                          }}
                          onCopyImageId={() => {
                            if (selectedRecord?.fileId) {
                              void clipboardTextRendererActions.copy(
                                selectedRecord.fileId,
                              );
                            }
                          }}
                          onCopyTaskError={() => {
                            void generationErrorRendererActions.copyTaskError();
                          }}
                          onLocateImageRecord={(fileId) => {
                            void imageRecordLocatorRendererActions.locateImageRecord(
                              fileId,
                            );
                          }}
                          onLocatePromptReference={(reference) => {
                            void imageRecordLocatorRendererActions.locatePromptReference(
                              reference,
                            );
                          }}
                        />
                      )
                }
              >
                {!isAgentBrowserRoute && desktopBridge.saveProjectImageExport && (
                  <Suspense fallback={null}>
                    <LazyProjectImageExportDialog
                      prepareFiles={
                        projectClipboardRendererActions.prepareImageExportFiles
                      }
                      save={desktopBridge.saveProjectImageExport}
                      onError={(error) =>
                        projectNoticeRendererActions.show(
                          formatProjectSaveError(error),
                        )
                      }
                    />
                  </Suspense>
                )}
                {!isDesktopProjectRenderer && (
                  <LazyProjectMainMenu
                    onExportImage={
                      !isAgentBrowserRoute &&
                      desktopBridge.saveProjectImageExport
                        ? () => withCanvas(exportImage)
                        : undefined
                    }
                    canvasUtilityActionsVisible={!isAgentBrowserRoute}
                    onCopyBoardLinkInstruction={copyForAgent}
                    onSwitchProject={
                      isAgentBrowserRoute
                        ? () => {
                            void desktopBridge
                              .switchAgentBoardProject?.()
                              .catch((error) => {
                                setProjectError(formatProjectSaveError(error));
                              });
                          }
                        : undefined
                    }
                  />
                )}
                {isDesktopProjectRenderer && !browsing && (
                  <Suspense fallback={null}>
                    <LazyProjectCanvasToolbar
                      onGenerate={
                        generationEnabled ? () => openGeneration() : undefined
                      }
                    />
                  </Suspense>
                )}
                <ExcalidrawThemeTokenBridge targetRef={appRootRef} />
              </LazyExcalidraw>
            </Suspense>
            {(isAgentBrowserRoute || isDesktopProjectRenderer) &&
              projectRoomReady &&
              deliveredIds.length > 0 &&
              excalidrawAPIRef.current && (
                <AgentDeliveryNotice
                  api={excalidrawAPIRef.current}
                  elementId={deliveredIds[deliveredIds.length - 1]}
                  elementIds={deliveredIds}
                  hidden={false}
                  raised={
                    isAgentBrowserRoute &&
                    Boolean(agentBoardSelectionReference)
                  }
                  onDismiss={dismissDelivery}
                />
              )}
            {isAgentBrowserRoute ? (
              <AgentBoardSelectionBar
                projectName={currentProject.project.name}
                projectId={currentProject.project.projectId ?? ""}
                reference={agentBoardSelectionReference}
                onClearSelection={clearAgentBoardSelection}
              />
            ) : null}
            {isDesktopProjectRenderer ? (
              <CanvasFileHudOverlay
                generation={
                  selectedTask ? { retry: reuseGeneration } : undefined
                }
                onOpenAlongside={openBoardFiles}
                selectionBounds={canvasHudState.selectionBounds}
                onInspect={inspectCard}
                items={canvasHudState.items.map((item) => {
                  const file = item.sourceId && linked.files.get(item.sourceId);
                  return file
                    ? { ...item, name: sourceName(file), kind: file.kind }
                    : item;
                })}
                viewport={canvasHudState.viewport}
                selectedIds={canvasHudState.selectedIds}
                disabled={browsing}
                onQuickLook={(ids) => openQuickLookRef.current?.(ids)}
              />
            ) : null}
            {isDesktopProjectRenderer
              ? generationPanel
              : isAgentBrowserRoute
              ? agentBoardMaterialsDrawer
              : assetSidebar}
          </div>
        </WorkspaceRail>
      </ProjectRenderBoundary>
    </div>
  );
  return (
    <PresentationInspectorHost.Provider value={inspectorTarget}>
      <LinkedSources.Provider value={linkedContext}>
        {isDesktopProjectRenderer ? (
          <WorkspaceProvider workspace={workspace}>
            {workbench}
          </WorkspaceProvider>
        ) : (
          workbench
        )}
      </LinkedSources.Provider>
    </PresentationInspectorHost.Provider>
  );
};

export default App;
