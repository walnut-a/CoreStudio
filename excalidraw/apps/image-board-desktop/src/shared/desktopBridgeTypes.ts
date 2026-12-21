import type {
  ImagePromptReferenceRecord,
  ImageAssetRendition,
  ImageAssetRequestRendition,
  ImageGenerationOrigin,
  ImageRecordMap,
  ImageSourceType,
  ProjectManifest,
  ProjectAgentAccess,
  ProjectImageWritebackTransaction,
  ProjectImageWritebackJournalReadIssue,
  ProjectImageRecordReadIssue,
  ProjectThumbnailReadMode,
} from "./projectTypes";
import type {
  ProjectRecordBoardPresence,
  ProjectRecordExplanation,
} from "./projectRecordIntegrity";
import type {
  GenerationSource,
  GenerationRequest,
  GenerationResponse,
  ProviderId,
  ProviderSettings,
} from "./providerTypes";
import type { ModelCatalogSnapshot } from "./modelCatalogContract";
import type {

  AgentRendererCommandRequest,
} from "./agentBridgeTypes";
import type {
  DesktopLocalePreference,
  DesktopLocaleSettings,
} from "./desktopLocale";
import type {
  DesktopCanvasInteractionSettings,
  DesktopCanvasPreferences,
  TrackpadZoomSpeed,
} from "./canvasInteractionSettings";
import type {
  DesktopAppUpdateAvailability,
  DesktopAppUpdateCheckResponse,
} from "./appUpdate";
import type {
  DesktopProjectRoomJoinInput,
  ProjectRoomEvent,
  ProjectRoomOperationResult,
  ProjectRoomParticipant,
  ProjectRoomSceneElement,
  ProjectRoomSceneOperation,
  ProjectRoomSnapshot,
} from "./projectRoomProtocol";

export const IPC_CHANNELS = {
  createProject: "image-board:create-project",
  openProject: "image-board:open-project",
  resolveProjectStorage: "image-board:resolve-project-storage",
  openRecentProject: "image-board:open-recent-project",
  loadRecentProjects: "image-board:load-recent-projects",
  removeRecentProject: "image-board:remove-recent-project",
  readProjectAssetPayloads: "image-board:read-project-asset-payloads",
  confirmProjectImage: "image-board:confirm-project-image",
  inspectProjectHealth: "image-board:inspect-project-health",
  rebuildProjectThumbnails: "image-board:rebuild-project-thumbnails",
  persistImageAssets: "image-board:persist-image-assets",
  updateImageRecordMetadata: "image-board:update-image-record-metadata",
  beginImageWriteback: "image-board:begin-image-writeback",
  commitImageWriteback: "image-board:commit-image-writeback",
  rollbackImageWriteback: "image-board:rollback-image-writeback",
  presentationPointer: "image-board:presentation-pointer",
  presentationTitlebar: "image-board:presentation-titlebar",
  setPresentationFullscreen: "image-board:set-presentation-fullscreen",
  copyDroppedImage: "image-board:copy-dropped-image",
  linkedDirectories: "image-board:linked-directories",
  linkedChanges: "image-board:linked-changes",
  linkedPreview: "image-board:linked-preview",
  collectLinkedFile: "image-board:collect-linked-file",
  importDocument: "image-board:import-document",
  accessDocument: "image-board:access-document",
  saveMarkdown: "image-board:save-markdown",
  listHtmlPresentations: "image-board:list-html-presentations",
  presentationCover: "image-board:presentation-cover",
  presentationSurface: "image-board:presentation-surface",
  presentationSource: "image-board:presentation-source",
  importPresentationDirectory: "image-board:import-presentation-directory",
  importHtmlPresentation: "image-board:import-html-presentation",
  openHtmlPresentation: "image-board:open-html-presentation",
  htmlPresentationAccess: "image-board:html-presentation-access",
  htmlPresentationEvent: "image-board:html-presentation-event",
  importImages: "image-board:import-images",
  cleanProjectCache: "image-board:clean-project-cache",
  revealProjectInFinder: "image-board:reveal-project-in-finder",
  getStableAgentBoardUrl: "image-board:get-stable-agent-board-url",
  loadAppInfo: "image-board:load-app-info",
  loadAppUpdateAvailability: "image-board:load-app-update-availability",
  checkForAppUpdates: "image-board:check-for-app-updates",
  appUpdateAvailabilityChanged: "image-board:app-update-availability-changed",
  openExternal: "image-board:open-external",
  inspectAgentIntegration: "image-board:inspect-agent-integration",
  installAgentIntegration: "image-board:install-agent-integration",
  removeAgentIntegration: "image-board:remove-agent-integration",
  loadProviderSettings: "image-board:load-provider-settings",
  saveProviderSettings: "image-board:save-provider-settings",
  saveProjectGenerationModelSelection:
    "image-board:save-project-generation-model-selection",
  deleteProviderSettings: "image-board:delete-provider-settings",
  generationEnabledChanged: "image-board:generation-enabled-changed",
  setGenerateComposerVisible: "image-board:set-generate-composer-visible",
  refreshModelCatalog: "image-board:refresh-model-catalog",
  generateImages: "image-board:generate-images",
  cancelGenerateImages: "image-board:cancel-generate-images",
  readClipboardImage: "image-board:read-clipboard-image",
  saveProjectImageExport: "image-board:save-project-image-export",
  writeProjectClipboard: "image-board:write-project-clipboard",
  loadLocaleSettings: "image-board:load-locale-settings",
  localeSettingsChanged: "image-board:locale-settings-changed",
  saveLocalePreference: "image-board:save-locale-preference",
  loadCanvasInteractionSettings: "image-board:load-canvas-interaction-settings",
  saveNavigationCollapsed: "image-board:save-navigation-collapsed",
  openAppSettings: "image-board:open-app-settings",
  projectSettingsVisibility: "image-board:project-settings-visibility",
  projectViewLeft: "image-board:project-view-left",
  saveTrackpadZoomSpeed: "image-board:save-trackpad-zoom-speed",
  saveCanvasPreferences: "image-board:save-canvas-preferences",
  canvasInteractionSettingsChanged:
    "image-board:canvas-interaction-settings-changed",
  menuAction: "image-board:menu-action",
  nativeEditContextChanged: "image-board:native-edit-context-changed",
  rendererReady: "image-board:renderer-ready",
  projectStateChanged: "image-board:project-state-changed",
  flushProjectRoomRequest: "image-board:flush-project-room-request",
  flushProjectRoomResponse: "image-board:flush-project-room-response",
  agentCommandRequest: "image-board:agent-command-request",
  agentCommandResponse: "image-board:agent-command-response",
  getAgentBridgeStatus: "image-board:get-agent-bridge-status",
  setAgentBridgeEnabled: "image-board:set-agent-bridge-enabled",
  getAgentIntegrationSettings: "image-board:get-agent-integration-settings",
  setAgentImageGenerationEnabled:
    "image-board:set-agent-image-generation-enabled",
  projectRoomJoin: "image-board:project-room-join",
  projectRoomResync: "image-board:project-room-resync",
  projectRoomOperation: "image-board:project-room-operation",
  projectRoomFlushPersistence: "image-board:project-room-flush-persistence",
  projectRoomLeave: "image-board:project-room-leave",
  projectRoomCloseState: "image-board:project-room-close-state",
  projectRoomClose: "image-board:project-room-close",
  projectRoomEvent: "image-board:project-room-event",
  projectViewsState: "image-board:project-views-state",
  loadProjectViewsState: "image-board:load-project-views-state",
  agentActiveProjectsChanged: "image-board:agent-active-projects-changed",
  endAgentConnection: "image-board:end-agent-connection",
  loadAgentActiveProjects: "image-board:load-agent-active-projects",
  openProjectView: "image-board:open-project-view",
  activateProjectView: "image-board:activate-project-view",
  closeProjectView: "image-board:close-project-view",
  reorderProjectViews: "image-board:reorder-project-views",
  recoverProjectView: "image-board:recover-project-view",
  projectThemeChanged: "image-board:project-theme-changed",
} as const;

export type DesktopMenuAction =
  | "new-project"
  | "open-project"
  | "open-project-safe"
  | "open-recent-project"
  | "inspect-project-health"
  | "repair-project-thumbnails"
  | "clean-project-cache"
  | "project-opened"
  | "project-open-failed"
  | "import-images"
  | "generate-image"
  | "provider-settings"
  | "app-settings"
  | "edit-undo"
  | "edit-redo"
  | "edit-cut"
  | "edit-copy"
  | "edit-paste"
  | "edit-select-all"
  | "set-agent-bridge-enabled"
  | "reveal-project";

export interface DesktopMenuEvent {
  action: DesktopMenuAction;
  openRequestId?: number;
  projectPath?: string | null;
  projectBundle?: DesktopProjectBundle | null;
  errorMessage?: string | null;
  enabled?: boolean;
}

export interface DesktopProjectBundle {
  projectPath: string;
  project: ProjectManifest;
  sceneJson: string;
  imageRecords: ImageRecordMap;
  imageRecordReadIssues?: ProjectImageRecordReadIssue[];
  writebackJournalReadIssues?: ProjectImageWritebackJournalReadIssue[];
  safeMode?: boolean;
}

export interface DesktopCurrentProject {
  projectPath: string;
  name: string;
  agentAccess: ProjectAgentAccess;
}

export interface DesktopProjectStateChangedPayload {
  currentProject: DesktopCurrentProject | null;
}

export type DesktopProjectViewStatus = "ready" | "crashed";
export type DesktopProjectTheme = "light" | "dark";

export interface DesktopProjectViewEntry {
  projectPath: string;
  projectId: string;
  name: string;
  status: DesktopProjectViewStatus;
  webContentsId: number;
  safeMode?: boolean;
  theme?: DesktopProjectTheme;
}

export interface DesktopProjectViewOpenOptions {
  safeMode?: boolean;
}

export interface DesktopProjectViewsState {
  activeProjectPath: string | null;
  projects: DesktopProjectViewEntry[];
}

export type DesktopAgentActivityStatus =
  | "working"
  | "connected"
  | "reconnecting";

export interface DesktopAgentActivity {
  actorId: string;
  displayLabel: string;

  status: DesktopAgentActivityStatus;
}

export interface DesktopAgentActiveProject {
  projectId: string;
  projectPath: string;
  name: string;
  status: DesktopAgentActivityStatus;
  agentCount: number;
  agents: DesktopAgentActivity[];
}

export interface DesktopProjectThemeChangedPayload {
  projectPath: string;
  theme: DesktopProjectTheme;
}

export interface DesktopAgentBridgeStatus {
  enabled: boolean;
  ready: boolean;
  currentProject: DesktopCurrentProject | null;
  boardUrl: string | null;
}

export interface DesktopAgentIntegrationSettings { allowImageGeneration: boolean }

export interface RecentProjectEntry {
  projectId?: string;
  /** Legacy snapshot, ignored for reopening; device numbers are not durable. */
  directoryId?: string;
  projectPath: string;
  name: string;
  lastOpenedAt: string;
  selectionAvailability?: "current" | "available" | "unavailable";
}

export interface DesktopAppInfo {
  name: string;
  version: string;
  runtimeIdentity?: DesktopRuntimeIdentity;
}

export interface DesktopRuntimeIdentity {
  schemaVersion: 1;
  instanceKind:
    | "source-dev"
    | "packaged-preview"
    | "production"
    | "qa"
    | "packaged-dev";
  runtimeLabel: string;
  runtimeMode: string;
  appName: string;
  appPath: string;
  executable: string;
  userData: string;
  windowTitle: string;
  bridgePort: number;
  sessionPath: string;
  settingsDirectory: string;
  rendererUrl: string | null;
  debugPort: number | null;
  identityPath: string;
  mainPid: number;
  mainPgid: number;
  gitCommit: string;
  gitDirty: boolean;
  appVersion: string;
  buildId: string;
}

export interface ProjectAssetPayload {
  fileId: string;
  mimeType: string;
  dataBase64: string;
  width: number;
  height: number;
  createdAt: string;
  rendition?: ImageAssetRendition;
}

export interface RebuildProjectThumbnailsResult {
  generatedFileIds: string[];
  skippedFileIds: string[];
  failedFileIds: string[];
  skippedDetails?: ProjectRepairFileDetail[];
  failedDetails?: ProjectRepairFileDetail[];
  repairedGenerationRecordFileIds: string[];
  restoredBoardFileIds?: string[];
  restoredSceneJson?: string;
  backupPath?: string | null;
}

export type ProjectRepairFileDetailReason =
  | "record-missing"
  | "thumbnail-not-needed"
  | "thumbnail-cache-exists"
  | "thumbnail-source-unreadable"
  | "thumbnail-rebuild-failed"
  | "board-restore-failed";

export interface ProjectRepairFileDetail {
  fileId: string;
  reason: ProjectRepairFileDetailReason;
  message: string;
  path?: string;
}

export type ProjectHealthIssueSeverity = "info" | "warning" | "error";
export type ProjectHealthIssueResolutionStatus =
  | "repairable"
  | "manual"
  | "info";

export interface ProjectHealthIssueResolution {
  action?: "confirm-image";
  status: ProjectHealthIssueResolutionStatus;
  summary: string;
}

export interface ProjectHealthIssue {
  code:
    | "external-image-intake"
    | "changed-original-file"
    | "scene-parse-failed"
    | "missing-image-record"
    | "missing-asset-file"
    | "missing-thumbnail-cache"
    | "missing-preview-cache"
    | "orphan-image-record"
    | "orphan-generated-record"
    | "incomplete-generation-record"
    | "broken-parent-link"
    | "broken-prompt-reference"
    | "inconsistent-provenance"
    | "record-key-mismatch"
    | "invalid-record-field"
    | "invalid-provider-metadata"
    | "invalid-writeback-journal";
  severity: ProjectHealthIssueSeverity;
  fileId?: string;
  elementId?: string;
  path?: string;
  message: string;
  repairable: boolean;
  boardPresence?: ProjectRecordBoardPresence;
  resolution?: ProjectHealthIssueResolution;
}

export interface ProjectHealthReport {
  checkedAt: string;
  projectPath: string;
  imageRecordCount: number;
  generatedImageRecordCount: number;
  sceneImageFileCount: number;
  missingImageRecordFileIds: string[];
  unindexedAssetFileIds?: string[];
  missingAssetFileIds: string[];
  missingThumbnailFileIds: string[];
  missingPreviewFileIds: string[];
  orphanImageRecordFileIds: string[];
  orphanGeneratedImageRecordFileIds: string[];
  incompleteGenerationRecordFileIds: string[];
  brokenParentFileIds: string[];
  brokenPromptReferenceFileIds: string[];
  recordExplanations?: Record<string, ProjectRecordExplanation>;
  issues: ProjectHealthIssue[];
  summary: {
    errorCount: number;
    warningCount: number;
    repairableCount: number;
  };
}

export interface CleanProjectCacheResult {
  removedFileCount: number;
  removedBytes: number;
  skippedFileCount: number;
}

export interface PersistedImageAssetInput extends ProjectAssetPayload {
  contentHash?: string;
  localSourcePath?: string;
  localContentHash?: string;
  sourceFileName?: string;
  sourceType: ImageSourceType;
  generationOrigin?: ImageGenerationOrigin;
  generationSource?: GenerationSource;
  provider?: string;
  model?: string;
  prompt?: string;
  negativePrompt?: string;
  seed?: number | null;
  parentFileId?: string | null;
  promptReferences?: ImagePromptReferenceRecord[];
}

export interface ImportedImagePayload extends ProjectAssetPayload {
  fileName: string;
}

export type PublicProviderSettings = Partial<
  Record<
    ProviderId,
    Omit<ProviderSettings, "apiKey"> & {
      isConfigured: boolean;
    }
  >
>;

export interface ProviderConfigurationSnapshot {
  schemaVersion: 2;
  composerVisible?: boolean;
  defaultProvider: ProviderId | null;
  providers: PublicProviderSettings;
  modelCatalog?: ModelCatalogSnapshot;
}

export interface SaveProviderSettingsInput {
  provider: ProviderId;
  apiKey: string;
  displayName?: string;
  baseUrl?: string;
  defaultModel?: string;
  customModels?: ProviderSettings["customModels"];
}

export interface DeleteProviderSettingsInput {
  provider: ProviderId;
}

export type AgentIntegrationCheckId = "cli" | "skill" | "compatibility";
export type AgentIntegrationCheckStatus =
  | "ready"
  | "missing"
  | "outdated"
  | "broken";

export interface AgentIntegrationCheck {
  id: AgentIntegrationCheckId;
  status: AgentIntegrationCheckStatus;
  executablePath?: string;
  installedIntegrationVersion?: string | null;
}

export interface AgentIntegrationStatus {
  skillPath: string;
  canRemove: boolean;

  state: "ready" | "install" | "update" | "repair" | "error";
  command?: string;
  appVersion: string;
  integrationVersion: string;
  guideUrl: string;
  checks: AgentIntegrationCheck[];
  detectedAt: string;
}



export type AgentIntegrationInstallResult =
  | {
      ok: true;
      output: string;
      warning: string | null;
    }
  | {
      ok: false;
      error: string;
      details: string;
    };

export interface GenerateImagesInput {
  projectPath: string;
  generationJobId?: string;
  request: GenerationRequest;
}

export interface DesktopProjectRoomFlushRequest {
  requestId: number;
}

export interface DesktopProjectRoomFlushResponse {
  requestId: number;
  ok: boolean;
  errorMessage?: string | null;
}

export interface DesktopBridgeApi {
  confirmProjectImage?(input: {
    projectPath: string;
    relativePath: string;
  }): Promise<ProjectHealthReport>;
  createProject(): Promise<DesktopProjectBundle | null>;
  openProject(): Promise<DesktopProjectBundle | null>;
  resolveProjectStorage?(input: {
    projectPath: string;
  }): Promise<{ resolved: boolean; backupPath?: string }>;
  openRecentProject(projectPath: string): Promise<DesktopProjectBundle | null>;
  loadRecentProjects(): Promise<RecentProjectEntry[]>;
  removeRecentProject?(projectPath: string): Promise<RecentProjectEntry[]>;
  readProjectAssetPayloads(input: {
    projectPath: string;
    fileIds: string[];
    rendition?: ImageAssetRequestRendition;
    thumbnailMode?: ProjectThumbnailReadMode;
  }): Promise<ProjectAssetPayload[]>;
  inspectProjectHealth?(input: {
    projectPath: string;
  }): Promise<ProjectHealthReport>;
  rebuildProjectThumbnails?(input: {
    projectPath: string;
    fileIds: string[];
    force?: boolean;
    createBackup?: boolean;
  }): Promise<RebuildProjectThumbnailsResult>;
  cleanProjectCache?(input: {
    projectPath: string;
  }): Promise<CleanProjectCacheResult>;
  persistImageAssets(input: {
    projectPath: string;
    files: PersistedImageAssetInput[];
  }): Promise<ImageRecordMap>;
  updateImageRecordMetadata?(input: {
    projectPath: string;
    fileId: string;
    displayName: string | null;
  }): Promise<ImageRecordMap>;
  beginImageWriteback(input: {
    projectPath: string;
    files: PersistedImageAssetInput[];
  }): Promise<ProjectImageWritebackTransaction>;
  commitImageWriteback(input: {
    projectPath: string;
    transactionId: string;
  }): Promise<void>;
  rollbackImageWriteback(input: {
    projectPath: string;
    transactionId: string;
  }): Promise<ImageRecordMap>;
  onPresentationPointer?(
    listener: (point: { x: number; y: number } | null) => void,
  ): () => void;
  onPresentationTitlebar?(listener: (visible: boolean) => void): () => void;
  setPresentationFullscreen?(enabled: boolean, exitTo?: "popout"): Promise<void>;
  copyDroppedImage?(
    projectPath: string,
    file: File,
  ): Promise<ImageRecordMap[string] | null>;
  linkedDirectories?(
    projectPath: string,
    action: import("./linkedDirectories").LinkedDirectoryAction,
    folder?: File,
  ): Promise<import("./linkedDirectories").LinkedDirectoryResult>;
  onLinkedChanges?(
    listener: (
      snapshot: import("./linkedDirectories").LinkedDirectorySnapshot,
      error?: string,
    ) => void,
  ): () => void;
  linkedPreview?(
    projectPath: string,
    id: string,
    original?: boolean,
  ): Promise<string>;
  collectLinkedFile?(
    projectPath: string,
    id: string,
  ): Promise<import("./linkedDirectories").CollectedFile>;
  readRoomLinkedDirectories?(): Promise<
    import("./linkedDirectories").LinkedDirectorySnapshot
  >;
  collectRoomLinkedFile?(
    sourceId: string,
  ): Promise<import("./agentBridgeTypes").RoomCollectedLinkedFile>;
  importDocument?(projectPath: string, file: File): Promise<string | null>;
  accessDocument?(
    projectPath: string,
    asset: string,
    action: "thumbnail" | "read" | "read-text" | "url" | "reveal" | "open",
  ): Promise<string>;
  saveMarkdown?(
    projectPath: string,
    asset: string,
    before: string,
    source: string,
  ): Promise<void>;
  listHtmlPresentations?(
    projectPath: string,
  ): Promise<import("./htmlPresentation").PresentationFile[]>;
  presentationCover?(
    project: string,
    asset: string,
    discard?: boolean,
  ): Promise<string>;
  presentationSurface?(
    project: string,
    url: string,
    action: import("./htmlPresentation").PresentationSurfaceAction,
  ): Promise<import("./htmlPresentation").PresentationBitmap | undefined>;
  presentationSource?(
    project: string,
    asset: string,
    action: "read" | "edit",
  ): Promise<string>;
  importPresentationDirectory?(
    projectPath: string,
    folder: File,
  ): Promise<{ asset: string; name: string; size: number } | null>;
  importHtmlPresentation?(projectPath: string, file: File): Promise<string>;
  htmlPresentationAccess?(
    projectPath: string,
    asset: string,
    change?: import("./htmlPresentation").PresentationChange,
    folderFile?: File,
  ): Promise<import("./htmlPresentation").PresentationAccess>;
  onHtmlPresentationEvent?(
    listener: (event: import("./htmlPresentation").PresentationEvent) => void,
  ): () => void;
  openHtmlPresentation?(input: {
    projectPath: string;
    asset: string;
  }): Promise<string>;
  importImages(): Promise<ImportedImagePayload[]>;
  revealProjectInFinder(projectPath: string): Promise<void>;
  getStableAgentBoardUrl?(projectPath: string): Promise<string | null>;
  switchAgentBoardProject?(): Promise<void>;
  loadAppInfo?(): Promise<DesktopAppInfo>;
  loadAppUpdateAvailability?(): Promise<DesktopAppUpdateAvailability>;
  checkForAppUpdates?(): Promise<DesktopAppUpdateCheckResponse>;
  onAppUpdateAvailabilityChanged?(
    listener: (availability: DesktopAppUpdateAvailability) => void,
  ): () => void;
  openExternal?(url: string): Promise<void>;
  inspectAgentIntegration?(): Promise<AgentIntegrationStatus>;
  installAgentIntegration?(): Promise<AgentIntegrationInstallResult>;
  removeAgentIntegration?(): Promise<AgentIntegrationInstallResult>;
  loadProviderSettings(): Promise<ProviderConfigurationSnapshot>;
  saveProviderSettings(
    input: SaveProviderSettingsInput,
  ): Promise<ProviderConfigurationSnapshot>;
  saveProjectGenerationModelSelection?(input: {
    projectPath: string;
    selection: import("./projectTypes").ProjectGenerationModelSelection;
  }): Promise<ProjectManifest>;
  deleteProviderSettings(
    input: DeleteProviderSettingsInput,
  ): Promise<ProviderConfigurationSnapshot>;
  onGenerationEnabledChanged?(listener: (enabled: boolean) => void): () => void;
  setGenerateComposerVisible?(
    visible: boolean,
  ): Promise<ProviderConfigurationSnapshot>;
  refreshModelCatalog?(): Promise<ProviderConfigurationSnapshot>;
  generateImages(input: GenerateImagesInput): Promise<GenerationResponse>;
  cancelGenerateImages?(generationJobId: string): Promise<void>;
  readClipboardImage?(): Promise<ImportedImagePayload | null>;
  saveProjectImageExport?(input: {
    format: "png" | "svg";
    name: string;
    embedScene: boolean;
    bytes: Uint8Array;
  }): Promise<void>;
  writeProjectClipboard?(input: {
    projectPath: string;
    elements: readonly ProjectRoomSceneElement[];
  }): Promise<void>;
  onLocaleSettingsChanged?(
    listener: (settings: DesktopLocaleSettings) => void,
  ): () => void;
  loadLocaleSettings?(): Promise<DesktopLocaleSettings>;
  saveLocalePreference?(
    preference: DesktopLocalePreference,
  ): Promise<DesktopLocaleSettings>;
  loadCanvasInteractionSettings?(): Promise<DesktopCanvasInteractionSettings>;
  saveCanvasPreferences?(
    preferences: Partial<DesktopCanvasPreferences>,
  ): Promise<DesktopCanvasInteractionSettings>;
  saveNavigationCollapsed?(
    collapsed: boolean,
  ): Promise<DesktopCanvasInteractionSettings>;
  openAppSettings?(): Promise<void>;
  setProjectSettingsVisible?(open: boolean): void;
  saveTrackpadZoomSpeed?(
    speed: TrackpadZoomSpeed,
  ): Promise<DesktopCanvasInteractionSettings>;
  onCanvasInteractionSettingsChanged?(
    listener: (settings: DesktopCanvasInteractionSettings) => void,
  ): () => void;
  onMenuAction(listener: (event: DesktopMenuEvent) => void): () => void;
  notifyRendererReady?(): void;
  notifyProjectStateChanged?(
    currentProject: DesktopCurrentProject | null,
  ): void;
  getAgentBridgeStatus?(): Promise<DesktopAgentBridgeStatus>;
  setAgentBridgeEnabled?(enabled: boolean): Promise<DesktopAgentBridgeStatus>;
  getAgentIntegrationSettings?(): Promise<DesktopAgentIntegrationSettings>;
  setAgentImageGenerationEnabled?(
    enabled: boolean,
  ): Promise<DesktopAgentIntegrationSettings>;
  joinProjectRoom?(
    input: DesktopProjectRoomJoinInput,
  ): Promise<ProjectRoomSnapshot>;
  resyncProjectRoom?(sessionId: string): Promise<ProjectRoomSnapshot>;
  submitProjectRoomOperation?(input: {
    sessionId: string;
    operation: ProjectRoomSceneOperation;
  }): Promise<ProjectRoomOperationResult>;
  flushProjectRoomPersistence?(sessionId: string): Promise<void>;
  leaveProjectRoom?(sessionId: string): Promise<boolean>;
  getProjectRoomCloseState?(input: {
    projectPath: string;
    sessionId: string;
  }): Promise<{
    roomId: string;
    otherParticipants: ProjectRoomParticipant[];
  } | null>;
  closeProjectRoom?(input: {
    projectPath: string;
    force?: boolean;
    expectedRoomId?: string;
    requestingSessionId?: string;
    acknowledgedParticipantSessionIds?: string[];
  }): Promise<boolean>;
  onProjectRoomEvent?(
    listener: (sessionId: string, event: ProjectRoomEvent) => void,
  ): () => void;
  loadProjectViewsState?(): Promise<DesktopProjectViewsState>;
  endAgentConnection?(actorId: string): Promise<DesktopAgentActiveProject[]>;
  loadAgentActiveProjects?(): Promise<DesktopAgentActiveProject[]>;
  openProjectView?(
    projectPath: string,
    options?: DesktopProjectViewOpenOptions,
  ): Promise<DesktopProjectViewsState>;
  activateProjectView?(
    projectPath: string | null,
  ): Promise<DesktopProjectViewsState>;
  closeProjectView?(projectPath: string): Promise<DesktopProjectViewsState>;
  reorderProjectViews?(
    projectPaths: string[],
  ): Promise<DesktopProjectViewsState>;
  recoverProjectView?(projectPath: string): Promise<DesktopProjectViewsState>;
  notifyProjectThemeChanged?(payload: DesktopProjectThemeChangedPayload): void;
  onProjectViewsState?(
    listener: (state: DesktopProjectViewsState) => void,
  ): () => void;
  onAgentActiveProjectsChanged?(
    listener: (projects: DesktopAgentActiveProject[]) => void,
  ): () => void;
  onFlushProjectRoomRequest?(listener: () => Promise<void> | void): () => void;
  onAgentCommandRequest?(
    listener: (
      request: AgentRendererCommandRequest,
    ) => Promise<unknown> | unknown,
  ): () => void;
}
