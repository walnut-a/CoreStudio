import {
  importDocument,
  listDocuments,
  readMarkdown,
  readTextPreview,
  resolveDocument,
  saveMarkdown,
} from "./project/documentAssets";
import { mediaCover, registerLinkedDirectoryIpc } from "./linkedDirectoryIpc";
import { readLinkedText } from "./project/linkedAccess";
import { collectPresentation } from "./project/linkedPresentation";
import { getLinkedStore } from "./project/linkedDirectories";
import {
  linkedAsset,
  sourceIdFromAsset,
  sourceName,
} from "../src/shared/linkedDirectories";
import { isPresentationAsset } from "../src/shared/htmlPresentation";
import { openProjectMediaUrl } from "./projectMediaProtocol";
import { trackProjectTitlebar } from "./projectTitlebar";
import { onDocumentReset } from "./projectViewLifecycle";
import {
  navigationWidth,
  projectNavigationBounds,
  projectLayerBounds,
} from "../src/shared/projectNavigationLayout";
import {
  focusPresentationWindow,
  hasFullscreenPresentation,
  setPresentationFullscreen,
} from "./htmlPresentationWindow";
import { presentationAccess } from "./project/presentationPermissions";
import { bindPresentationDiagnostics, bindPresentationKeyboard, openHtmlPresentation } from "./htmlPresentationProtocol";
import { copyDroppedImage } from "./project/projectImageWriteback";
import {
  importHtmlPresentation,
  resolvePlaybackEntry,
  resolvePresentationAsset,
  listHtmlPresentations,
} from "./project/htmlPresentations";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import {
  updatePresentationAccess,
  hasInteractivePresentation,
  registerPresentationParent,
  readPresentationCover,
  controlSurface,
} from "./presentationSurface";
import {
  markPresentationRefresh,
  watchPresentationFiles,
} from "./project/presentationWatch";
import { inspectPresentationDirectory } from "./project/presentationDirectory";
import { PRESENTATION_SCHEME } from "../src/shared/htmlPresentation";
import { registerDesktopSettingsIpc } from "./desktopSettingsIpc";
import { matchesBridgeToken } from "./agent/bridgeToken";
import { guardDesktopNavigation } from "./desktopNavigation";
import { migrateProjectDocument } from "./project/projectDocument";
import {
  reconstructProjectWithDialog,
  resolveProjectStorageWithDialog,
} from "./project/projectRecoveryDialogs";
import {
  createProjectLayoutRuntime,
  synchronizeProjectLayout,
} from "./project/projectLayoutBridge";
import { createAgentReferenceImages } from "./agent/agentReferenceImages";
import type { CreateProjectThumbnail } from "./project/projectRepair";
import { createExternalImageDecoder } from "./project/externalImageDecoder";
import { createExternalImageIntakeRuntime } from "./project/externalImageIntakeRuntime";
import { readRegisteredProjectAsset } from "./project/projectAssetAccess";
import { createCachedRenditionPayload } from "./projectFs";
import { writeBufferAtomic } from "./project/atomicProjectFile";
import fs from "fs/promises";
import { randomUUID } from "node:crypto";
import path from "path";
import type { BaseWindow, IpcMainEvent, WebContents } from "electron";

import {
  IMAGE_FILE_EXTENSIONS,
  IMAGE_MIME_TYPE_BY_EXTENSION,
} from "../src/shared/imageFormatProtocol";

import {
  BrowserWindow,
  Menu,
  View,
  WebContentsView,
  app,
  clipboard,
  ClipboardItem,
  dialog,
  ipcMain,
  nativeImage,
  nativeTheme,
  protocol,
  screen,
  shell,
  webContents,
} from "electron";

import {
  IPC_CHANNELS,
  type DesktopProjectRoomFlushResponse,
  type DesktopMenuEvent,
  type DesktopAgentBridgeStatus,
  type DesktopProjectStateChangedPayload,
  type DesktopProjectTheme,
  type DesktopProjectViewsState,
  type DesktopProjectViewOpenOptions,
  type DesktopProjectBundle,
  type DesktopAgentActiveProject,
  type RecentProjectEntry,
  type DeleteProviderSettingsInput,
  type GenerateImagesInput,
  type SaveProviderSettingsInput,
} from "../src/shared/desktopBridgeTypes";
import {
  buildDesktopProjectRendererUrl,
  buildDesktopShellRendererUrl,
} from "../src/shared/desktopRendererRoute";
import type {
  DesktopProjectRoomEventEnvelope,
  DesktopProjectRoomJoinInput,
  ProjectRoomSceneOperation,
} from "../src/shared/projectRoomProtocol";
import {
  buildMissingRecentProjectMessage,
  isMissingProjectFileError,
  markMissingRecentProjectMessage,
  unmarkMissingRecentProjectMessage,
} from "../src/shared/recentProjectErrors";
import {
  AGENT_BRIDGE_PROTOCOL_VERSION,
  AGENT_OPEN_PROJECT_CAPABILITY,
  type AgentRendererCommandName,
  type AgentRendererCommandResponse,
} from "../src/shared/agentBridgeTypes";
import { AGENT_INTEGRATION_VERSION } from "../src/shared/agentIntegrationContract";
import {
  PROJECT_FILENAMES,
  type ProjectGenerationModelSelection,
} from "../src/shared/projectTypes";
import {
  beginProjectImageWriteback,
  commitProjectImageWriteback,
  rollbackProjectImageWriteback,
} from "./project/projectImageWriteback";
import {
  cleanProjectCache,
  createProjectStructure,
  ensureProjectStableBoardId,
  inspectProjectHealth,
  persistImageAssets,
  readProjectAssetPayloads,
  readProjectBundle,
  readProjectManifestSnapshot,
  rebuildProjectThumbnails,
  updateProjectImageRecordMetadata,
  updateProjectGenerationModelSelection,
  writeProjectScene,
} from "./projectFs";
import {
  chooseCreateProjectDirectory,
  chooseOpenProjectDirectory,
} from "./projectDialogs";
import { generateImages } from "./providers";
import { createGenerationRequestController } from "./generationRequestController";
import { resolveDesktopEditShortcut } from "./desktopEditShortcut";
import { createDesktopEditContextController } from "./desktopEditContext";
import {
  deleteProviderSettings,
  loadProviderSettings,
  migrateProviderDefaultModels,
  saveProviderSettings,
  setGenerateComposerVisible,
} from "./settingsStore";
import { createModelCatalogService } from "./modelCatalogService";
import {
  loadAgentAccessSettings,
  updateAgentAccessSettings,
} from "./agent/agentAccessStore";
import { createAgentImageGenerationService } from "./agent/agentImageGenerationService";
import { createSyncKernel } from "./kernel/syncKernel";
import { autoLinkDeliveryDirectory } from "./kernel/autoLinkDeliveryDirectory";
import {
  resolveProjectBindingTarget,
  type AgentAvailableProject,
} from "./kernel/projectDiscovery";
import { LinkedDirectoryStore } from "./project/linkedDirectories";
import { findLinkedDirectoryRuntime } from "./project/linkedDirectoryRuntime";
import { createPrepareAgentWriterCommand } from "./agent/prepareAgentWriterCommand";
import { createAgentDiagramRenderer } from "./agent/agentDiagramRenderer";
import { buildDesktopAgentActiveProjects } from "./agent/agentActiveProjects";
import { createReadAgentProjectCommand } from "./agent/readAgentProjectCommand";
import { buildAgentBoardUrl } from "./agent/agentBoardUrl";
import { createBoardProjectSelectionStore } from "./agent/boardProjectSelectionStore";
import { buildBoardProjectCandidates } from "./agent/boardProjectCandidates";
import {
  loadRecentProjects,
  rememberRecentProject,
  removeRecentProject,
  resolveRecentProjectPath,
} from "./recentProjectsStore";
import { DESKTOP_LANG_CODE, setActiveDesktopLocale } from "../src/app/copy";
import { selectProjectRoomAgentPresence } from "../src/app/projectRoomPresence";
import { DESKTOP_APP_VERSION } from "./appVersion";
import { createAppMenuTemplate } from "./menu";
import {
  createMainProcessErrorReporter,
  installMainProcessErrorHandlers,
} from "./mainProcessErrors";
import { shouldOpenDevTools } from "./devtools";
import { createQuitState } from "./windowLifecycle";
import { createLauncherLivenessGuard } from "./launcherLiveness";
import { disableRendererPageZoom } from "./windowZoomGuard";
import {
  inspectAgentIntegration,
  installAgentIntegration,
  removeAgentIntegration,
} from "./agentIntegrationService";
import {
  createSingleInstanceController,
  focusExistingWindow,
} from "./singleInstance";
import {
  createLocalBridgeServer,
  type LocalBridgeCurrentProject,
  type LocalBridgeServerHandle,
} from "./agent/localBridgeServer";
import {
  removeAgentSessionDescriptor,
  writeAgentSessionDescriptor,
} from "./agent/sessionStore";
import { createTaskGrantStore } from "./agent/taskGrants";
import { createRendererCommandBridge } from "./agent/rendererCommandBridge";
import { configureNoSystemKeychainAccess } from "./keychainGuard";
import { installBrokenPipeConsoleGuard } from "./safeProcessLogging";
import { createLocaleSettingsStore } from "./localeSettingsStore";
import { createLocaleSettingsController } from "./localeSettingsController";
import { createCanvasInteractionSettingsStore } from "./canvasInteractionSettingsStore";
import { createCanvasInteractionSettingsController } from "./canvasInteractionSettingsController";
import { createAppUpdateService } from "./appUpdateService";
import type { DesktopCanvasInteractionSettings } from "../src/shared/canvasInteractionSettings";
import type { DesktopAppUpdateAvailability } from "../src/shared/appUpdate";
import { createProjectProcessLeaseRegistry } from "./room/projectProcessLease";
import { executeProjectRoomAgentWriterCommand } from "./room/projectRoomAgentWriter";
import { createProjectRoomIpcController } from "./room/projectRoomIpcController";
import { createProjectRoomTicketStore } from "./room/projectRoomTicketStore";
import { createStableBoardSessionClaimStore } from "./room/stableBoardSessionClaimStore";
import {
  createStableBoardActorResumeTokenService,
  loadOrCreateStableBoardActorTokenSecret,
  type StableBoardActorResumeTokenService,
} from "./room/stableBoardActorResumeToken";
import { ProjectRoomError, type ProjectRoom } from "./room/projectRoom";
import {
  collectProjectRoomAgentImageFileIds,
  readProjectRoomAgentScene,
} from "./room/projectRoomAgentRead";
import {
  createProjectRendererPartition,
  createProjectViewRegistry,
  type ProjectViewRegistry,
} from "./projectViewRegistry";
import { createProjectViewHandleLifecycle } from "./projectViewHandleLifecycle";
import { createProjectRendererLifecycle } from "./projectRendererLifecycle";
import { createSystemClipboard } from "./systemClipboard";
import { writeProjectElementsToClipboard } from "./projectClipboard";
import {
  createProjectRoomSenderBindings,
  type ProjectRoomSenderBindings,
} from "./room/projectRoomSenderBindings";
import {
  buildDesktopStartupIdentity,
  removeDesktopStartupIdentity,
  resolveDesktopInstanceKind,
  resolveDesktopRendererIdentityUrl,
  resolveDesktopWindowTitle,
  resolveMainProcessGroupId,
  writeDesktopStartupIdentity,
} from "./desktopStartupIdentity";
import { createActiveProjectDescriptorSync } from "./activeProjectDescriptorSync";
import { resolveDesktopMenuEventTarget } from "./desktopMenuEventRouting";
import {
  resolveDesktopAppName,
  resolveDesktopRuntimeConfig,
  shouldDefaultAgentAccessEnabled,
} from "./desktopRuntimeConfig";

installBrokenPipeConsoleGuard();

const isPackagedSmoke = app.isPackaged && process.env.CORESTUDIO_SMOKE_TEST === "1";
if (isPackagedSmoke && process.platform === "darwin") {
  app.setActivationPolicy("prohibited");
}

const bundledDesktopAppName = app.getName();
const configuredDesktopAppName = resolveDesktopAppName({
  bundledAppName: bundledDesktopAppName,
});
configureNoSystemKeychainAccess(app.commandLine);
app.setName(configuredDesktopAppName);
const desktopRuntime = resolveDesktopRuntimeConfig({
  bundledAppName: bundledDesktopAppName,
  isPackaged: app.isPackaged,
  userDataPath: app.getPath("userData"),
});
process.env.CORESTUDIO_SETTINGS_DIRECTORY = desktopRuntime.settingsDirectory;
const rendererUrl = process.env.ELECTRON_RENDERER_URL ?? null;

let mainWindow: BrowserWindow | null = null;
let currentRecentProjects: RecentProjectEntry[] = [];
let currentProject: LocalBridgeCurrentProject | null = null;
let latestProjectOpenRequestId = 0;
let latestProjectRoomFlushRequestId = 0;
let rendererReady = false;
let allowWindowClose = false;
let localBridgeHandle: LocalBridgeServerHandle | null = null;
let rendererCommandBridge: ReturnType<
  typeof createRendererCommandBridge
> | null = null;
let agentAccessEnabled = false;
let localBridgeCleanupStarted = false;
let localBridgeCleanupFinished = false;
let agentSessionWriteChain: Promise<void> = Promise.resolve();
let localeSettingsController: ReturnType<
  typeof createLocaleSettingsController
> | null = null;
let canvasInteractionSettingsController: ReturnType<
  typeof createCanvasInteractionSettingsController
> | null = null;
let modelCatalogService: ReturnType<typeof createModelCatalogService> | null =
  null;
let appUpdateService: ReturnType<typeof createAppUpdateService> | null = null;
let projectViewRegistry: ProjectViewRegistry | null = null;
const pendingProjectViewRevealByWebContentsId = new Map<number, () => void>();
const projectViewBackgroundColorUpdaterByWebContentsId = new Map<
  number,
  (theme: DesktopProjectTheme) => void
>();
const getSurfaceBackgroundColor = (theme?: DesktopProjectTheme) =>
  (theme ?? (nativeTheme.shouldUseDarkColors ? "dark" : "light")) === "dark"
    ? "#121212"
    : "#ffffff";
let projectRoomSenderBindings: ProjectRoomSenderBindings | null = null;
const quitState = createQuitState();
const agentSessionPath = desktopRuntime.sessionPath;
const taskGrantStore = createTaskGrantStore();
protocol.registerSchemesAsPrivileged([
  { scheme: PRESENTATION_SCHEME, privileges: { standard: true, secure: true, supportFetchAPI: true, corsEnabled: true } },
]);

const participantIssuerToken = randomUUID();
const projectRoomTicketStore = createProjectRoomTicketStore();
const stableBoardSessionClaimStore = createStableBoardSessionClaimStore();
let stableBoardActorResumeTokenService: StableBoardActorResumeTokenService | null =
  null;
const boardProjectSelectionStore = createBoardProjectSelectionStore();
const projectProcessLeaseRegistry = createProjectProcessLeaseRegistry({
  appName: desktopRuntime.appName,
  pid: process.pid,
  processNonce: randomUUID(),
});
const intakeDecoder = createExternalImageDecoder();
const createIntakeThumbnail: CreateProjectThumbnail = async ({
  sourceBuffer,
  mimeType,
  maxDimension,
}) => {
  const image = await intakeDecoder.decode(
    sourceBuffer,
    mimeType,
    maxDimension,
  );
  if (!image.dataBase64) throw new Error("图片缓存生成失败。");
  return {
    data: Buffer.from(image.dataBase64, "base64"),
    width: image.width,
    height: image.height,
    mimeType: "image/png",
  };
};
const imageIntakeRuntime = createExternalImageIntakeRuntime({
  decode: ({ buffer, mimeType }) => intakeDecoder.decode(buffer, mimeType),
  warmCache: async (record, projectPath) => {
    const sourceBuffer = await readRegisteredProjectAsset(projectPath, record);
    for (const rendition of ["thumbnail", "preview"] as const)
      await createCachedRenditionPayload({
        projectPath,
        fileId: record.fileId,
        record,
        sourceBuffer,
        rendition,
        createThumbnail: createIntakeThumbnail,
      });
  },
});
const projectLayoutRuntime = createProjectLayoutRuntime((room) =>
  projectRoomService.reconcileProjectPath(room),
);
const syncKernel = createSyncKernel({
  room: {
    onProjectRelocated: (room, previousPath) => {
      projectViewRegistry?.relocate(
        previousPath,
        room.identity.canonicalProjectPath,
      );
      void readProjectBundle(room.identity.canonicalProjectPath)
        .then((bundle) =>
          rememberRecentProject(
            room.identity.canonicalProjectPath,
            bundle.project.name,
          ),
        )
        .catch((error) => console.warn("[project-relocation]", error));
      void imageIntakeRuntime
        .stop(room)
        .then(() => {
          if (room.lifecycle === "active" || room.lifecycle === "storage-error")
            imageIntakeRuntime.attach(room);
        })
        .catch((error) => console.warn("[project-relocation]", error));
    },
    prepareProject: async (projectPath) => {
      try {
        await migrateProjectDocument(projectPath);
        await synchronizeProjectLayout(projectPath);
      } catch (error) {
        console.warn(
          "[project-prepare]",
          error instanceof Error ? error.message : error,
        );
      }
    },
    onRoomOpened: (room) => {
      imageIntakeRuntime.attach(room);
      projectLayoutRuntime.attach(room);
    },
    beforeRoomClosed: async (room) => {
      await projectLayoutRuntime.stop(room);
      await imageIntakeRuntime.stop(room);
    },
    readProjectBundle,
    writeProjectScene,
    projectProcessLeaseRegistry,
  },
  getProjectByStableBoardId: (id) => getAgentProjectByStableBoardId(id),
  readProject: readProjectManifestSnapshot,
  claimPage: (input) => stableBoardSessionClaimStore.claim(input),
  onLifecycleChanged: () => publishAgentActiveProjects(),
  onActorRevoked: (actorId) => {
    stableBoardSessionClaimStore.revokeActor(actorId);
    projectRoomTicketStore.revokeActor(actorId);
  },
  disconnectAgentFromRoom: (roomId, actorId) => {
    localBridgeHandle?.disconnectAgent(roomId, actorId);
  },
});
const {
  roomService: projectRoomService,
  sessionStore: localAgentSessionStore,
  lifecycle: agentProjectLifecycle,
} = syncKernel;
const diagramRenderer = createAgentDiagramRenderer({
  createWindow: () =>
    new BrowserWindow({
      show: false,
      webPreferences: {
        backgroundThrottling: false,
        contextIsolation: true,
        nodeIntegration: false,
        sandbox: true,
      },
    }),
  rendererUrl,
  packagedWorkerPath: path.join(__dirname, "..", "dist", "diagram-worker.html"),
});
const prepareAgentWriterCommand = createPrepareAgentWriterCommand({
  readProjectBundle,
  parseDiagram: diagramRenderer.parse,
});
const agentReferenceImages = createAgentReferenceImages({
  getRoomScene: async (projectPath) =>
    (await projectRoomService.openProject(projectPath)).getSnapshot().scene,
  readProjectAssetPayloads,
  render: async (asset, transform) => {
    const result = await intakeDecoder.decode(
      Buffer.from(asset.dataBase64, "base64"),
      asset.mimeType,
      0,
      transform,
    );
    if (!result.dataBase64) throw new Error("参考图导出失败。");
    return { ...result, dataBase64: result.dataBase64 };
  },
});
const readAgentProjectCommand = createReadAgentProjectCommand({
  readVisibleImagePaths: agentReferenceImages.paths,
  preview: {
    render: diagramRenderer.preview,
    readAssets: readProjectAssetPayloads,
    save: agentReferenceImages.savePreview,
  },
  readProjectBundle,
  getRoomScene: async (projectPath) =>
    (await projectRoomService.openProject(projectPath)).getSnapshot().scene,
  inspectProjectHealth: (projectPath) => inspectProjectHealth({ projectPath }),
});
const verifiedProjectRoomAssetFileIds = new WeakMap<ProjectRoom, Set<string>>();
const validateProjectRoomOperationAssets = async (
  room: ProjectRoom,
  operation: ProjectRoomSceneOperation,
) => {
  const referencedFileIds = [
    ...new Set(
      operation.elements.flatMap((element) =>
        element.type === "image" &&
        element.isDeleted !== true &&
        typeof element.fileId === "string"
          ? [element.fileId]
          : [],
      ),
    ),
  ];
  if (referencedFileIds.length === 0) {
    return;
  }
  let verifiedAssetFileIds = verifiedProjectRoomAssetFileIds.get(room);
  if (!verifiedAssetFileIds) {
    const bundle = await readProjectBundle(room.identity.canonicalProjectPath);
    verifiedAssetFileIds = new Set(
      room
        .getSnapshot()
        .scene.elements.flatMap((element) =>
          element.type === "image" &&
          typeof element.fileId === "string" &&
          bundle.imageRecords[element.fileId]
            ? [element.fileId]
            : [],
        ),
    );
    verifiedProjectRoomAssetFileIds.set(room, verifiedAssetFileIds);
  }
  const diagramImages = new Set(
    operation.elements
      .filter(
        (e) =>
          e.type === "image" &&
          !e.isDeleted &&
          e.customData &&
          typeof e.customData === "object" &&
          "corestudioDiagram" in e.customData,
      )
      .map((e) => e.fileId),
  );
  const unknownFileIds = referencedFileIds.filter(
    (fileId) => diagramImages.has(fileId) || !verifiedAssetFileIds.has(fileId),
  );
  if (unknownFileIds.length === 0) {
    return;
  }
  const currentBundle = await readProjectBundle(
    room.identity.canonicalProjectPath,
  );
  const missingRecordFileIds = unknownFileIds.filter(
    (fileId) => !currentBundle.imageRecords[fileId],
  );
  if (missingRecordFileIds.length > 0) {
    throw new ProjectRoomError(
      "PERSISTENCE_FAILED",
      "Image assets must be persisted before publishing their canvas elements.",
      { missingFileIds: missingRecordFileIds },
    );
  }
  const payloads = await readProjectAssetPayloads({
    projectPath: room.identity.canonicalProjectPath,
    fileIds: unknownFileIds,
    rendition: "original",
  });
  const missingAssetFileIds = unknownFileIds.filter(
    (_fileId, index) => payloads[index] === null,
  );
  if (missingAssetFileIds.length > 0) {
    throw new ProjectRoomError(
      "PERSISTENCE_FAILED",
      "Image asset files must exist before publishing their canvas elements.",
      { missingFileIds: missingAssetFileIds },
    );
  }
  for (const fileId of unknownFileIds) {
    verifiedAssetFileIds.add(fileId);
  }
};
const projectRoomIpcController = createProjectRoomIpcController({
  openProject: (projectPath) => projectRoomService.openProject(projectPath),
  validateOperationAssets: validateProjectRoomOperationAssets,
});
const publishProjectImageRecords = async (
  projectPath: string,
  imageRecords: Awaited<ReturnType<typeof persistImageAssets>>,
) => {
  const room = await projectRoomService.findOpenRoom(projectPath);
  if (
    room &&
    (room.lifecycle === "active" || room.lifecycle === "storage-error")
  ) {
    room.publishAssetRecords(imageRecords);
  }
};
const persistAndPublishProjectRoomAssets = async (
  input: Parameters<typeof persistImageAssets>[0],
) => {
  const imageRecords = await persistImageAssets(input);
  await publishProjectImageRecords(input.projectPath, imageRecords);
  return imageRecords;
};
const generationRequestController = createGenerationRequestController({
  generateImages,
});
const AGENT_GENERATE_IMAGES_TIMEOUT_MS = 180_000;
const resolveAgentActorId = ({
  actorId,
  threadId,
}: {
  actorId?: string;
  threadId?: string;
}) => {
  if (actorId) {
    agentProjectLifecycle.assertActorActive(actorId);
    return actorId;
  }
  if (threadId) {
    agentProjectLifecycle.assertActorActive(`codex:${threadId}`);
    return `codex:${threadId}`;
  }
  throw Object.assign(
    new Error("A trusted Agent participant identity is required."),
    { code: "AUTH_REQUIRED" },
  );
};
const executeAgentImageGenerationWriterCommand = async ({
  projectPath,
  threadId,
  actorId,
  displayLabel,
  command,
  payload,
}: {
  projectPath: string;
  threadId?: string;
  actorId?: string;
  displayLabel?: string;
  command: AgentRendererCommandName;
  payload: Record<string, unknown>;
}) => {
  if ((!actorId && !threadId) || !displayLabel) {
    throw Object.assign(
      new Error("A trusted Agent participant identity is required."),
      { code: "AUTH_REQUIRED" },
    );
  }
  const resolvedActorId = resolveAgentActorId({ actorId, threadId });
  const room = await projectRoomService.openProject(projectPath);
  observeAgentProjectRoom(room);
  const participantState = room.getParticipantSelectionByActor(resolvedActorId);
  const agentBoardContext = participantState
    ? {
        ...(participantState.selection === undefined
          ? {}
          : { selection: participantState.selection }),
        ...(participantState.scene === undefined
          ? {}
          : { scene: participantState.scene }),
        browserRuntime: {
          source: participantState.source,
          updatedAt: participantState.updatedAt,
          receivedAt: new Date().toISOString(),
        },
      }
    : null;
  return executeProjectRoomAgentWriterCommand({
    room,
    settingsDirectory: desktopRuntime.settingsDirectory,
    actorId: resolvedActorId,
    assertActorActive: () =>
      agentProjectLifecycle.assertActorActive(resolvedActorId),
    displayLabel,
    prepare: (context) =>
      prepareAgentWriterCommand({
        command,
        project: {
          projectPath,
          name: path.basename(projectPath),
          agentAccess: { token: "", enabled: true },
        },
        payload: {
          ...payload,
          ...(agentBoardContext ? { agentBoardContext } : {}),
        },
        context,
      }),
    persistAssets: (preparedFiles) =>
      persistAndPublishProjectRoomAssets({
        projectPath,
        files: preparedFiles,
      }),
    validateOperation: (operation) =>
      validateProjectRoomOperationAssets(room, operation),
  });
};
const agentImageGenerationService = createAgentImageGenerationService({
  loadAgentAccessSettings,
  loadProviderSettings,
  readReferenceImages: agentReferenceImages.read,
  generateImages: ({ projectPath, request }) =>
    generationRequestController.generate({
      projectPath,
      generationJobId: randomUUID(),
      request,
    }),
  createPlaceholders: async ({
    projectPath,
    request,
    referenceElementIds,
    threadId,
    actorId,
    displayLabel,
  }) =>
    (await executeAgentImageGenerationWriterCommand({
      projectPath,
      threadId,
      actorId,
      displayLabel,
      command: "scene.addCoreStudioGenerationPlaceholders",
      payload: { request, referenceElementIds },
    })) as unknown as {
      slots: Array<{
        frameId: string;
        labelId: string;
        fitReturnedImageSize: boolean;
      }>;
    },
  markPlaceholdersFailed: async ({
    projectPath,
    slots,
    threadId,
    actorId,
    displayLabel,
  }) => {
    await executeAgentImageGenerationWriterCommand({
      projectPath,
      threadId,
      actorId,
      displayLabel,
      command: "scene.failCoreStudioGenerationPlaceholders",
      payload: { slots },
    });
  },
  writeImages: async ({
    projectPath,
    files,
    referenceElementIds,
    threadId,
    actorId,
    displayLabel,
    slots,
  }) => {
    return (await executeAgentImageGenerationWriterCommand({
      projectPath,
      threadId,
      actorId,
      displayLabel,
      command: "scene.addCoreStudioGeneratedImage",
      payload: {
        sourceType: "generated",
        generationOrigin: "corestudio",
        generationSource: "agent",
        referenceElementIds,
        files,
        slots,
      },
    })) as unknown as {
      operationId: string;
      roomSequence: number;
      persistedSequence: number;
      persisted: boolean;
      elementIds: string[];
      fileIds: string[];
      images: Array<{
        fileId: string;
        elementId: string;
        frameId: string;
      }>;
    };
  },
});
const PACKAGED_SMOKE_READY_SIGNAL = "[corestudio:smoke-ready]";
const pendingRendererMenuEvents: DesktopMenuEvent[] = [];
const pendingProjectRoomFlushes = new Map<
  number,
  {
    expectedSenderId: number;
    resolve: () => void;
    reject: (error: Error) => void;
    timeout: ReturnType<typeof setTimeout>;
  }
>();

const desktopWindowTitle = resolveDesktopWindowTitle({
  appName: desktopRuntime.appName,
  configuredTitle: process.env.CORESTUDIO_WINDOW_TITLE,
});
const desktopInstanceKind = resolveDesktopInstanceKind({
  runtimeMode: desktopRuntime.mode,
  isPackaged: app.isPackaged,
});
const desktopRuntimeLabel =
  desktopInstanceKind === "source-dev"
    ? "SOURCE DEV"
    : desktopInstanceKind === "packaged-preview"
    ? "PACKAGED PREVIEW"
    : desktopInstanceKind === "production"
    ? "PRODUCTION"
    : desktopInstanceKind === "qa"
    ? "QA"
    : "PACKAGED DEV";
const configuredDebugPort = Number(process.env.CORESTUDIO_DEBUG_PORT);
const desktopIdentityPath =
  process.env.CORESTUDIO_RUNTIME_IDENTITY_FILE?.trim() ||
  path.join(app.getPath("userData"), "runtime-identity.json");
const desktopShellRendererUrl = resolveDesktopRendererIdentityUrl({
  developmentUrl: rendererUrl,
  packagedIndexPath: path.join(__dirname, "..", "dist", "index.html"),
});
const desktopStartupIdentity = buildDesktopStartupIdentity({
  schemaVersion: 1,
  instanceKind: desktopInstanceKind,
  runtimeLabel: desktopRuntimeLabel,
  runtimeMode: desktopRuntime.mode,
  appName: desktopRuntime.appName,
  appPath: app.getAppPath(),
  executable: process.execPath,
  userData: app.getPath("userData"),
  windowTitle: desktopWindowTitle,
  bridgePort: desktopRuntime.bridgePort,
  sessionPath: desktopRuntime.sessionPath,
  settingsDirectory: desktopRuntime.settingsDirectory,
  rendererUrl: desktopShellRendererUrl,
  debugPort:
    Number.isSafeInteger(configuredDebugPort) && configuredDebugPort > 0
      ? configuredDebugPort
      : null,
  identityPath: desktopIdentityPath,
  mainPid: process.pid,
  mainPgid: resolveMainProcessGroupId(),
  gitCommit: process.env.CORESTUDIO_GIT_COMMIT?.trim() || "packaged",
  gitDirty: process.env.CORESTUDIO_GIT_DIRTY === "1",
  appVersion: DESKTOP_APP_VERSION,
  buildId:
    process.env.CORESTUDIO_BUILD_ID?.trim() ||
    `${DESKTOP_APP_VERSION}-${desktopRuntimeLabel
      .toLowerCase()
      .replaceAll(" ", "-")}`,
});

const configuredLauncherPid = Number(process.env.CORESTUDIO_LAUNCHER_PID);
if (
  desktopInstanceKind === "source-dev" &&
  Number.isSafeInteger(configuredLauncherPid) &&
  configuredLauncherPid > 0
) {
  const launcherLivenessGuard = createLauncherLivenessGuard({
    launcherPid: configuredLauncherPid,
    onOrphaned: () => {
      console.error(
        `[desktop:launcher-missing] launcherPID=${configuredLauncherPid}; shutting down SOURCE DEV`,
      );
      app.quit();
    },
  });
  setInterval(() => launcherLivenessGuard.check(), 500).unref();
}

const getProjectViewRegistry = () => {
  if (!projectViewRegistry) {
    throw Object.assign(new Error("Project renderer registry is not ready."), {
      code: "PROJECT_SESSION_REQUIRED",
    });
  }
  return projectViewRegistry;
};

const getProjectRoomSenderBindings = () => {
  if (!projectRoomSenderBindings) {
    throw Object.assign(
      new Error("Project room sender bindings are not ready."),
      { code: "PROJECT_SESSION_REQUIRED" },
    );
  }
  return projectRoomSenderBindings;
};

const getProjectViewBounds = (targetWindow: BrowserWindow) => {
  const { width, height } = targetWindow.getContentBounds();
  return projectNavigationBounds(
    width,
    height,
    canvasInteractionSettingsController?.getSettings().navigationCollapsed ??
      false,
    hasFullscreenPresentation(targetWindow),
  );
};

const requireShellSender = (sender: WebContents) => {
  if (
    !mainWindow ||
    mainWindow.isDestroyed() ||
    sender.id !== mainWindow.webContents.id
  ) {
    throw Object.assign(
      new Error("This project view action is only available to the app shell."),
      { code: "PROJECT_MISMATCH" },
    );
  }
};

const requireProjectRendererSender = (
  sender: WebContents,
  projectPath?: string,
) => {
  const registry = getProjectViewRegistry();
  if (projectPath) {
    return registry.requireSenderProject(sender.id, projectPath);
  }
  const project = registry
    .snapshot()
    .projects.find((candidate) => candidate.webContentsId === sender.id);
  if (!project) {
    throw Object.assign(
      new Error("The IPC sender is not a registered project renderer."),
      { code: "PROJECT_SESSION_REQUIRED" },
    );
  }
  return project;
};

const requireShellOrProjectRendererSender = (sender: WebContents) => {
  if (
    mainWindow &&
    !mainWindow.isDestroyed() &&
    sender.id === mainWindow.webContents.id
  ) {
    return;
  }
  requireProjectRendererSender(sender);
};

const requireShellOrActiveProjectSenderForHome = (sender: WebContents) => {
  if (
    mainWindow &&
    !mainWindow.isDestroyed() &&
    sender.id === mainWindow.webContents.id
  ) {
    return;
  }
  const project = requireProjectRendererSender(sender);
  if (
    getProjectViewRegistry().snapshot().activeProjectPath !==
    project.projectPath
  ) {
    throw Object.assign(
      new Error("Only the active project renderer can show the project Home."),
      { code: "PROJECT_MISMATCH" },
    );
  }
};

const releaseProjectRendererRoomSessions = (senderId: number) => {
  const sessionIds = projectRoomSenderBindings?.removeSender(senderId) ?? [];
  for (const sessionId of sessionIds) {
    projectRoomIpcController.leave(sessionId);
  }
};

const publishProjectViewsState = (state: DesktopProjectViewsState) => {
  if (
    !mainWindow ||
    mainWindow.isDestroyed() ||
    mainWindow.webContents.isDestroyed()
  ) {
    return;
  }
  mainWindow.webContents.send(IPC_CHANNELS.projectViewsState, state);
  Menu.setApplicationMenu(buildMenu());
};

const getAgentActiveProjects = (): DesktopAgentActiveProject[] =>
  buildDesktopAgentActiveProjects({
    bindings: agentProjectLifecycle.listBindings(),
    getParticipants: (projectId) =>
      projectRoomService.manager.get(projectId)?.getSnapshot().participants ??
      null,
  });

const publishAgentActiveProjects = () => {
  if (
    localBridgeCleanupStarted ||
    !mainWindow ||
    mainWindow.isDestroyed() ||
    mainWindow.webContents.isDestroyed()
  ) {
    return;
  }
  try {
    mainWindow.webContents.send(
      IPC_CHANNELS.agentActiveProjectsChanged,
      getAgentActiveProjects(),
    );
  } catch {
    // The room may publish its final lifecycle event after the shell frame has
    // already detached during app shutdown. There is no renderer left to sync.
  }
};

const observeAgentProjectRoom = agentProjectLifecycle.observeRoom;

let lastNavigationCollapsed = false;
let navigationBoundsAnimationTimer: ReturnType<typeof setInterval> | null =
  null;
let currentAnimatedNavigationWidth: number | null = null;
const NAVIGATION_TRANSITION_MS = 200;

const cancelNavigationBoundsAnimation = () => {
  if (navigationBoundsAnimationTimer) {
    clearInterval(navigationBoundsAnimationTimer);
    navigationBoundsAnimationTimer = null;
  }
  currentAnimatedNavigationWidth = null;
};

const animateProjectViewNavigationBounds = (
  targetWindow: BrowserWindow,
  collapsed: boolean,
) => {
  if (
    isPackagedSmoke ||
    !targetWindow.isVisible() ||
    hasFullscreenPresentation(targetWindow) ||
    !projectViewRegistry?.snapshot().activeProjectPath
  ) {
    cancelNavigationBoundsAnimation();
    projectViewRegistry?.setBounds(getProjectViewBounds(targetWindow));
    return;
  }
  const expandedWidth = navigationWidth(targetWindow.getContentBounds().width);
  const fromWidth =
    currentAnimatedNavigationWidth ??
    (lastNavigationCollapsed ? 0 : expandedWidth);
  const toWidth = collapsed ? 0 : expandedWidth;
  if (fromWidth === toWidth) {
    cancelNavigationBoundsAnimation();
    projectViewRegistry?.setBounds(getProjectViewBounds(targetWindow));
    return;
  }
  cancelNavigationBoundsAnimation();
  const startedAt = Date.now();
  const applyInterpolatedBounds = (navWidth: number) => {
    if (targetWindow.isDestroyed() || hasFullscreenPresentation(targetWindow)) {
      cancelNavigationBoundsAnimation();
      return;
    }
    const { width, height } = targetWindow.getContentBounds();
    const clampedX = Math.max(0, Math.min(width, Math.round(navWidth)));
    currentAnimatedNavigationWidth = clampedX;
    projectViewRegistry?.setBounds({
      x: clampedX,
      y: 0,
      width: Math.max(0, width - clampedX),
      height: Math.max(0, height),
    });
  };
  navigationBoundsAnimationTimer = setInterval(() => {
    const progress = Math.min(
      1,
      (Date.now() - startedAt) / NAVIGATION_TRANSITION_MS,
    );
    const eased = 1 - Math.pow(1 - progress, 3);
    if (progress >= 1) {
      cancelNavigationBoundsAnimation();
      if (!targetWindow.isDestroyed()) {
        projectViewRegistry?.setBounds(getProjectViewBounds(targetWindow));
      }
      return;
    }
    applyInterpolatedBounds(fromWidth + (toWidth - fromWidth) * eased);
  }, 16);
};

const forEachDesktopRenderer = (visit: (target: WebContents) => void) => {
  const rendererIds = new Set<number>();
  if (mainWindow && !mainWindow.isDestroyed()) {
    rendererIds.add(mainWindow.webContents.id);
  }
  for (const project of projectViewRegistry?.snapshot().projects ?? []) {
    rendererIds.add(project.webContentsId);
  }
  for (const rendererId of rendererIds) {
    const target = webContents.fromId(rendererId);
    if (target && !target.isDestroyed()) {
      visit(target);
    }
  }
};

const publishCanvasInteractionSettings = (
  settings: DesktopCanvasInteractionSettings,
) => {
  const collapsed = settings.navigationCollapsed ?? false;
  const navigationChanged =
    collapsed !== lastNavigationCollapsed &&
    mainWindow &&
    !mainWindow.isDestroyed();
  forEachDesktopRenderer((target) => {
    target.send(IPC_CHANNELS.canvasInteractionSettingsChanged, settings);
  });
  if (navigationChanged && mainWindow && !mainWindow.isDestroyed()) {
    animateProjectViewNavigationBounds(mainWindow, collapsed);
    if (mainWindow.isFocused()) {
      const state = projectViewRegistry?.snapshot();
      const active = state?.projects.find(
        (project) => project.projectPath === state.activeProjectPath,
      );
      const target =
        collapsed && active?.status === "ready"
          ? webContents.fromId(active.webContentsId)
          : mainWindow.webContents;
      target?.focus();
    }
  }
  lastNavigationCollapsed = collapsed;
};

const publishAppUpdateAvailability = (
  availability: DesktopAppUpdateAvailability,
) => {
  const rendererIds = new Set<number>();
  if (mainWindow && !mainWindow.isDestroyed()) {
    rendererIds.add(mainWindow.webContents.id);
  }
  for (const project of projectViewRegistry?.snapshot().projects ?? []) {
    rendererIds.add(project.webContentsId);
  }
  for (const rendererId of rendererIds) {
    const target = webContents.fromId(rendererId);
    if (target && !target.isDestroyed()) {
      target.send(IPC_CHANNELS.appUpdateAvailabilityChanged, availability);
    }
  }
};

installMainProcessErrorHandlers(
  process,
  createMainProcessErrorReporter({
    appName: desktopRuntime.appName,
    getLogPath: () =>
      path.join(
        desktopRuntime.settingsDirectory,
        "logs",
        "main-process-errors.log",
      ),
    showErrorBox: isPackagedSmoke ? undefined : dialog.showErrorBox,
  }),
);

const getTargetWindow = (ownerWindow?: BaseWindow | null) => {
  if (ownerWindow instanceof BrowserWindow && !ownerWindow.isDestroyed()) {
    return ownerWindow;
  }
  return mainWindow && !mainWindow.isDestroyed() ? mainWindow : null;
};

const hasSingleInstanceLock = createSingleInstanceController(app).install(
  () => {
    focusExistingWindow(getTargetWindow());
  },
);

const isClipboardPermission = (permission: string) =>
  permission === "clipboard-read" || permission === "clipboard-sanitized-write";

const configureRendererPermissions = (targetWindow: BrowserWindow) => {
  const targetWebContents = targetWindow.webContents;
  const isTrustedDesktopRenderer = (candidate: WebContents | null) =>
    Boolean(
      candidate &&
        (candidate.id === targetWebContents.id ||
          projectViewRegistry
            ?.snapshot()
            .projects.some(
              (project) => project.webContentsId === candidate.id,
            )),
    );

  targetWebContents.session.setPermissionRequestHandler(
    (webContents, permission, callback) => {
      callback(
        isTrustedDesktopRenderer(webContents) &&
          isClipboardPermission(permission),
      );
    },
  );

  targetWebContents.session.setPermissionCheckHandler(
    (webContents, permission) =>
      isTrustedDesktopRenderer(webContents) &&
      isClipboardPermission(permission),
  );
};

const configureProjectRendererPermissions = (
  targetWebContents: WebContents,
) => {
  const isTrustedProjectRenderer = (candidate: WebContents | null) =>
    Boolean(candidate && candidate.id === targetWebContents.id);
  targetWebContents.session.setPermissionRequestHandler(
    (webContents, permission, callback, details) => {
      callback(
        isTrustedProjectRenderer(webContents) &&
          details.isMainFrame &&
          isClipboardPermission(permission),
      );
    },
  );
  targetWebContents.session.setPermissionCheckHandler(
    (webContents, permission, _origin, details) =>
      isTrustedProjectRenderer(webContents) &&
      details.isMainFrame &&
      isClipboardPermission(permission),
  );
};

const sendRendererMenuEvent = (
  event: DesktopMenuEvent,
  ownerWindow?: BaseWindow | null,
) => {
  const eventTarget = resolveDesktopMenuEventTarget(event);
  if (eventTarget !== "shell") {
    try {
      const activeProject = getProjectViewRegistry().resolveCommandProject();
      const targetProjectWebContents = webContents.fromId(
        activeProject.webContentsId,
      );
      if (targetProjectWebContents && !targetProjectWebContents.isDestroyed()) {
        targetProjectWebContents.send(IPC_CHANNELS.menuAction, event);
        return;
      }
    } catch {
      if (eventTarget === "active-project") {
        return;
      }
    }

    if (eventTarget === "active-project") {
      return;
    }
  }

  const targetWindow = getTargetWindow(ownerWindow);
  if (!targetWindow || targetWindow.webContents.isDestroyed()) {
    return;
  }

  if (!rendererReady) {
    pendingRendererMenuEvents.push(event);
    return;
  }

  targetWindow.webContents.send(IPC_CHANNELS.menuAction, event);
};

const getErrorMessage = (error: unknown) =>
  error instanceof Error ? error.message : String(error || "");

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null;

const getAgentRendererCommandTimeoutMs = (
  command: AgentRendererCommandName,
  payload?: unknown,
) => {
  if (
    command === "desktop.bridge" &&
    isRecord(payload) &&
    payload.method === "generateImages"
  ) {
    return AGENT_GENERATE_IMAGES_TIMEOUT_MS;
  }

  return undefined;
};

const getCurrentProject = (): LocalBridgeCurrentProject | null =>
  currentProject ? { ...currentProject } : null;

const getAgentProjectByToken = async (
  token: string,
): Promise<LocalBridgeCurrentProject | null> => {
  if (
    currentProject &&
    matchesBridgeToken(token, currentProject.agentAccess.token)
  ) {
    return { ...currentProject };
  }

  const recentProjects = await loadRecentProjects();
  for (const project of recentProjects) {
    if (currentProject?.projectPath === project.projectPath) {
      continue;
    }

    try {
      const manifest = await readProjectManifestSnapshot(project.projectPath);
      if (matchesBridgeToken(token, manifest.agentAccess.token)) {
        return {
          projectPath: project.projectPath,
          name: manifest.name,
          agentAccess: manifest.agentAccess,
        };
      }
    } catch {
      // Stale recent entries are ignored here; normal project open will prune them.
    }
  }

  return null;
};

const getAgentProjectByStableBoardId = async (
  stableBoardId: string,
): Promise<LocalBridgeCurrentProject | null> => {
  const projectPaths = [
    ...projectRoomService.manager
      .list()
      .map((room) => room.identity.canonicalProjectPath),
    ...(currentProject ? [currentProject.projectPath] : []),
    ...(await loadRecentProjects()).map((project) => project.projectPath),
  ];
  for (const projectPath of new Set(projectPaths)) {
    try {
      const manifest = await readProjectManifestSnapshot(projectPath);
      if (manifest.stableBoardId === stableBoardId) {
        return {
          projectPath,
          name: manifest.name,
          agentAccess: manifest.agentAccess,
        };
      }
    } catch {
      // Stale recent entries are ignored; the normal project picker can repair them.
    }
  }
  return null;
};

const getStableAgentBoardUrl = async (projectPath: string) => {
  const room = await projectRoomService.openProject(projectPath);
  const { stableBoardId } = await ensureProjectStableBoardId(
    room.identity.canonicalProjectPath,
  );
  return buildAgentBoardUrl({
    agentAccessEnabled,
    bridgeBaseUrl: localBridgeHandle?.baseUrl ?? null,
    stableBoardId,
  });
};

const getAgentBoardUrl = () => {
  return buildAgentBoardUrl({
    agentAccessEnabled,
    bridgeBaseUrl: localBridgeHandle?.baseUrl ?? null,
  });
};

const getAgentBridgeStatus = (): DesktopAgentBridgeStatus => ({
  enabled: agentAccessEnabled,
  ready: Boolean(localBridgeHandle),
  currentProject: getCurrentProject(),
  boardUrl: getAgentBoardUrl(),
});

const shouldSkipAgentSessionWrite = () =>
  localBridgeCleanupStarted || localBridgeCleanupFinished;

const writeCurrentAgentSessionDescriptor = async () => {
  const bridge = localBridgeHandle;
  if (!bridge || !agentAccessEnabled || shouldSkipAgentSessionWrite()) {
    return;
  }

  const projectToken = currentProject?.agentAccess.token ?? "";
  const descriptor = {
    protocolVersion: AGENT_BRIDGE_PROTOCOL_VERSION,
    appName: desktopRuntime.appName,
    appVersion: DESKTOP_APP_VERSION,
    bridge: {
      host: bridge.host,
      port: bridge.port,
      baseUrl: bridge.baseUrl,
    },
    projectToken,
    participantIssuerToken,
    readToken: projectToken,
    boardUrl: getAgentBoardUrl(),
    currentProject: getCurrentProject(),
    updatedAt: new Date().toISOString(),
  } as const;

  agentSessionWriteChain = agentSessionWriteChain
    .catch(() => undefined)
    .then(async () => {
      if (
        !agentAccessEnabled ||
        shouldSkipAgentSessionWrite() ||
        localBridgeHandle !== bridge
      ) {
        return;
      }
      await writeAgentSessionDescriptor(agentSessionPath, descriptor);
    });
  await agentSessionWriteChain;
};

const setCurrentProject = async (
  nextProject: LocalBridgeCurrentProject | null,
) => {
  currentProject = nextProject;
  try {
    if (!agentAccessEnabled) {
      await stopLocalBridge();
    } else {
      await startLocalBridge();
    }
  } catch (error) {
    console.error("[agent:bridge-sync-failed]", error);
  }
  try {
    await writeCurrentAgentSessionDescriptor();
  } catch (error) {
    console.error("[agent:session-write-failed]", error);
  }
};

const syncActiveProjectDescriptor = createActiveProjectDescriptorSync({
  getActiveProjectPath: () =>
    projectViewRegistry?.snapshot().activeProjectPath ?? null,
  readProjectDescriptor: async (projectPath) => {
    const bundle = await readProjectBundle(projectPath);
    return {
      name: bundle.project.name,
      agentAccess: bundle.project.agentAccess,
    };
  },
  setCurrentProject,
});

const createMainRendererCommandBridge = () => {
  const requestTargetIds = new Map<string, number>();
  const resolveTargetWebContents = (payload: unknown) => {
    const explicitProjectPath =
      payload &&
      typeof payload === "object" &&
      !Array.isArray(payload) &&
      "projectPath" in payload &&
      typeof payload.projectPath === "string"
        ? payload.projectPath
        : null;
    const project =
      getProjectViewRegistry().resolveCommandProject(explicitProjectPath);
    const targetWebContents = webContents.fromId(project.webContentsId);
    if (!targetWebContents || targetWebContents.isDestroyed()) {
      throw Object.assign(
        new Error(`Project renderer is not available: ${project.projectPath}`),
        {
          code: "PROJECT_SESSION_REQUIRED",
          details: {
            projectPath: project.projectPath,
            webContentsId: project.webContentsId,
          },
        },
      );
    }
    return targetWebContents;
  };
  return createRendererCommandBridge({
    send: (channel, request) => {
      const targetWebContents = resolveTargetWebContents(request.payload);
      requestTargetIds.set(request.requestId, targetWebContents.id);
      targetWebContents.send(channel, request);
    },
    onResponse: (listener) => {
      const handler = (
        event: IpcMainEvent,
        response: AgentRendererCommandResponse,
      ) => {
        if (requestTargetIds.get(response.requestId) !== event.sender.id) {
          return;
        }
        listener(response);
      };
      ipcMain.on(IPC_CHANNELS.agentCommandResponse, handler);
      return () => {
        ipcMain.removeListener(IPC_CHANNELS.agentCommandResponse, handler);
      };
    },
    // Target availability is resolved in send() from the authenticated
    // projectPath. Keeping this check registry-scoped preserves structured
    // routing errors instead of replacing them with a generic message.
    isAvailable: () => Boolean(projectViewRegistry),
    onSettled: (requestId) => {
      requestTargetIds.delete(requestId);
    },
  });
};

const listDesktopAvailableProjects = async (): Promise<
  AgentAvailableProject[]
> => {
  const canonicalize = (target: string) =>
    fs.realpath(target).catch(() => path.resolve(target));
  const activePath = currentProject?.projectPath
    ? await canonicalize(currentProject.projectPath)
    : null;
  const openRooms = syncKernel.listOpenRooms();
  const byPath = new Map<string, AgentAvailableProject>();

  for (const room of openRooms) {
    const p = await canonicalize(room.identity.canonicalProjectPath);
    const manifest = await readProjectManifestSnapshot(p).catch(() => null);
    byPath.set(p, {
      projectId: room.identity.projectId,
      name: manifest?.name ?? path.basename(p),
      projectPath: p,
      ...(manifest?.stableBoardId
        ? { stableBoardId: manifest.stableBoardId }
        : {}),
      open: true,
      active: p === activePath,
    });
  }

  for (const view of projectViewRegistry?.snapshot().projects ?? []) {
    const p = await canonicalize(view.projectPath);
    const existing = byPath.get(p);
    if (existing) {
      existing.open = true;
      if (p === activePath) existing.active = true;
      continue;
    }
    const manifest = await readProjectManifestSnapshot(p).catch(() => null);
    byPath.set(p, {
      projectId: manifest?.projectId ?? null,
      name: manifest?.name ?? view.name ?? path.basename(p),
      projectPath: p,
      ...(manifest?.stableBoardId
        ? { stableBoardId: manifest.stableBoardId }
        : {}),
      open: true,
      active: p === activePath,
    });
  }

  const recent = await loadRecentProjects().catch(() => []);
  for (const entry of recent) {
    const p = await canonicalize(entry.projectPath);
    const existing = byPath.get(p);
    if (existing) {
      existing.lastOpenedAt = entry.lastOpenedAt;
      continue;
    }
    const manifest = await readProjectManifestSnapshot(p).catch(() => null);
    if (!manifest) continue;
    byPath.set(p, {
      projectId: manifest.projectId ?? entry.projectId ?? null,
      name: manifest.name || entry.name || path.basename(p),
      projectPath: p,
      ...(manifest.stableBoardId
        ? { stableBoardId: manifest.stableBoardId }
        : {}),
      open: false,
      active: p === activePath,
      lastOpenedAt: entry.lastOpenedAt,
    });
  }

  return [...byPath.values()].sort((a, b) => {
    if (a.active !== b.active) return a.active ? -1 : 1;
    if (a.open !== b.open) return a.open ? -1 : 1;
    return (b.lastOpenedAt ?? "").localeCompare(a.lastOpenedAt ?? "");
  });
};

const startLocalBridge = async () => {
  if (localBridgeHandle) {
    return;
  }

  rendererCommandBridge = createMainRendererCommandBridge();
  agentProjectLifecycle.start();
  let bridge: LocalBridgeServerHandle | null = null;
  try {
    bridge = await createLocalBridgeServer({
      preferredPort: desktopRuntime.bridgePort,
      allowDynamicPortFallback: false,
      agentBoardAssetsDir: rendererUrl
        ? undefined
        : path.join(__dirname, "..", "dist"),
      agentBoardDevServerUrl: rendererUrl ?? undefined,
      onRequestError: async (entry) => {
        const logDirectory = path.join(
          desktopRuntime.settingsDirectory,
          "logs",
        );
        await fs.mkdir(logDirectory, { recursive: true });
        await fs.appendFile(
          path.join(logDirectory, "local-bridge-errors.log"),
          `${JSON.stringify({
            timestamp: new Date().toISOString(),
            ...entry,
          })}\n`,
          { encoding: "utf8", mode: 0o600 },
        );
      },
      isAgentAccessEnabled: () => agentAccessEnabled,
      getAgentImageGenerationCapability: () => agentImageGenerationService.getCapability(),
      generateAgentImages: ({
        project,
        threadId,
        actorId,
        displayLabel,
        prompt,
        count,
        referenceFileIds,
        referenceElementIds,
      }) =>
        agentImageGenerationService.generate({
          projectPath: project.projectPath,
          threadId,
          actorId,
          displayLabel,
          prompt,
          count,
          referenceFileIds,
          referenceElementIds,
        }),
      getCurrentProject,
      getProjectByToken: getAgentProjectByToken,
      getBoardUrl: getAgentBoardUrl,
      getStableBoardUrl: (project) =>
        getStableAgentBoardUrl(project.projectPath),
      renderer: {
        request: (command: AgentRendererCommandName, payload?: unknown) => {
          if (!rendererCommandBridge) {
            return Promise.reject(
              new Error("CoreStudio renderer command bridge is not ready"),
            );
          }
          return rendererCommandBridge.request(command, payload, {
            timeoutMs: getAgentRendererCommandTimeoutMs(command, payload),
          });
        },
      },
      grants: taskGrantStore,
      participantIssuerToken,
      issueAgentSession: (input) => localAgentSessionStore.issue(input),
      resolveAgentSession: (sessionRef) =>
        localAgentSessionStore.resolve(sessionRef),
      isAgentBoardLive: agentProjectLifecycle.isBoardLive,
      onArtifactDelivered: ({ project, sourcePath }) =>
        autoLinkDeliveryDirectory({
          projectPath: project.projectPath,
          profileDirectory: desktopRuntime.settingsDirectory,
          sourcePath,
        }),
      getProjectLinkedDirectories: async (projectPath) => {
        const realProject = await fs.realpath(projectPath).catch(() => projectPath);
        const runtime = findLinkedDirectoryRuntime(realProject);
        const snapshot =
          runtime && !runtime.isClosed
            ? runtime.store.snapshot()
            : (
                await LinkedDirectoryStore.open(
                  realProject,
                  desktopRuntime.settingsDirectory,
                )
              ).snapshot();
        return snapshot.roots
          .filter((root) => root.linked)
          .map((root) => ({
            id: root.id,
            name: root.name,
            ...(root.path ? { path: root.path } : {}),
            status: root.status,
            fileCount: snapshot.files.filter(
              (f) => f.rootId === root.id && f.listed,
            ).length,
          }));
      },
      listAvailableProjects: async () => listDesktopAvailableProjects(),
      bindAgentProject: async ({
        actorId,
        sessionRef,
        displayLabel,
        project,
        projectPath,
        projectId,
        stableBoardId,
      }) => {
        const candidates = await listDesktopAvailableProjects();
        const target = resolveProjectBindingTarget(
          { project, projectPath, projectId, stableBoardId },
          candidates,
        );
        const ensured = await ensureProjectStableBoardId(
          target.projectPath,
        ).catch(() => {
          throw Object.assign(
            new Error(
              `目标目录不是有效的 CoreStudio 项目（缺少 project.json）：${target.projectPath}`,
            ),
            { code: "BAD_REQUEST", details: { projectPath: target.projectPath } },
          );
        });
        const bound = await agentProjectLifecycle.bindDirect({
          actorId: resolveAgentActorId({ actorId, threadId: sessionRef }),
          sessionRef,
          displayLabel,
          stableBoardId: ensured.stableBoardId,
          project: {
            projectPath: target.projectPath,
            name: ensured.project.name,
            agentAccess: ensured.project.agentAccess,
          },
        });
        return {
          bound: true as const,
          project: {
            projectId: bound.project.projectId,
            name: bound.project.name,
            projectPath: bound.project.projectPath,
            stableBoardId: bound.stableBoardId,
          },
          roomId: bound.roomId,
          autoDelivery: { active: true },
        };
      },
      resolveAgentProject: async (identity) => {
        return agentProjectLifecycle.resolveTarget(
          resolveAgentActorId({
            actorId: identity.actorId,
            threadId:
              "sessionRef" in identity
                ? identity.sessionRef
                : identity.threadId,
          }),
        );
      },
      issueProjectRoomTicket: async ({
        project,
        threadId,
        actorId,
        displayLabel,
      }) => {
        const room = await projectRoomService.openProject(project.projectPath);
        return {
          launchTicket: projectRoomTicketStore.issueLaunchTicket({
            identity: room.identity,
            actorId: resolveAgentActorId({ actorId, threadId }),
            displayLabel,
          }),
        };
      },
      claimStableBoardSession: async ({
        stableBoardId,
        pageNonce,
        threadId,
        actorId,
        displayLabel,
      }) => {
        await agentProjectLifecycle.claim({
          stableBoardId,
          pageNonce,
          actorId: resolveAgentActorId({ actorId, threadId }),
          sessionRef: threadId,
          displayLabel,
        });
      },
      exchangeStableBoardSession: async ({
        stableBoardId,
        pageNonce,
        actorResumeToken,
      }) => {
        if (!stableBoardActorResumeTokenService) {
          throw Object.assign(
            new Error("Stable Board actor recovery is not ready."),
            { code: "APP_NOT_READY" },
          );
        }
        stableBoardSessionClaimStore.register({ stableBoardId, pageNonce });
        if (
          actorResumeToken &&
          !stableBoardSessionClaimStore.hasClaim({
            stableBoardId,
            pageNonce,
          })
        ) {
          const recoveredActor = stableBoardActorResumeTokenService.verify({
            token: actorResumeToken,
            stableBoardId,
            pageNonce,
          });
          agentProjectLifecycle.assertActorActive(recoveredActor.actorId);
          stableBoardSessionClaimStore.claim({
            stableBoardId,
            pageNonce,
            ...recoveredActor,
          });
        }
        const project = await getAgentProjectByStableBoardId(stableBoardId);
        if (!project) {
          throw Object.assign(
            new Error("The stable Agent Board project could not be found."),
            { code: "PROJECT_REQUIRED", details: { stableBoardId } },
          );
        }
        const actor = stableBoardSessionClaimStore.consume({
          stableBoardId,
          pageNonce,
        });
        agentProjectLifecycle.assertActorActive(actor.actorId);
        const room = await projectRoomService.openProject(project.projectPath);
        agentProjectLifecycle.assertActorActive(actor.actorId);
        observeAgentProjectRoom(room);
        return {
          launchTicket: projectRoomTicketStore.issueLaunchTicket({
            identity: room.identity,
            ...actor,
          }),
          actorResumeToken: stableBoardActorResumeTokenService.issue({
            stableBoardId,
            pageNonce,
            ...actor,
          }),
        };
      },
      inspectStableBoardIntegration: async ({ stableBoardId, pageNonce }) => {
        stableBoardSessionClaimStore.register({ stableBoardId, pageNonce });
        const project = await getAgentProjectByStableBoardId(stableBoardId);
        const issues: Array<{
          code: "PROJECT_NOT_FOUND";
          message: string;
        }> = [];
        if (!project) {
          issues.push({
            code: "PROJECT_NOT_FOUND",
            message:
              "CoreStudio 找不到这个画布对应的本地项目。项目可能已经移动或删除。",
          });
        }
        const projectUnavailable = issues.some(
          (issue) => issue.code === "PROJECT_NOT_FOUND",
        );
        return {
          state: projectUnavailable
            ? ("project-unavailable" as const)
            : ("ready" as const),
          appVersion: DESKTOP_APP_VERSION,
          integrationVersion: AGENT_INTEGRATION_VERSION,
          bridgeProtocolVersion: AGENT_BRIDGE_PROTOCOL_VERSION,
          actorClaimed: stableBoardSessionClaimStore.hasClaim({
            stableBoardId,
            pageNonce,
          }),
          ...(project ? { projectName: project.name } : {}),
          issues,
        };
      },
      issueBoardProjectSelection: async ({
        threadId,
        actorId,
        displayLabel,
      }) => ({
        selectionToken: boardProjectSelectionStore.issue({
          actorId: resolveAgentActorId({ actorId, threadId }),
          displayLabel,
        }),
      }),
      issueBoardProjectSelectionFromStableBoard: async ({
        stableBoardId,
        pageNonce,
        actorResumeToken,
      }) => {
        if (!stableBoardActorResumeTokenService) {
          throw Object.assign(
            new Error("Stable Board actor recovery is not ready."),
            { code: "APP_NOT_READY" },
          );
        }
        const project = await getAgentProjectByStableBoardId(stableBoardId);
        if (!project) {
          throw Object.assign(
            new Error("The stable Agent Board project could not be found."),
            { code: "PROJECT_REQUIRED", details: { stableBoardId } },
          );
        }
        const actor = stableBoardActorResumeTokenService.verify({
          token: actorResumeToken,
          stableBoardId,
          pageNonce,
        });
        agentProjectLifecycle.assertActorActive(actor.actorId);
        return {
          selectionToken: boardProjectSelectionStore.issue({
            ...actor,
            currentProjectPath: project.projectPath,
          }),
        };
      },
      listBoardProjectCandidates: async (selectionToken) => {
        const grant = boardProjectSelectionStore.authorize(selectionToken);
        agentProjectLifecycle.assertActorActive(grant.actorId);
        return buildBoardProjectCandidates({
          projects: await loadRecentProjects(),
          currentProjectPath: grant.currentProjectPath,
          readProject: readProjectManifestSnapshot,
          canOpenProject: (projectPath) =>
            projectProcessLeaseRegistry.canAcquire(projectPath),
        });
      },
      openBoardProjectCandidate: async ({ selectionToken, projectPath }) => {
        const grant = boardProjectSelectionStore.authorize(selectionToken);
        agentProjectLifecycle.assertActorActive(grant.actorId);
        if (grant.currentProjectPath === projectPath) {
          throw Object.assign(
            new Error("The selected project is already current."),
            { code: "BAD_REQUEST", details: { projectPath } },
          );
        }
        const candidates = await loadRecentProjects();
        if (
          !candidates.some((candidate) => candidate.projectPath === projectPath)
        ) {
          throw Object.assign(
            new Error("The selected project is not an available candidate."),
            {
              code: "BAD_REQUEST",
              details: { projectPath },
            },
          );
        }
        const manifest = await readProjectManifestSnapshot(projectPath);
        const boardUrl = await getStableAgentBoardUrl(projectPath);
        if (!boardUrl) {
          throw Object.assign(
            new Error("Stable Agent Board access is unavailable."),
            { code: "CAPABILITY_UNAVAILABLE" },
          );
        }
        agentProjectLifecycle.assertActorActive(grant.actorId);
        boardProjectSelectionStore.consume(selectionToken);
        const returnSelectionToken = boardProjectSelectionStore.issue({
          actorId: grant.actorId,
          displayLabel: grant.displayLabel,
          currentProjectPath: projectPath,
        });
        return {
          boardUrl,
          returnSelectionToken,
          project: {
            projectPath,
            name: manifest.name,
          },
        };
      },
      authenticateProjectRoomWebSocket: async (input) => {
        const identity = projectRoomTicketStore.getGrantedIdentity(input);
        const room = projectRoomService.manager.get(identity.projectId);
        if (!room) {
          throw new ProjectRoomError(
            "ROOM_CLOSED",
            "The project room is no longer active.",
          );
        }
        const exchange = input.launchTicket
          ? projectRoomTicketStore.consumeLaunchTicket(
              input.launchTicket,
              room.identity,
            )
          : projectRoomTicketStore.resume(
              input.resumeToken ?? "",
              room.identity,
            );
        const bundle = await readProjectBundle(
          room.identity.canonicalProjectPath,
        );
        agentProjectLifecycle.assertActorActive(exchange.participant.actorId);
        return {
          room,
          exchange,
          validateOperationAssets: (operation) =>
            validateProjectRoomOperationAssets(room, operation),
          bootstrap: {
            projectPath: room.identity.canonicalProjectPath,
            project: bundle.project,
            imageRecords: bundle.imageRecords,
          },
        };
      },
      readProjectRoomAssets: async ({ resumeToken, fileIds, rendition }) => {
        const grantedIdentity = projectRoomTicketStore.getGrantedIdentity({
          launchTicket: null,
          resumeToken,
        });
        const room = projectRoomService.manager.get(grantedIdentity.projectId);
        if (!room) {
          throw new ProjectRoomError(
            "ROOM_CLOSED",
            "The project room is no longer active.",
          );
        }
        projectRoomTicketStore.authorizeResumeToken(resumeToken, room.identity);
        const payloads = await readProjectAssetPayloads({
          projectPath: room.identity.canonicalProjectPath,
          fileIds,
          rendition,
        });
        return payloads.filter(
          (payload): payload is NonNullable<typeof payloads[number]> =>
            payload !== null,
        );
      },
      resolveProjectRoomPresentation: async ({ resumeToken, asset }) => {
        const grantedIdentity = projectRoomTicketStore.getGrantedIdentity({
          launchTicket: null,
          resumeToken,
        });
        const room = projectRoomService.manager.get(grantedIdentity.projectId);
        if (!room) {
          throw new ProjectRoomError(
            "ROOM_CLOSED",
            "The project room is no longer active.",
          );
        }
        projectRoomTicketStore.authorizeResumeToken(resumeToken, room.identity);
        if (!isPresentationAsset(asset)) {
          throw Object.assign(new Error("无效的 HTML 素材。"), {
            code: "BAD_REQUEST",
          });
        }
        const targetPath = await resolvePresentationAsset(
          room.identity.canonicalProjectPath,
          asset,
        );
        const stats = await fs.stat(targetPath).catch(() => null);
        if (!stats?.isFile()) {
          throw Object.assign(new Error("找不到对应的 HTML 卡片文件。"), {
            code: "NOT_FOUND",
          });
        }
        return {
          projectPath: room.identity.canonicalProjectPath,
          asset,
        };
      },
      readProjectRoomLinkedDirectories: async (resumeToken) => {
        const grantedIdentity = projectRoomTicketStore.getGrantedIdentity({
          launchTicket: null,
          resumeToken,
        });
        const room = projectRoomService.manager.get(grantedIdentity.projectId);
        if (!room) {
          throw new ProjectRoomError(
            "ROOM_CLOSED",
            "The project room is no longer active.",
          );
        }
        projectRoomTicketStore.authorizeResumeToken(resumeToken, room.identity);
        const realProject = await fs
          .realpath(room.identity.canonicalProjectPath)
          .catch(() => room.identity.canonicalProjectPath);
        const runtime = findLinkedDirectoryRuntime(realProject);
        let snapshot;
        if (runtime && !runtime.isClosed) {
          snapshot = runtime.store.snapshot();
        } else {
          const store = await LinkedDirectoryStore.open(
            realProject,
            desktopRuntime.settingsDirectory,
          );
          await store.scan().catch(() => undefined);
          snapshot = store.snapshot();
        }
        // Strip absolute host directory paths before exposing to browser page.
        return {
          roots: snapshot.roots.map(({ path: _hostPath, ...rest }) => rest),
          files: snapshot.files,
          folders: snapshot.folders,
        };
      },
      collectProjectRoomLinkedFile: async ({ resumeToken, sourceId }) => {
        const grantedIdentity = projectRoomTicketStore.getGrantedIdentity({
          launchTicket: null,
          resumeToken,
        });
        const room = projectRoomService.manager.get(grantedIdentity.projectId);
        if (!room) {
          throw new ProjectRoomError(
            "ROOM_CLOSED",
            "The project room is no longer active.",
          );
        }
        projectRoomTicketStore.authorizeResumeToken(resumeToken, room.identity);
        const realProject = await fs
          .realpath(room.identity.canonicalProjectPath)
          .catch(() => room.identity.canonicalProjectPath);
        const runtime = findLinkedDirectoryRuntime(realProject);
        const store =
          runtime && !runtime.isClosed
            ? runtime.store
            : await LinkedDirectoryStore.open(
                realProject,
                desktopRuntime.settingsDirectory,
              );
        const { file } = store.get(sourceId);
        const name = sourceName(file);
        if (file.kind === "image") {
          const target = await store.resolve(sourceId);
          const ext = path.extname(target).slice(1).toLowerCase();
          const mime =
            IMAGE_MIME_TYPE_BY_EXTENSION[
              ext as keyof typeof IMAGE_MIME_TYPE_BY_EXTENSION
            ];
          if (!mime) {
            throw Object.assign(new Error("不支持此图片格式。"), {
              code: "BAD_REQUEST",
            });
          }
          const { record, imageRecords } = await copyDroppedImage(
            realProject,
            target,
            mime,
            intakeDecoder.decode,
          );
          await publishProjectImageRecords(realProject, imageRecords);
          return {
            kind: "image" as const,
            fileId: record.fileId,
            width: record.width,
            height: record.height,
            name,
            imageRecords,
          };
        }
        if (file.kind === "html") {
          const collected = await collectPresentation(
            store,
            linkedAsset(sourceId),
          );
          const copiedPath = await resolvePresentationAsset(
            realProject,
            collected.asset,
          );
          const size = (await fs.stat(copiedPath).catch(() => null))?.size ?? 0;
          return {
            kind: "html" as const,
            asset: collected.asset,
            name,
            size,
          };
        }
        if (file.kind === "markdown" || file.kind === "text") {
          const text = await readLinkedText(store, sourceId, 16 * 1024 * 1024);
          return {
            kind: "markdown" as const,
            name,
            text,
          };
        }
        throw Object.assign(
          new Error("Agent Board 暂不支持直接放置此类文件，请在桌面端打开。"),
          { code: "BAD_REQUEST" },
        );
      },
      openProjectCapability: AGENT_OPEN_PROJECT_CAPABILITY,
      getProjectRoomStatus: async (projectPath) => {
        const room = await projectRoomService.findOpenRoom(projectPath);
        if (!room) {
          return null;
        }
        return {
          sceneWriteMode: "room",
          roomId: room.identity.roomId,
          sessionEpoch: room.identity.sessionEpoch,
          roomSequence: room.sequence,
          persistedSequence: room.persistedSequence,
          lifecycle: room.lifecycle,
          storage: room.getStorageStatus(),
        };
      },
      readProjectRoomScene: async ({ project, command }) => {
        const room = await projectRoomService.openProject(project.projectPath);
        observeAgentProjectRoom(room);
        const snapshot = room.getSnapshot();
        const bundle = await readProjectBundle(
          room.identity.canonicalProjectPath,
        );
        const projectBundle = {
          ...bundle,
          projectPath: room.identity.canonicalProjectPath,
        };

        if (command === "scene.board") {
          const assetPayloads = await readProjectAssetPayloads({
            projectPath: room.identity.canonicalProjectPath,
            fileIds: collectProjectRoomAgentImageFileIds(snapshot),
            rendition: "preview",
          });
          return readProjectRoomAgentScene({
            command,
            project: projectBundle,
            snapshot,
            assetPayloads: assetPayloads.filter(
              (payload): payload is NonNullable<typeof assetPayloads[number]> =>
                payload !== null,
            ),
          });
        }

        return readProjectRoomAgentScene({
          command,
          project: projectBundle,
          snapshot,
        });
      },
      readAgentProjectCommand,
      persistProjectRoomAssets: async ({ resumeToken, files }) => {
        const grantedIdentity = projectRoomTicketStore.getGrantedIdentity({
          launchTicket: null,
          resumeToken,
        });
        const room = projectRoomService.manager.get(grantedIdentity.projectId);
        if (!room) {
          throw new ProjectRoomError(
            "ROOM_CLOSED",
            "The project room is no longer active.",
          );
        }
        projectRoomTicketStore.authorizeResumeToken(resumeToken, room.identity);
        return persistAndPublishProjectRoomAssets({
          projectPath: room.identity.canonicalProjectPath,
          files,
        });
      },
      withAgentWriterCommand: async (
        { project, threadId, actorId, displayLabel, dryRun, request },
        run,
      ) => {
        const room = await projectRoomService.openProject(project.projectPath);
        return executeProjectRoomAgentWriterCommand({
          room,
          settingsDirectory: desktopRuntime.settingsDirectory,
          actorId: resolveAgentActorId({ actorId, threadId }),
          assertActorActive: () => {
            resolveAgentActorId({ actorId, threadId });
          },
          displayLabel,
          prepare: run,
          request,
          persistAssets: (files) =>
            persistAndPublishProjectRoomAssets({
              projectPath: room.identity.canonicalProjectPath,
              files,
            }),
          validateOperation: (operation) =>
            validateProjectRoomOperationAssets(room, operation),
          dryRun,
        });
      },
      prepareAgentWriterCommand,
      getProjectRoomParticipantState: async ({
        project,
        threadId,
        actorId,
      }) => {
        const room = await projectRoomService.findOpenRoom(project.projectPath);
        return (
          room?.getParticipantSelectionByActor(
            resolveAgentActorId({ actorId, threadId }),
          ) ?? null
        );
      },
    });
    localBridgeHandle = bridge;
    await writeCurrentAgentSessionDescriptor();
    if (localBridgeHandle === bridge && !shouldSkipAgentSessionWrite()) {
      console.log("[agent:bridge-started]", bridge.baseUrl);
    }
  } catch (error) {
    agentProjectLifecycle.stop();
    rendererCommandBridge?.dispose();
    rendererCommandBridge = null;
    if (localBridgeHandle === bridge) {
      localBridgeHandle = null;
    }
    if (bridge && localBridgeHandle !== bridge) {
      await bridge.close().catch((closeError) => {
        console.error("[agent:bridge-close-after-start-failed]", closeError);
      });
    }
    throw error;
  }
};

const stopLocalBridge = async ({ final = false } = {}) => {
  if (final) {
    localBridgeCleanupStarted = true;
  }
  const bridge = localBridgeHandle;
  localBridgeHandle = null;

  rendererCommandBridge?.dispose();
  rendererCommandBridge = null;
  agentProjectLifecycle.stop();

  await agentSessionWriteChain.catch((error) => {
    console.error("[agent:session-write-failed]", error);
  });

  const cleanupOperations: Promise<void>[] = [
    removeAgentSessionDescriptor(agentSessionPath),
  ];
  if (bridge) {
    cleanupOperations.push(bridge.close());
  }

  await Promise.all(
    cleanupOperations.map((operation) =>
      operation.catch((error) => {
        console.error("[agent:bridge-cleanup-failed]", error);
      }),
    ),
  );
};

const setAgentBridgeEnabled = async (enabled: boolean) => {
  if (agentAccessEnabled === enabled && (!enabled || localBridgeHandle)) {
    return getAgentBridgeStatus();
  }

  const previousEnabled = agentAccessEnabled;
  const settings = await updateAgentAccessSettings({ enabled });
  agentAccessEnabled = settings.enabled;

  if (!enabled) {
    await stopLocalBridge();
    Menu.setApplicationMenu(buildMenu());
    return getAgentBridgeStatus();
  }

  try {
    await startLocalBridge();
  } catch (error) {
    agentAccessEnabled = previousEnabled;
    await updateAgentAccessSettings({
      enabled: previousEnabled,
    }).catch((persistError) => {
      console.error("[agent:bridge-enable-rollback-failed]", persistError);
    });
    Menu.setApplicationMenu(buildMenu());
    throw error;
  }

  Menu.setApplicationMenu(buildMenu());
  return getAgentBridgeStatus();
};

const desktopEditContext = createDesktopEditContextController();

const sendMenuAction = (
  event: DesktopMenuEvent,
  ownerWindow?: BaseWindow | null,
) => {
  if (
    event.action === "new-project" ||
    event.action === "open-project" ||
    event.action === "open-project-safe" ||
    event.action === "open-recent-project"
  ) {
    void handleProjectMenuAction(event, ownerWindow);
    return;
  }

  const focusedWebContents = webContents.getFocusedWebContents();
  if (
    focusedWebContents &&
    desktopEditContext.runAction(focusedWebContents, event.action)
  ) {
    return;
  }

  sendRendererMenuEvent(event, ownerWindow);
};

const registerDesktopEditShortcuts = (targetWebContents: WebContents) => {
  targetWebContents.on("before-input-event", (event, input) => {
    const action = resolveDesktopEditShortcut(input, process.platform);
    if (desktopEditContext.runAction(targetWebContents, action)) {
      event.preventDefault();
      return;
    }
    if (!action) {
      return;
    }

    event.preventDefault();
    sendMenuAction({ action });
  });
  targetWebContents.on("did-start-navigation", () => {
    desktopEditContext.setNativeTextContext(targetWebContents, false);
  });
  targetWebContents.once("destroyed", () => {
    desktopEditContext.forget(targetWebContents);
  });
};

const buildProjectBundle = async (
  projectPath: string,
  options: { safeMode?: boolean } = {},
) => {
  let opened;
  try {
    opened = await projectRoomService.openProjectWithBundle(projectPath);
  } catch (error) {
    const recovered = await reconstructProjectWithDialog({
      root: projectPath,
      decode: ({ buffer, mimeType }) => intakeDecoder.decode(buffer, mimeType),
      present: (options) =>
        mainWindow
          ? dialog.showMessageBox(mainWindow, options)
          : dialog.showMessageBox(options),
      acquire: () => projectProcessLeaseRegistry.acquire(projectPath),
    });
    if (!recovered) throw error;
    opened = await projectRoomService.openProjectWithBundle(projectPath);
  }
  const { room, bundle } = opened;
  const canonicalProjectPath = room.identity.canonicalProjectPath;
  currentRecentProjects = await rememberRecentProject(
    canonicalProjectPath,
    bundle.project.name,
  );
  Menu.setApplicationMenu(buildMenu());
  return {
    projectPath: canonicalProjectPath,
    safeMode: options.safeMode || undefined,
    ...bundle,
  };
};

const sendProjectBundleToRenderer = (
  projectBundle: DesktopProjectBundle,
  openRequestId: number,
  ownerWindow?: BaseWindow | null,
) => {
  sendRendererMenuEvent(
    {
      action: "project-opened",
      openRequestId,
      projectBundle,
    },
    ownerWindow,
  );
};

const sendProjectOpenErrorToRenderer = (
  error: unknown,
  openRequestId: number,
  ownerWindow?: BaseWindow | null,
) => {
  const rawErrorMessage = getErrorMessage(error);
  const errorMessage =
    unmarkMissingRecentProjectMessage(rawErrorMessage) ?? rawErrorMessage;
  console.error("[project:open-failed]", error);
  sendRendererMenuEvent(
    {
      action: "project-open-failed",
      openRequestId,
      errorMessage,
    },
    ownerWindow,
  );
};

const openRecentProjectBundle = async (
  projectPath: string,
  options: DesktopProjectViewOpenOptions = {},
) => {
  try {
    projectPath = await resolveRecentProjectPath(projectPath);
    return await buildProjectBundle(projectPath, options);
  } catch (error) {
    if (isMissingProjectFileError(error)) {
      currentRecentProjects = await removeRecentProject(projectPath);
      Menu.setApplicationMenu(buildMenu());
      throw new Error(
        markMissingRecentProjectMessage(
          buildMissingRecentProjectMessage(projectPath),
        ),
      );
    }
    throw error;
  }
};

const requestRendererProjectRoomFlush = (
  targetWebContents: WebContents,
  timeoutMs = 5000,
) =>
  new Promise<void>((resolve, reject) => {
    if (targetWebContents.isDestroyed()) {
      reject(new Error("窗口已经关闭，无法完成项目保存。"));
      return;
    }

    const requestId = ++latestProjectRoomFlushRequestId;
    const timeout = setTimeout(() => {
      pendingProjectRoomFlushes.delete(requestId);
      reject(new Error("等待项目保存超时。"));
    }, timeoutMs);

    pendingProjectRoomFlushes.set(requestId, {
      expectedSenderId: targetWebContents.id,
      resolve: () => {
        clearTimeout(timeout);
        resolve();
      },
      reject: (error) => {
        clearTimeout(timeout);
        reject(error);
      },
      timeout,
    });

    targetWebContents.send(IPC_CHANNELS.flushProjectRoomRequest, {
      requestId,
    });
  });

const showCloseAfterSaveFailedDialog = async (
  targetWindow: BrowserWindow,
  error: unknown,
) => {
  const result = await dialog.showMessageBox(targetWindow, {
    type: "warning",
    buttons: ["继续关闭", "取消"],
    defaultId: 1,
    cancelId: 1,
    message: "项目保存失败",
    detail: `${getErrorMessage(
      error,
    )}\n\n建议先取消关闭，确认项目保存后再退出。`,
  });

  return result.response === 0;
};

const confirmDisconnectProjectParticipants = async (
  targetWindow: BrowserWindow,
  projectName: string,
  participants: Array<{ displayLabel: string }>,
) => {
  const result = await dialog.showMessageBox(targetWindow, {
    type: "warning",
    buttons: ["关闭项目", "取消"],
    defaultId: 1,
    cancelId: 1,
    message: `仍有 Agent 正在“${projectName}”中工作`,
    detail: `关闭项目后，以下协作会立即断开：\n${participants
      .map((participant) => `• ${participant.displayLabel}`)
      .join("\n")}`,
  });
  return result.response === 0;
};

const confirmForceCloseAfterParticipantChanges = async (
  targetWindow: BrowserWindow,
) => {
  const result = await dialog.showMessageBox(targetWindow, {
    type: "warning",
    buttons: ["强制关闭", "取消"],
    defaultId: 1,
    cancelId: 1,
    message: "协作成员持续变化",
    detail:
      "无法安全确认当前关闭状态。强制关闭后，仍在工作的 Agent 会立即断开。",
  });
  return result.response === 0;
};

const closeWindowAfterProjectRoomFlush = async (
  targetWindow: BrowserWindow,
  attempt = 1,
) => {
  const openRooms = projectRoomService.manager.list();
  const confirmedCloseRequests: Array<{
    projectPath: string;
    expectedRoomId: string;
    acknowledgedParticipantSessionIds: string[];
  }> = [];
  for (const room of openRooms) {
    const closeState = await projectRoomService.getCloseState(
      room.identity.canonicalProjectPath,
    );
    if (!closeState) {
      continue;
    }
    const collaborators = selectProjectRoomAgentPresence(
      closeState.otherParticipants,
    );
    if (
      collaborators.length > 0 &&
      !(await confirmDisconnectProjectParticipants(
        targetWindow,
        path.basename(room.identity.canonicalProjectPath),
        collaborators,
      ))
    ) {
      quitState.clearQuitRequest();
      return;
    }
    confirmedCloseRequests.push({
      projectPath: room.identity.canonicalProjectPath,
      expectedRoomId: closeState.roomId,
      acknowledgedParticipantSessionIds: closeState.otherParticipants.map(
        (participant) => participant.sessionId,
      ),
    });
  }
  if (openRooms.length > 0) {
    try {
      const projectRendererIds =
        projectViewRegistry
          ?.snapshot()
          .projects.map((project) => project.webContentsId) ?? [];
      await Promise.all(
        projectRendererIds.map(async (webContentsId) => {
          const targetWebContents = webContents.fromId(webContentsId);
          if (targetWebContents) {
            await requestRendererProjectRoomFlush(targetWebContents);
          }
        }),
      );
      await projectRoomService.closeProjectPaths(confirmedCloseRequests, {
        reason: "app-closed",
        requireExactRoomSet: true,
      });
      for (const room of openRooms) {
        projectRoomTicketStore.revokeRoom(room.identity);
      }
      allowWindowClose = true;
      targetWindow.close();
      return;
    } catch (error) {
      if (
        error &&
        typeof error === "object" &&
        "code" in error &&
        error.code === "PARTICIPANTS_CHANGED"
      ) {
        if (attempt < 3) {
          return closeWindowAfterProjectRoomFlush(targetWindow, attempt + 1);
        }
        const shouldForceClose = await confirmForceCloseAfterParticipantChanges(
          targetWindow,
        );
        if (shouldForceClose) {
          for (const room of projectRoomService.manager.list()) {
            await projectRoomService.closeProjectPath(
              room.identity.canonicalProjectPath,
              {
                force: true,
                reason: "app-closed",
              },
            );
            projectRoomTicketStore.revokeRoom(room.identity);
          }
          allowWindowClose = true;
          targetWindow.close();
        } else {
          quitState.clearQuitRequest();
        }
        return;
      }
      console.error("[project-room:close-persist-failed]", error);
      const shouldForceClose = await showCloseAfterSaveFailedDialog(
        targetWindow,
        error,
      );
      if (shouldForceClose) {
        for (const room of projectRoomService.manager.list()) {
          await projectRoomService.closeProjectPath(
            room.identity.canonicalProjectPath,
            {
              force: true,
              reason: "app-closed",
            },
          );
          projectRoomTicketStore.revokeRoom(room.identity);
        }
        allowWindowClose = true;
        targetWindow.close();
      } else {
        quitState.clearQuitRequest();
      }
      return;
    }
  }
  try {
    const projectRendererIds =
      projectViewRegistry
        ?.snapshot()
        .projects.map((project) => project.webContentsId) ?? [];
    await Promise.all(
      projectRendererIds.map(async (webContentsId) => {
        const targetWebContents = webContents.fromId(webContentsId);
        if (targetWebContents) {
          await requestRendererProjectRoomFlush(targetWebContents);
        }
      }),
    );
    allowWindowClose = true;
    targetWindow.close();
  } catch (error) {
    console.error("[project:flush-before-close-failed]", error);
    const shouldClose = await showCloseAfterSaveFailedDialog(
      targetWindow,
      error,
    );
    if (shouldClose) {
      allowWindowClose = true;
      targetWindow.close();
    } else {
      quitState.clearQuitRequest();
    }
  }
};

const handleProjectMenuAction = async (
  event: DesktopMenuEvent,
  ownerWindow?: BaseWindow | null,
) => {
  const openRequestId = ++latestProjectOpenRequestId;
  const sendLatestProjectBundle = (projectBundle: DesktopProjectBundle) => {
    if (openRequestId !== latestProjectOpenRequestId) {
      return;
    }
    sendProjectBundleToRenderer(projectBundle, openRequestId, ownerWindow);
  };

  try {
    if (event.action === "new-project") {
      const selectedPath = await chooseCreateProjectDirectory(
        getTargetWindow(ownerWindow),
      );
      if (!selectedPath) {
        return;
      }
      const { projectPath } = await createProjectStructure(
        path.dirname(selectedPath),
        path.basename(selectedPath),
      );
      sendLatestProjectBundle(await buildProjectBundle(projectPath));
      return;
    }

    if (
      event.action === "open-project" ||
      event.action === "open-project-safe"
    ) {
      const selectedPath = await chooseOpenProjectDirectory(
        getTargetWindow(ownerWindow),
      );
      if (!selectedPath) {
        return;
      }
      sendLatestProjectBundle(
        await buildProjectBundle(selectedPath, {
          safeMode: event.action === "open-project-safe",
        }),
      );
      return;
    }

    if (event.action === "open-recent-project" && event.projectPath) {
      sendLatestProjectBundle(await openRecentProjectBundle(event.projectPath));
    }
  } catch (error) {
    if (openRequestId === latestProjectOpenRequestId) {
      sendProjectOpenErrorToRenderer(error, openRequestId, ownerWindow);
    }
  }
};

const toProjectViewDescriptor = (bundle: DesktopProjectBundle) => {
  const projectId = bundle.project.projectId;
  if (!projectId) {
    throw Object.assign(
      new Error("Project manifest is missing a stable project id."),
      { code: "PROJECT_MISMATCH" },
    );
  }
  return {
    projectPath: bundle.projectPath,
    projectId,
    name: bundle.project.name,
    ...(bundle.safeMode ? { safeMode: true } : {}),
  };
};

const setActiveProjectFromPath = async (projectPath: string | null) => {
  await syncActiveProjectDescriptor(projectPath);
};

const openProjectView = async (
  projectPath: string,
  options: DesktopProjectViewOpenOptions = {},
) => {
  const bundle = await openRecentProjectBundle(projectPath, options);
  const registry = getProjectViewRegistry();
  registry.open(toProjectViewDescriptor(bundle));
  registry.setBounds(
    mainWindow
      ? getProjectViewBounds(mainWindow)
      : {
          x: 0,
          y: 0,
          width: 0,
          height: 0,
        },
  );
  await setActiveProjectFromPath(bundle.projectPath);
  return registry.snapshot();
};

const closeProjectViewWithProtection = async (
  targetWindow: BrowserWindow,
  projectPath: string,
): Promise<DesktopProjectViewsState> => {
  const registry = getProjectViewRegistry();
  const project = registry
    .snapshot()
    .projects.find((candidate) => candidate.projectPath === projectPath);
  if (!project) {
    return registry.snapshot();
  }

  try {
    const targetWebContents = webContents.fromId(project.webContentsId);
    if (targetWebContents) {
      await requestRendererProjectRoomFlush(targetWebContents);
    }
  } catch (error) {
    if (!(await showCloseAfterSaveFailedDialog(targetWindow, error))) {
      return registry.snapshot();
    }
  }

  registry.close(projectPath);
  await setActiveProjectFromPath(registry.snapshot().activeProjectPath);
  return registry.snapshot();
};

const registerIpcHandlers = () => {
  ipcMain.on(IPC_CHANNELS.nativeEditContextChanged, (event, nativeContext) => {
    requireShellOrProjectRendererSender(event.sender);
    desktopEditContext.setNativeTextContext(event.sender, nativeContext);
  });

  ipcMain.on(IPC_CHANNELS.rendererReady, (event) => {
    if (
      !mainWindow ||
      mainWindow.isDestroyed() ||
      event.sender.id !== mainWindow.webContents.id
    ) {
      return;
    }
    rendererReady = true;
    const targetWindow =
      BrowserWindow.fromWebContents(event.sender) ?? getTargetWindow();
    if (!targetWindow || targetWindow.webContents.isDestroyed()) {
      pendingRendererMenuEvents.length = 0;
      return;
    }

    const pendingEvents = pendingRendererMenuEvents.splice(0);
    for (const pendingEvent of pendingEvents) {
      targetWindow.webContents.send(IPC_CHANNELS.menuAction, pendingEvent);
    }
  });

  ipcMain.on(
    IPC_CHANNELS.projectStateChanged,
    (event, payload: DesktopProjectStateChangedPayload) => {
      if (!payload.currentProject) {
        return;
      }
      getProjectViewRegistry().requireSenderProject(
        event.sender.id,
        payload.currentProject.projectPath,
      );
      pendingProjectViewRevealByWebContentsId.get(event.sender.id)?.();
      if (
        getProjectViewRegistry().snapshot().activeProjectPath ===
        payload.currentProject.projectPath
      ) {
        void setCurrentProject(payload.currentProject);
      }
    },
  );
  ipcMain.on(IPC_CHANNELS.projectThemeChanged, (event, payload: unknown) => {
    if (
      !payload ||
      typeof payload !== "object" ||
      !("projectPath" in payload) ||
      typeof payload.projectPath !== "string" ||
      !("theme" in payload) ||
      (payload.theme !== "light" && payload.theme !== "dark")
    ) {
      throw new Error("Project theme update is invalid.");
    }
    const registry = getProjectViewRegistry();
    registry.requireSenderProject(event.sender.id, payload.projectPath);
    registry.setTheme(event.sender.id, payload.theme);
    projectViewBackgroundColorUpdaterByWebContentsId.get(event.sender.id)?.(
      payload.theme,
    );
  });

  ipcMain.handle(IPC_CHANNELS.openAppSettings, (event) => {
    requireShellOrProjectRendererSender(event.sender);
    sendRendererMenuEvent(
      { action: "app-settings" },
      BrowserWindow.fromWebContents(event.sender) ?? mainWindow,
    );
  });
  ipcMain.handle(IPC_CHANNELS.loadProjectViewsState, async (event) => {
    requireShellSender(event.sender);
    return getProjectViewRegistry().snapshot();
  });
  ipcMain.handle(
    IPC_CHANNELS.endAgentConnection,
    async (event, actorId: unknown) => {
      requireShellSender(event.sender);
      if (typeof actorId !== "string" || !actorId.trim())
        throw new Error("An Agent identity is required.");
      syncKernel.endActor(actorId);
      return getAgentActiveProjects();
    },
  );
  ipcMain.handle(IPC_CHANNELS.loadAgentActiveProjects, async (event) => {
    requireShellSender(event.sender);
    return getAgentActiveProjects();
  });
  ipcMain.handle(
    IPC_CHANNELS.openProjectView,
    async (
      event,
      projectPath: unknown,
      options: DesktopProjectViewOpenOptions | undefined,
    ) => {
      requireShellSender(event.sender);
      if (typeof projectPath !== "string" || projectPath.length === 0) {
        throw new Error("Project view requires a project path.");
      }
      return openProjectView(projectPath, {
        safeMode: options?.safeMode === true,
      });
    },
  );
  ipcMain.handle(
    IPC_CHANNELS.activateProjectView,
    async (event, projectPath: unknown) => {
      const registry = getProjectViewRegistry();
      if (projectPath === null) {
        requireShellOrActiveProjectSenderForHome(event.sender);
        registry.showHome();
        await setActiveProjectFromPath(null);
        return registry.snapshot();
      }
      requireShellSender(event.sender);
      if (typeof projectPath !== "string" || projectPath.length === 0) {
        throw new Error("Project view activation requires a project path.");
      }
      registry.activate(projectPath);
      await setActiveProjectFromPath(projectPath);
      return registry.snapshot();
    },
  );
  ipcMain.handle(
    IPC_CHANNELS.closeProjectView,
    async (event, projectPath: unknown) => {
      requireShellSender(event.sender);
      if (typeof projectPath !== "string" || projectPath.length === 0) {
        throw new Error("Project view close requires a project path.");
      }
      const targetWindow = getTargetWindow();
      if (!targetWindow) {
        throw new Error("CoreStudio window is not available.");
      }
      return closeProjectViewWithProtection(targetWindow, projectPath);
    },
  );
  ipcMain.handle(
    IPC_CHANNELS.reorderProjectViews,
    async (event, projectPaths: unknown) => {
      requireShellSender(event.sender);
      if (
        !Array.isArray(projectPaths) ||
        projectPaths.some(
          (projectPath) =>
            typeof projectPath !== "string" || projectPath.length === 0,
        )
      ) {
        throw new Error("Project tab order is invalid.");
      }
      const registry = getProjectViewRegistry();
      registry.reorder(projectPaths);
      return registry.snapshot();
    },
  );
  ipcMain.handle(
    IPC_CHANNELS.recoverProjectView,
    async (event, projectPath: unknown) => {
      requireShellSender(event.sender);
      if (typeof projectPath !== "string" || projectPath.length === 0) {
        throw new Error("Project view recovery requires a project path.");
      }
      const registry = getProjectViewRegistry();
      registry.recover(projectPath);
      registry.setBounds(
        mainWindow
          ? getProjectViewBounds(mainWindow)
          : {
              x: 0,
              y: 0,
              width: 0,
              height: 0,
            },
      );
      return registry.snapshot();
    },
  );

  ipcMain.handle(IPC_CHANNELS.getAgentBridgeStatus, async (event) => {
    requireShellOrProjectRendererSender(event.sender);
    return getAgentBridgeStatus();
  });
  ipcMain.handle(
    IPC_CHANNELS.getStableAgentBoardUrl,
    async (event, projectPath: unknown) => {
      if (typeof projectPath !== "string" || projectPath.length === 0) {
        throw Object.assign(
          new Error("Stable Board URL requires a project path."),
          { code: "PROJECT_MISMATCH" },
        );
      }
      requireProjectRendererSender(event.sender, projectPath);
      return getStableAgentBoardUrl(projectPath);
    },
  );

  ipcMain.handle(
    IPC_CHANNELS.setAgentBridgeEnabled,
    async (event, enabled: unknown) => {
      requireProjectRendererSender(event.sender);
      if (typeof enabled !== "boolean") {
        throw new Error("Agent Bridge enabled state must be a boolean.");
      }

      return setAgentBridgeEnabled(enabled);
    },
  );

  ipcMain.handle(IPC_CHANNELS.getAgentIntegrationSettings, async (event) => {
    requireShellOrProjectRendererSender(event.sender);
    const settings = await loadAgentAccessSettings();
    return { allowImageGeneration: settings.allowImageGeneration };
  });

  ipcMain.handle(IPC_CHANNELS.setAgentImageGenerationEnabled, async (event, enabled: unknown) => {
    requireShellOrProjectRendererSender(event.sender);
    if (typeof enabled !== "boolean") throw new Error("Expected a boolean image generation permission.");
    const saved = await updateAgentAccessSettings(
      { allowImageGeneration: enabled },
      agentAccessEnabled,
    );
    return { allowImageGeneration: saved.allowImageGeneration };
  });

  ipcMain.handle(
    IPC_CHANNELS.projectRoomJoin,
    async (event, input: DesktopProjectRoomJoinInput) => {
      const sender = event.sender;
      const senderBindings = getProjectRoomSenderBindings();
      const isCurrent = senderBindings.bind({
        sessionId: input.sessionId,
        senderId: sender.id,
        projectPath: input.projectPath,
      });
      try {
        return await projectRoomIpcController.join(
          input,
          (roomEvent) => {
            if (sender.isDestroyed() || !isCurrent()) return;
            const envelope: DesktopProjectRoomEventEnvelope = {
              sessionId: input.sessionId,
              event: roomEvent,
            };
            sender.send(IPC_CHANNELS.projectRoomEvent, envelope);
          },
          isCurrent,
        );
      } catch (error) {
        if (isCurrent()) senderBindings.removeSession(sender.id, input.sessionId);
        throw error;
      }
    },
  );
  ipcMain.handle(
    IPC_CHANNELS.projectRoomResync,
    async (event, sessionId: string) => {
      getProjectRoomSenderBindings().requireSession(event.sender.id, sessionId);
      return projectRoomIpcController.resync(sessionId);
    },
  );
  ipcMain.handle(
    IPC_CHANNELS.projectRoomOperation,
    async (
      event,
      input: {
        sessionId: string;
        operation: ProjectRoomSceneOperation;
      },
    ) => {
      getProjectRoomSenderBindings().requireSession(
        event.sender.id,
        input.sessionId,
      );
      return projectRoomIpcController.applySceneOperation(
        input.sessionId,
        input.operation,
      );
    },
  );
  ipcMain.handle(
    IPC_CHANNELS.projectRoomFlushPersistence,
    async (event, sessionId: string) => {
      getProjectRoomSenderBindings().requireSession(event.sender.id, sessionId);
      return projectRoomIpcController.flushPersistence(sessionId);
    },
  );
  ipcMain.handle(
    IPC_CHANNELS.projectRoomLeave,
    async (event, sessionId: string) => {
      getProjectRoomSenderBindings().removeSession(event.sender.id, sessionId);
      return projectRoomIpcController.leave(sessionId);
    },
  );
  ipcMain.handle(
    IPC_CHANNELS.projectRoomCloseState,
    async (event, input: { projectPath: string; sessionId: string }) => {
      getProjectRoomSenderBindings().requireSession(
        event.sender.id,
        input.sessionId,
      );
      getProjectViewRegistry().requireSenderProject(
        event.sender.id,
        input.projectPath,
      );
      const state = await projectRoomService.getCloseState(
        input.projectPath,
        input.sessionId,
      );
      return state
        ? {
            roomId: state.roomId,
            otherParticipants: state.otherParticipants,
          }
        : null;
    },
  );
  ipcMain.handle(
    IPC_CHANNELS.projectRoomClose,
    async (
      event,
      input: {
        projectPath: string;
        force?: boolean;
        expectedRoomId?: string;
        requestingSessionId?: string;
        acknowledgedParticipantSessionIds?: string[];
      },
    ) => {
      getProjectViewRegistry().requireSenderProject(
        event.sender.id,
        input.projectPath,
      );
      if (input.requestingSessionId) {
        getProjectRoomSenderBindings().requireSession(
          event.sender.id,
          input.requestingSessionId,
        );
      }
      const room = await projectRoomService.findOpenRoom(input.projectPath);
      const closed = await projectRoomService.closeProjectPath(
        input.projectPath,
        {
          force: input.force,
          expectedRoomId: input.expectedRoomId,
          requestingSessionId: input.requestingSessionId,
          acknowledgedParticipantSessionIds:
            input.acknowledgedParticipantSessionIds,
        },
      );
      if (closed && room) {
        projectRoomTicketStore.revokeRoom(room.identity);
      }
      return closed;
    },
  );

  ipcMain.on(
    IPC_CHANNELS.flushProjectRoomResponse,
    (event, response: DesktopProjectRoomFlushResponse) => {
      const pendingFlush = pendingProjectRoomFlushes.get(response.requestId);
      if (!pendingFlush || pendingFlush.expectedSenderId !== event.sender.id) {
        return;
      }

      pendingProjectRoomFlushes.delete(response.requestId);
      if (response.ok) {
        pendingFlush.resolve();
        return;
      }

      pendingFlush.reject(new Error(response.errorMessage || "项目保存失败。"));
    },
  );

  ipcMain.handle(IPC_CHANNELS.createProject, async (event) => {
    requireShellSender(event.sender);
    const selectedPath = await chooseCreateProjectDirectory(mainWindow);
    if (!selectedPath) {
      return null;
    }
    const { projectPath } = await createProjectStructure(
      path.dirname(selectedPath),
      path.basename(selectedPath),
    );
    return buildProjectBundle(projectPath);
  });

  ipcMain.handle(IPC_CHANNELS.openProject, async (event) => {
    requireShellSender(event.sender);
    const selectedPath = await chooseOpenProjectDirectory(mainWindow);
    if (!selectedPath) {
      return null;
    }
    return buildProjectBundle(selectedPath);
  });

  ipcMain.handle(
    IPC_CHANNELS.resolveProjectStorage,
    async (event, input: { projectPath: string }) => {
      const project = requireProjectRendererSender(
        event.sender,
        input.projectPath,
      );
      const room = await projectRoomService.openProject(project.projectPath);
      await projectRoomService.reconcileProjectPath(room);
      return resolveProjectStorageWithDialog(room, (options) =>
        mainWindow
          ? dialog.showMessageBox(mainWindow, options)
          : dialog.showMessageBox(options),
      );
    },
  );

  ipcMain.handle(
    IPC_CHANNELS.openRecentProject,
    async (event, projectPath: string) => {
      const project = getProjectViewRegistry().requireSenderProject(
        event.sender.id,
        projectPath,
      );
      return openRecentProjectBundle(projectPath, {
        safeMode: project.safeMode,
      });
    },
  );

  ipcMain.handle(IPC_CHANNELS.loadRecentProjects, async (event) => {
    requireShellOrProjectRendererSender(event.sender);
    return loadRecentProjects();
  });

  ipcMain.handle(
    IPC_CHANNELS.removeRecentProject,
    async (event, projectPath: string) => {
      requireShellSender(event.sender);
      currentRecentProjects = await removeRecentProject(projectPath);
      Menu.setApplicationMenu(buildMenu());
      return currentRecentProjects;
    },
  );

  ipcMain.handle(
    IPC_CHANNELS.readProjectAssetPayloads,
    async (event, input) => {
      input.projectPath = requireProjectRendererSender(
        event.sender,
        input.projectPath,
      ).projectPath;
      return readProjectAssetPayloads(input);
    },
  );

  ipcMain.handle(IPC_CHANNELS.confirmProjectImage, async (event, input) => {
    input.projectPath = requireProjectRendererSender(
      event.sender,
      input.projectPath,
    ).projectPath;
    const room = await projectRoomService.findOpenRoom(input.projectPath);
    if (!room) throw new Error("项目尚未加载。");
    const report = await inspectProjectHealth({
      projectPath: input.projectPath,
    });
    if (
      !report.issues.some(
        (issue) =>
          issue.path === input.relativePath &&
          issue.resolution?.action === "confirm-image",
      )
    )
      throw new Error("这张图片不需要来源确认，请重新检查项目数据。");
    await imageIntakeRuntime.attach(room).confirm(input.relativePath);
    await imageIntakeRuntime.scan(room, { forceRetry: true });
    return inspectProjectHealth({ projectPath: input.projectPath });
  });
  ipcMain.handle(IPC_CHANNELS.inspectProjectHealth, async (event, input) => {
    input.projectPath = requireProjectRendererSender(
      event.sender,
      input.projectPath,
    ).projectPath;
    return inspectProjectHealth(input);
  });

  ipcMain.handle(
    IPC_CHANNELS.rebuildProjectThumbnails,
    async (event, input) => {
      input.projectPath = requireProjectRendererSender(
        event.sender,
        input.projectPath,
      ).projectPath;
      const activeRoom = await projectRoomService.findOpenRoom(
        input.projectPath,
      );
      if (activeRoom) {
        await imageIntakeRuntime.scan(activeRoom, { forceRetry: true });
        await activeRoom.flushPersistence();
      }
      const result = await rebuildProjectThumbnails(input, {
        createThumbnail: createIntakeThumbnail,
        writeProjectScene: (sceneInput) =>
          projectRoomService.writeMaintenanceScene(sceneInput),
      });
      if (activeRoom) {
        const bundle = await readProjectBundle(input.projectPath);
        if (
          activeRoom.lifecycle === "active" ||
          activeRoom.lifecycle === "storage-error"
        ) {
          activeRoom.publishAssetRecords(bundle.imageRecords);
        }
      }
      return activeRoom
        ? {
            ...result,
            // The repaired scene was already published as one authoritative
            // maintenance operation. Renderer assets refresh independently.
            restoredSceneJson: null,
          }
        : result;
    },
  );

  ipcMain.handle(IPC_CHANNELS.cleanProjectCache, async (event, input) => {
    input.projectPath = requireProjectRendererSender(
      event.sender,
      input.projectPath,
    ).projectPath;
    return cleanProjectCache(input);
  });

  ipcMain.handle(IPC_CHANNELS.persistImageAssets, async (event, input) => {
    input.projectPath = requireProjectRendererSender(
      event.sender,
      input.projectPath,
    ).projectPath;
    return persistAndPublishProjectRoomAssets(input);
  });

  ipcMain.handle(
    IPC_CHANNELS.updateImageRecordMetadata,
    async (event, input) => {
      input.projectPath = requireProjectRendererSender(
        event.sender,
        input.projectPath,
      ).projectPath;
      const imageRecords = await updateProjectImageRecordMetadata(input);
      const room = await projectRoomService.findOpenRoom(input.projectPath);
      if (
        room &&
        (room.lifecycle === "active" || room.lifecycle === "storage-error")
      ) {
        room.publishAssetRecords(imageRecords);
      }
      return imageRecords;
    },
  );

  ipcMain.handle(IPC_CHANNELS.beginImageWriteback, async (event, input) => {
    input.projectPath = requireProjectRendererSender(
      event.sender,
      input.projectPath,
    ).projectPath;
    return beginProjectImageWriteback(input);
  });

  ipcMain.handle(IPC_CHANNELS.commitImageWriteback, async (event, input) => {
    input.projectPath = requireProjectRendererSender(
      event.sender,
      input.projectPath,
    ).projectPath;
    const result = await commitProjectImageWriteback(input);
    const room = await projectRoomService.findOpenRoom(input.projectPath);
    if (room) {
      const bundle = await readProjectBundle(input.projectPath);
      if (room.lifecycle === "active" || room.lifecycle === "storage-error") {
        room.publishAssetRecords(bundle.imageRecords);
      }
    }
    return result;
  });

  ipcMain.handle(IPC_CHANNELS.rollbackImageWriteback, async (event, input) => {
    input.projectPath = requireProjectRendererSender(
      event.sender,
      input.projectPath,
    ).projectPath;
    return rollbackProjectImageWriteback(input);
  });

  ipcMain.handle(
    IPC_CHANNELS.setPresentationFullscreen,
    (event, enabled: unknown, exitTo?: unknown) => {
      if (
        !mainWindow ||
        event.senderFrame !== event.sender.mainFrame ||
        typeof enabled !== "boolean"
      ) {
        throw new Error("无效的全屏请求");
      }
      const project = requireProjectRendererSender(event.sender);
      if (
        enabled &&
        getProjectViewRegistry().snapshot().activeProjectPath !== project.projectPath
      ) {
        throw new Error("仅当前项目可全屏演示");
      }
      const owner = event.sender;
      setPresentationFullscreen(
        mainWindow,
        owner,
        enabled,
        process.platform === "darwin"
          ? () =>
              hasInteractivePresentation(owner)
                ? screen.getCursorScreenPoint()
                : null
          : undefined,
      );
      projectViewRegistry?.setBounds(getProjectViewBounds(mainWindow));
      focusPresentationWindow(
        mainWindow,
        event.sender,
        !enabled && exitTo === "popout" ? "popout" : undefined,
      );
    },
  );
  ipcMain.handle(IPC_CHANNELS.copyDroppedImage, async (event, input) => {
    if (event.senderFrame !== event.sender.mainFrame)
      throw new Error("仅项目窗口可导入图片");
    const { projectPath } = requireProjectRendererSender(
      event.sender,
      input.projectPath,
    );
    const ext = path.extname(input.sourcePath).slice(1).toLowerCase();
    const mime =
      IMAGE_MIME_TYPE_BY_EXTENSION[
        ext as keyof typeof IMAGE_MIME_TYPE_BY_EXTENSION
      ];
    if (!mime) return null;
    const { record, imageRecords } = await copyDroppedImage(
      projectPath,
      input.sourcePath,
      mime,
      intakeDecoder.decode,
    );
    await publishProjectImageRecords(projectPath, imageRecords);
    return record;
  });
  const projectForDocument = (
    event: Electron.IpcMainInvokeEvent,
    projectPath: string,
  ) => {
    if (event.senderFrame !== event.sender.mainFrame)
      throw new Error("仅项目窗口可访问文件");
    return requireProjectRendererSender(event.sender, projectPath).projectPath;
  };
  const confirmLarge = async (name: string, size: number) => {
    const options: Electron.MessageBoxOptions = {
      type: "question",
      message: "将大附件复制到项目？",
      detail: name + " · " + Math.ceil(size / 1024 / 1024) + " MB",
      buttons: ["取消", "复制到项目"],
      defaultId: 0,
      cancelId: 0,
    };
    const result = mainWindow
      ? await dialog.showMessageBox(mainWindow, options)
      : await dialog.showMessageBox(options);
    return result.response === 1;
  };
  registerLinkedDirectoryIpc({
    profile: desktopRuntime.settingsDirectory,
    openRoom: (project) => projectRoomService.openProject(project),
    projectForDocument,
    confirmLarge,
    decode: intakeDecoder.decode,
    copyImage: async (project, target) => {
      const ext = path.extname(target).slice(1).toLowerCase();
      const mime =
        IMAGE_MIME_TYPE_BY_EXTENSION[
          ext as keyof typeof IMAGE_MIME_TYPE_BY_EXTENSION
        ];
      if (!mime) throw new Error("不支持此图片格式");
      const { record, imageRecords } = await copyDroppedImage(
        project,
        target,
        mime,
        intakeDecoder.decode,
      );
      await publishProjectImageRecords(project, imageRecords);
      return {
        fileId: record.fileId,
        width: record.width,
        height: record.height,
      };
    },
  });
  ipcMain.handle(IPC_CHANNELS.importDocument, async (event, project, source) =>
    importDocument(projectForDocument(event, project), source, confirmLarge),
  );
  ipcMain.handle(
    IPC_CHANNELS.accessDocument,
    async (event, project, asset, action) => {
      const root = projectForDocument(event, project);
      const sourceId = sourceIdFromAsset(asset);
      if (sourceId && (action === "read" || action === "read-text"))
        return readLinkedText(getLinkedStore(root), sourceId);
      if (action === "read") return readMarkdown(root, asset);
      if (action === "read-text") return readTextPreview(root, asset);
      if (action === "url")
        return openProjectMediaUrl(event.sender, root, asset);
      const target = sourceId
        ? await getLinkedStore(root).resolve(sourceId)
        : await resolveDocument(root, asset);
      if (action === "thumbnail") return mediaCover(target);
      if (action === "reveal") shell.showItemInFolder(target);
      else if (action === "open") {
        const error = await shell.openPath(target);
        if (error) throw new Error(error);
      } else throw new Error("未知文件操作");
      return "";
    },
  );
  ipcMain.handle(
    IPC_CHANNELS.saveMarkdown,
    (event, project, asset, before, source) =>
      saveMarkdown(projectForDocument(event, project), asset, before, source),
  );
  ipcMain.handle(IPC_CHANNELS.listHtmlPresentations, async (event, path) => {
    if (event.senderFrame !== event.sender.mainFrame)
      throw new Error("仅项目窗口可读取素材");
    const root = projectForDocument(event, path);
    const [presentations, documents] = await Promise.all([
      listHtmlPresentations(root),
      listDocuments(root),
    ]);
    return [...presentations, ...documents];
  });
  ipcMain.handle(
    IPC_CHANNELS.presentationCover,
    async (event, project, asset, discard) => {
      const cover = await readPresentationCover(
        projectForDocument(event, project),
        asset,
        desktopRuntime.settingsDirectory,
        discard === true,
      );
      if (discard === true)
        event.sender.send(IPC_CHANNELS.htmlPresentationEvent, {
          type: "cover",
          asset,
        });
      return cover;
    },
  );
  ipcMain.handle(
    IPC_CHANNELS.presentationSurface,
    (event, project, url, action) =>
      controlSurface(
        event.sender,
        projectForDocument(event, project),
        desktopRuntime.settingsDirectory,
        url,
        action,
      ),
  );
  ipcMain.handle(
    IPC_CHANNELS.presentationSource,
    async (event, project, asset, action) => {
      if (sourceIdFromAsset(asset) && action !== "read")
        throw new Error("外部演示只读");
      const file = await resolvePlaybackEntry(
        projectForDocument(event, project),
        asset,
      );
      if (action === "read") {
        const info = await fs.stat(file);
        if (info.size > 1024 * 1024)
          throw new Error("HTML 文件超过 1 MB，请使用外部编辑器查看");
        return fs.readFile(file, "utf8");
      }
      if (action !== "edit") throw new Error("未知源码操作");
      const editors = [
        "/Applications/Visual Studio Code.app",
        "/Applications/Cursor.app",
        "/System/Applications/TextEdit.app",
      ];
      for (const editor of editors) {
        if (!(await fs.stat(editor).catch(() => null))?.isDirectory()) continue;
        await promisify(execFile)("/usr/bin/open", ["-a", editor, file]);
        return "";
      }
      throw new Error("找不到可用的文本编辑器");
    },
  );
  ipcMain.handle(
    IPC_CHANNELS.importPresentationDirectory,
    async (event, project, folder) => {
      const root = projectForDocument(event, project);
      const listing = await inspectPresentationDirectory(folder);
      const hostWindow = BrowserWindow.fromWebContents(event.sender) ?? undefined;
      let entry = listing.preferred;
      if (!entry) {
        const openOptions: Electron.OpenDialogOptions = {
          title: "选择演示入口",
          defaultPath: listing.root,
          properties: ["openFile"],
          filters: [{ name: "HTML", extensions: ["html", "htm"] }],
        };
        const choice = hostWindow
          ? await dialog.showOpenDialog(hostWindow, openOptions)
          : await dialog.showOpenDialog(openOptions);
        if (choice.canceled) return null;
        entry = choice.filePaths[0];
        if (!listing.entries.includes(entry))
          throw new Error("请选择拖入文件夹中的 HTML");
      }
      const messageOptions: Electron.MessageBoxOptions = {
        type: "question",
        message: path.basename(entry),
        detail: `文件夹中的 HTML 和配套资源共 ${(
          listing.bytes / 1048576
        ).toFixed(1)} MB。可为此演示复制并允许读取拖入目录内的配套文件。`,
        buttons: ["取消", "仅导入 HTML", "导入并允许本地配套文件"],
        defaultId: 2,
        cancelId: 0,
      };
      const decision = hostWindow
        ? await dialog.showMessageBox(hostWindow, messageOptions)
        : await dialog.showMessageBox(messageOptions);
      if (!decision.response) return null;
      const size = (await fs.stat(entry)).size;
      const asset = await importHtmlPresentation(
        root,
        entry,
        decision.response === 2
          ? async (asset) => {
              await presentationAccess(
                desktopRuntime.settingsDirectory,
                root,
                asset,
                { permission: "local", enabled: true },
                listing.root,
                undefined,
                path.relative(listing.root, path.dirname(entry!)),
              );
            }
          : undefined,
      );
      return { asset, name: path.basename(entry), size };
    },
  );
  ipcMain.handle(IPC_CHANNELS.importHtmlPresentation, async (event, input) => {
    if (event.senderFrame !== event.sender.mainFrame) {
      throw new Error("仅项目窗口可导入 HTML");
    }
    const { projectPath } = requireProjectRendererSender(
      event.sender,
      input.projectPath,
    );
    return importHtmlPresentation(projectPath, input.sourcePath);
  });
  ipcMain.handle(IPC_CHANNELS.htmlPresentationAccess, async (event, input) => {
    if (event.senderFrame !== event.sender.mainFrame) throw new Error("仅项目窗口可设置 HTML 权限");
    const { projectPath } = requireProjectRendererSender(event.sender, input.projectPath);
    const access = await updatePresentationAccess(
      desktopRuntime.settingsDirectory,
      projectPath,
      input.asset,
      input.change,
      input.folder,
    );
    if (input.change?.permission === "local" && input.folder)
      await markPresentationRefresh(event.sender, projectPath, input.asset);
    if (input.change) event.sender.send(IPC_CHANNELS.htmlPresentationEvent, { type: "access", asset: input.asset, access });
    return access;
  });
  ipcMain.handle(IPC_CHANNELS.openHtmlPresentation, async (event, input) => {
    if (event.senderFrame !== event.sender.mainFrame) {
      throw new Error("仅项目窗口可运行 HTML");
    }
    const { projectPath } = requireProjectRendererSender(
      event.sender,
      input.projectPath,
    );
    return openHtmlPresentation(event.sender.session, projectPath, input.asset, desktopRuntime.settingsDirectory, event.sender.id);
  });

  ipcMain.handle(IPC_CHANNELS.importImages, async (event) => {
    requireProjectRendererSender(event.sender);
    return importImagesFromDisk();
  });

  ipcMain.handle(
    IPC_CHANNELS.revealProjectInFinder,
    async (event, projectPath: string) => {
      if (event.sender.id !== mainWindow?.webContents.id) {
        requireProjectRendererSender(event.sender, projectPath);
      }
      shell.showItemInFolder(path.join(projectPath, PROJECT_FILENAMES.project));
    },
  );

  ipcMain.handle(IPC_CHANNELS.loadAppInfo, async (event) => {
    requireShellOrProjectRendererSender(event.sender);
    return {
      name: desktopRuntime.appName,
      version: DESKTOP_APP_VERSION,
      runtimeIdentity: desktopStartupIdentity,
    };
  });

  ipcMain.handle(IPC_CHANNELS.loadAppUpdateAvailability, async (event) => {
    requireShellOrProjectRendererSender(event.sender);
    if (!appUpdateService) {
      throw new Error("App update service is not ready.");
    }
    return appUpdateService.getAvailability();
  });

  ipcMain.handle(IPC_CHANNELS.checkForAppUpdates, async (event) => {
    requireShellOrProjectRendererSender(event.sender);
    if (!appUpdateService) {
      return { ok: false, failure: { code: "unsupported" } } as const;
    }
    return appUpdateService.checkManually();
  });

  ipcMain.handle(IPC_CHANNELS.openExternal, async (event, value: unknown) => {
    requireShellOrProjectRendererSender(event.sender);
    if (typeof value !== "string") {
      throw new Error("External URL must be a string.");
    }

    const url = new URL(value);
    if (url.protocol !== "https:") {
      throw new Error("Only HTTPS external URLs are allowed.");
    }

    await shell.openExternal(url.toString());
  });

  const integrationContext = () => ({
    homeDir: app.getPath("home"),
    settingsDirectory: desktopRuntime.settingsDirectory,
    resourcesPath: process.resourcesPath,
    appVersion: DESKTOP_APP_VERSION,
  });
  for (const [channel, action] of [
    [IPC_CHANNELS.inspectAgentIntegration, inspectAgentIntegration],
    [IPC_CHANNELS.installAgentIntegration, installAgentIntegration],
    [IPC_CHANNELS.removeAgentIntegration, removeAgentIntegration],
  ] as const) {
    ipcMain.handle(channel, async (event) => {
      requireShellOrProjectRendererSender(event.sender);
      return action(integrationContext());
    });
  }

  ipcMain.handle(IPC_CHANNELS.loadProviderSettings, async (event) => {
    requireShellOrProjectRendererSender(event.sender);
    const settings = await loadProviderSettings();
    updateGenerationMenu(settings.composerVisible !== false);
    return {
      ...settings,
      modelCatalog: modelCatalogService?.getState(),
    };
  });

  ipcMain.handle(
    IPC_CHANNELS.saveProviderSettings,
    async (event, input: SaveProviderSettingsInput) => {
      requireShellOrProjectRendererSender(event.sender);
      return {
        ...(await saveProviderSettings(input)),
        modelCatalog: modelCatalogService?.getState(),
      };
    },
  );

  ipcMain.handle(
    IPC_CHANNELS.deleteProviderSettings,
    async (event, input: DeleteProviderSettingsInput) => {
      requireShellOrProjectRendererSender(event.sender);
      return {
        ...(await deleteProviderSettings(input)),
        modelCatalog: modelCatalogService?.getState(),
      };
    },
  );
  ipcMain.handle(
    IPC_CHANNELS.setGenerateComposerVisible,
    async (event, visible: boolean) => {
      requireShellOrProjectRendererSender(event.sender);
      const settings = await setGenerateComposerVisible(visible);
      updateGenerationMenu(settings.composerVisible !== false);
      for (const project of projectViewRegistry?.snapshot().projects ?? []) {
        const target = webContents.fromId(project.webContentsId);
        if (target && !target.isDestroyed()) {
          target.send(IPC_CHANNELS.generationEnabledChanged, generationEnabled);
        }
      }
      return {
        ...settings,
        modelCatalog: modelCatalogService?.getState(),
      };
    },
  );
  ipcMain.handle(IPC_CHANNELS.refreshModelCatalog, async (event) => {
    requireShellOrProjectRendererSender(event.sender);
    if (!modelCatalogService) {
      throw new Error("模型目录服务尚未初始化。");
    }
    const modelCatalog = await modelCatalogService.refresh();
    if (modelCatalog.catalog) {
      await migrateProviderDefaultModels(modelCatalog.catalog.modelAliases);
    }
    return {
      ...(await loadProviderSettings()),
      modelCatalog,
    };
  });
  ipcMain.handle(
    IPC_CHANNELS.generateImages,
    async (event, input: GenerateImagesInput) => {
      input.projectPath = requireProjectRendererSender(
        event.sender,
        input.projectPath,
      ).projectPath;
      return generationRequestController.generate(input);
    },
  );

  ipcMain.handle(
    IPC_CHANNELS.saveProjectGenerationModelSelection,
    async (
      event,
      input: {
        projectPath: string;
        selection: ProjectGenerationModelSelection;
      },
    ) => {
      input.projectPath = requireProjectRendererSender(
        event.sender,
        input.projectPath,
      ).projectPath;
      return updateProjectGenerationModelSelection(
        input.projectPath,
        input.selection,
      );
    },
  );

  ipcMain.handle(
    IPC_CHANNELS.cancelGenerateImages,
    async (event, generationJobId: string) => {
      requireProjectRendererSender(event.sender);
      generationRequestController.cancel(generationJobId);
    },
  );

  ipcMain.handle(IPC_CHANNELS.readClipboardImage, async (event) => {
    requireProjectRendererSender(event.sender);
    return readClipboardImageFromSystem();
  });

  ipcMain.handle(IPC_CHANNELS.saveProjectImageExport, async (event, input) => {
    const { projectPath } = requireProjectRendererSender(event.sender);
    if (!input || typeof input !== "object" || Array.isArray(input)) {
      throw new Error("Invalid image export.");
    }
    const { format, name, bytes, embedScene } = input;
    if (
      (format !== "png" && format !== "svg") ||
      typeof name !== "string" ||
      typeof embedScene !== "boolean" ||
      !(bytes instanceof Uint8Array) ||
      !bytes.length
    ) {
      throw new Error("Invalid image export.");
    }
    const owner = getTargetWindow(BrowserWindow.fromWebContents(event.sender));
    if (!owner) throw new Error("Project window is unavailable.");
    const filename =
      (path.basename(name).replace(/[\\/:*?"<>|]/g, "_") || "CoreStudio") +
      (embedScene ? ".excalidraw" : "") +
      "." +
      format;
    const exportsDir = path.join(projectPath, PROJECT_FILENAMES.exportsDir);
    await fs.mkdir(exportsDir, { recursive: true });
    const result = await dialog.showSaveDialog(owner, {
      defaultPath: path.join(exportsDir, filename),
      filters: [{ name: format.toUpperCase(), extensions: [format] }],
    });
    if (!result.canceled && result.filePath)
      await writeBufferAtomic(result.filePath, Buffer.from(bytes));
  });

  ipcMain.handle(IPC_CHANNELS.writeProjectClipboard, async (event, input) => {
    input.projectPath = requireProjectRendererSender(
      event.sender,
      input.projectPath,
    ).projectPath;
    if (!Array.isArray(input.elements)) {
      throw new Error("Project clipboard elements must be an array.");
    }
    await writeProjectElementsToClipboard({
      projectPath: input.projectPath,
      elements: input.elements,
      readProjectAssetPayloads: async (assetInput) =>
        (
          await readProjectAssetPayloads(assetInput)
        ).filter((asset): asset is NonNullable<typeof asset> => asset !== null),
      writeClipboard: systemClipboard.writeProject,
    });
  });
  registerDesktopSettingsIpc(
    requireShellOrProjectRendererSender,
    () => localeSettingsController,
    () => canvasInteractionSettingsController,
  );
};

const hasActiveReadyProject = () => {
  const state = projectViewRegistry?.snapshot();
  return Boolean(
    state?.activeProjectPath &&
      state.projects.some(
        (project) =>
          project.projectPath === state.activeProjectPath &&
          project.status === "ready",
      ),
  );
};

let generationEnabled = false;
const updateGenerationMenu = (enabled: boolean) => {
  if (generationEnabled !== enabled) {
    generationEnabled = enabled;
    Menu.setApplicationMenu(buildMenu());
  }
};

const buildMenu = () =>
  Menu.buildFromTemplate(
    createAppMenuTemplate(
      sendMenuAction,
      currentRecentProjects,
      DESKTOP_APP_VERSION,
      {
        platform: process.platform,
        locale: DESKTOP_LANG_CODE,
        projectActionsEnabled: hasActiveReadyProject(),
        generationEnabled,
      },
    ),
  );

const loadProjectRenderer = async (
  targetWebContents: WebContents,
  projectPath: string,
) => {
  if (rendererUrl) {
    await targetWebContents.loadURL(
      buildDesktopProjectRendererUrl(rendererUrl, projectPath),
    );
    return;
  }
  await targetWebContents.loadFile(
    path.join(__dirname, "..", "dist", "index.html"),
    {
      query: {
        desktopMode: "project",
        projectPath,
      },
    },
  );
};

const createProjectViewRegistryForWindow = (targetWindow: BrowserWindow) =>
  createProjectViewRegistry({
    createView: (descriptor) => {
      const view = new WebContentsView({
        webPreferences: {
          sandbox: true,
          plugins: true,
          backgroundThrottling: false,
          contextIsolation: true,
          nodeIntegration: false,
          partition: createProjectRendererPartition(descriptor.projectId),
          preload: path.join(__dirname, "preload.js"),
        },
      });
      // On macOS a WebContentsView intercepts clicks meant for its own
      // children. Keep the project and interactive pages as sibling views.
      const projectLayer = new View();
      projectLayer.addChildView(view);
      let settingsOpen = false;
      const setProjectBounds = (bounds: Electron.Rectangle) => {
        const layer = projectLayerBounds(bounds, settingsOpen);
        projectLayer.setBounds(layer);
        view.setBounds({ ...layer, x: 0, y: 0 });
      };
      registerPresentationParent(view.webContents, projectLayer);
      const projectWebContents = view.webContents;
      const projectWebContentsId = projectWebContents.id;
      if (process.platform === "darwin") {
        trackProjectTitlebar(projectLayer, projectWebContents);
      }
      // Only this project's main frame may expand its layer. A reload also
      // discards the React modal, even if its cleanup never ran.
      const showSettings = (open: boolean) => {
        if (settingsOpen === open || targetWindow.isDestroyed()) return;
        settingsOpen = open;
        setProjectBounds(getProjectViewBounds(targetWindow));
      };
      projectWebContents.ipc.on(
        IPC_CHANNELS.projectSettingsVisibility,
        (event, open: unknown) => {
          if (
            event.senderFrame === projectWebContents.mainFrame &&
            typeof open === "boolean"
          ) {
            showSettings(open);
          }
        },
      );
      const projectRendererLifecycle = createProjectRendererLifecycle({
        webContentsId: projectWebContentsId,
        releaseSessions: releaseProjectRendererRoomSessions,
        markCrashed: (webContentsId) => {
          projectViewRegistry?.markCrashed(webContentsId);
        },
      });
      guardDesktopNavigation(projectWebContents);
      configureProjectRendererPermissions(projectWebContents);
      void watchPresentationFiles(
        projectWebContents,
        descriptor.projectPath,
      ).catch((error) => console.warn("HTML 目录监听失败", error));
      bindPresentationKeyboard(projectWebContents);
      bindPresentationDiagnostics(projectWebContents);
      const leavePresentation = () => {
        if (setPresentationFullscreen(targetWindow, projectWebContents, false)) {
          projectViewRegistry?.setBounds(getProjectViewBounds(targetWindow));
        }
      };
      const releaseOverlays = () => {
        showSettings(false);
        leavePresentation();
      };
      // The old document's cleanup may not run on reload or crash. Release both
      // full-width overlays before revealing the next project's top bar.
      projectWebContents.on("did-navigate", () => {
        projectRendererLifecycle.release();
      });
      onDocumentReset(projectWebContents, releaseOverlays);
      registerDesktopEditShortcuts(projectWebContents);
      projectLayer.setVisible(false);
      setProjectBounds(getProjectViewBounds(targetWindow));
      view.setBackgroundColor(getSurfaceBackgroundColor());

      let readyToReveal = false;
      let wantsVisible = false;
      let wantsFocus = false;
      let revealFallbackTimer: ReturnType<typeof setTimeout> | null = null;
      const clearRevealFallbackTimer = () => {
        if (revealFallbackTimer) {
          clearTimeout(revealFallbackTimer);
          revealFallbackTimer = null;
        }
      };
      const revealIfWanted = () => {
        if (readyToReveal) {
          return;
        }
        readyToReveal = true;
        clearRevealFallbackTimer();
        pendingProjectViewRevealByWebContentsId.delete(projectWebContentsId);
        if (
          !wantsVisible ||
          targetWindow.isDestroyed() ||
          projectWebContents.isDestroyed()
        ) {
          return;
        }
        projectLayer.setVisible(true);
        if (wantsFocus) {
          wantsFocus = false;
          projectWebContents.focus();
        }
      };
      const scheduleRevealFallback = (delayMs: number) => {
        if (readyToReveal) {
          return;
        }
        clearRevealFallbackTimer();
        revealFallbackTimer = setTimeout(revealIfWanted, delayMs);
      };
      pendingProjectViewRevealByWebContentsId.set(projectWebContentsId, () => {
        scheduleRevealFallback(48);
      });
      projectViewBackgroundColorUpdaterByWebContentsId.set(
        projectWebContentsId,
        (theme) => {
          if (!projectWebContents.isDestroyed()) {
            view.setBackgroundColor(getSurfaceBackgroundColor(theme));
          }
        },
      );

      const resetZoom = () => {
        if (projectWebContents.isDestroyed()) {
          return;
        }
        projectWebContents.setZoomFactor(1);
        void projectWebContents
          .setVisualZoomLevelLimits(1, 1)
          .catch(() => undefined);
      };
      resetZoom();
      projectWebContents.on("zoom-changed", (event) => {
        event.preventDefault();
        resetZoom();
      });
      projectWebContents.on("did-finish-load", () => {
        resetZoom();
        if (!readyToReveal) {
          scheduleRevealFallback(320);
        }
      });
      projectWebContents.on(
        "console-message",
        (_event, level, message, line, sourceId) => {
          console.log(
            `[project-renderer:${descriptor.projectPath}:${level}] ${message}${
              sourceId ? ` (${sourceId}:${line})` : ""
            }`,
          );
        },
      );
      projectWebContents.on("render-process-gone", (_event, details) => {
        console.error("[project-renderer:gone]", {
          projectPath: descriptor.projectPath,
          details,
        });
        projectRendererLifecycle.markUnavailable();
      });
      projectWebContents.on("unresponsive", () => {
        console.error("[project-renderer:unresponsive]", {
          projectPath: descriptor.projectPath,
        });
      });
      projectWebContents.on(
        "did-fail-load",
        (_event, errorCode, errorDescription, validatedURL) => {
          console.error("[project-renderer:load-failed]", {
            projectPath: descriptor.projectPath,
            errorCode,
            errorDescription,
            validatedURL,
          });
          revealIfWanted();
        },
      );
      projectWebContents.once("destroyed", () => {
        clearRevealFallbackTimer();
        pendingProjectViewRevealByWebContentsId.delete(projectWebContentsId);
        projectViewBackgroundColorUpdaterByWebContentsId.delete(
          projectWebContentsId,
        );
        projectRendererLifecycle.release();
      });
      void loadProjectRenderer(
        projectWebContents,
        descriptor.projectPath,
      ).catch((error) => {
        console.error("[project-renderer:load-error]", {
          projectPath: descriptor.projectPath,
          error,
        });
        projectRendererLifecycle.markUnavailable();
      });

      const handleLifecycle = createProjectViewHandleLifecycle({
        isHostDestroyed: () => targetWindow.isDestroyed(),
        isContentsDestroyed: () => projectWebContents.isDestroyed(),
        attachView: () => {
          targetWindow.contentView.addChildView(projectLayer);
        },
        detachView: () => {
          leavePresentation();
          targetWindow.contentView.removeChildView(projectLayer);
        },
        setVisible: (visible) => {
          wantsVisible = visible;
          if (!visible) {
            wantsFocus = false;
            projectLayer.setVisible(false);
            return;
          }
          if (readyToReveal) {
            projectLayer.setVisible(true);
            return;
          }
          if (!revealFallbackTimer) {
            scheduleRevealFallback(1200);
          }
        },
        focusContents: () => {
          if (readyToReveal) {
            projectWebContents.focus();
            return;
          }
          wantsFocus = true;
        },
        setBounds: (bounds) => {
          setProjectBounds(bounds);
        },
        closeContents: () => {
          projectRendererLifecycle.release();
          projectWebContents.close({ waitForBeforeUnload: false });
        },
      });

      return {
        projectPath: descriptor.projectPath,
        webContentsId: projectWebContentsId,
        ...handleLifecycle,
      };
    },
    onChange: publishProjectViewsState,
  });

const createWindow = async () => {
  allowWindowClose = false;
  rendererReady = false;
  pendingRendererMenuEvents.length = 0;
  mainWindow = new BrowserWindow({
    show: !isPackagedSmoke,
    width: 1600,
    height: 1000,
    minWidth: 1180,
    minHeight: 760,
    backgroundColor: getSurfaceBackgroundColor(),
    title: desktopWindowTitle,
    ...(process.platform === "darwin"
      ? {
          titleBarStyle: "hiddenInset" as const,
          trafficLightPosition: { x: 16, y: 16 },
        }
      : {}),
    webPreferences: {
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      preload: path.join(__dirname, "preload.js"),
    },
  });
  projectViewRegistry = createProjectViewRegistryForWindow(mainWindow);
  projectRoomSenderBindings = createProjectRoomSenderBindings({
    requireProjectSender: (senderId, projectPath) =>
      getProjectViewRegistry().requireSenderProject(senderId, projectPath),
  });
  guardDesktopNavigation(mainWindow.webContents);
  configureRendererPermissions(mainWindow);
  registerDesktopEditShortcuts(mainWindow.webContents);
  disableRendererPageZoom(mainWindow);
  mainWindow.on("resize", () => {
    if (!mainWindow || mainWindow.isDestroyed()) {
      return;
    }
    cancelNavigationBoundsAnimation();
    projectViewRegistry?.setBounds(getProjectViewBounds(mainWindow));
  });
  mainWindow.on("page-title-updated", (event) => {
    event.preventDefault();
    mainWindow?.setTitle(desktopWindowTitle);
  });

  mainWindow.on("close", (event) => {
    const targetWindow = mainWindow;
    if (!targetWindow || allowWindowClose) {
      return;
    }

    event.preventDefault();
    void closeWindowAfterProjectRoomFlush(targetWindow);
  });

  mainWindow.on("closed", () => {
    projectViewRegistry?.closeAll();
    projectViewRegistry = null;
    projectRoomSenderBindings = null;
    mainWindow = null;
    rendererReady = false;
    void setCurrentProject(null);
  });

  Menu.setApplicationMenu(buildMenu());

  mainWindow.webContents.on(
    "console-message",
    (_event, level, message, line, sourceId) => {
      console.log(
        `[renderer:${level}] ${message}${
          sourceId ? ` (${sourceId}:${line})` : ""
        }`,
      );
    },
  );
  mainWindow.webContents.on("did-start-loading", () => {
    rendererReady = false;
  });
  const shellWindow = mainWindow;
  shellWindow.webContents.once("did-finish-load", async () => {
    if (!isPackagedSmoke) {
      return;
    }
    try {
      if (shellWindow.isVisible()) {
        throw new Error("Packaged smoke window must stay hidden.");
      }
      await shellWindow.webContents.executeJavaScript(
        "Promise.all([window.imageBoardDesktop.loadRecentProjects(), window.imageBoardDesktop.loadCanvasInteractionSettings()]).then(() => true)",
      );
      console.log(PACKAGED_SMOKE_READY_SIGNAL);
      allowWindowClose = true;
      app.quit();
    } catch (error) {
      console.error("[corestudio:smoke-failed]", error);
      app.exit(1);
    }
  });
  mainWindow.webContents.on("render-process-gone", (_event, details) => {
    console.error("[renderer:gone]", details);
  });
  mainWindow.webContents.on(
    "did-fail-load",
    (_event, errorCode, errorDescription, validatedURL) => {
      console.error("[renderer:load-failed]", {
        errorCode,
        errorDescription,
        validatedURL,
      });
    },
  );
  mainWindow.webContents.on("preload-error", (_event, preloadPath, error) => {
    console.error("[renderer:preload-error]", {
      preloadPath,
      error,
    });
  });

  if (rendererUrl) {
    await mainWindow.loadURL(buildDesktopShellRendererUrl(rendererUrl));
    if (shouldOpenDevTools()) {
      mainWindow.webContents.openDevTools({ mode: "detach" });
    }
  } else {
    await mainWindow.loadFile(
      path.join(__dirname, "..", "dist", "index.html"),
      {
        query: {
          desktopMode: "shell",
        },
      },
    );
  }
};

const importImagesFromDisk = async () => {
  const result = await dialog.showOpenDialog({
    properties: ["openFile", "multiSelections"],
    filters: [
      {
        name: "Images",
        extensions: [...IMAGE_FILE_EXTENSIONS],
      },
    ],
  });

  if (result.canceled) {
    return [];
  }

  return Promise.all(
    result.filePaths.map(async (filePath) => {
      const fileBuffer = await fs.readFile(filePath);
      const extension = path.extname(filePath).toLowerCase();
      const mimeType =
        IMAGE_MIME_TYPE_BY_EXTENSION[
          extension.slice(1) as keyof typeof IMAGE_MIME_TYPE_BY_EXTENSION
        ];
      if (!mimeType) {
        throw new Error(`Unsupported image file type: ${extension}`);
      }
      const size = await intakeDecoder.decode(fileBuffer, mimeType);

      return {
        fileName: path.basename(filePath),
        fileId: randomUUID(),
        mimeType,
        dataBase64: fileBuffer.toString("base64"),
        width: size.width,
        height: size.height,
        createdAt: new Date().toISOString(),
      };
    }),
  );
};

const systemClipboard = createSystemClipboard({
  clipboard,
  createItem: (data) => new ClipboardItem(data),
  decodeDataUrl: (dataUrl) => nativeImage.createFromDataURL(dataUrl),
  decodeBuffer: (buffer) => nativeImage.createFromBuffer(buffer),
});
const readClipboardImageFromSystem = systemClipboard.readImage;

if (hasSingleInstanceLock) {
  app.whenReady().then(async () => {
    await writeDesktopStartupIdentity(desktopStartupIdentity);
    console.log(
      `[corestudio:runtime-identity] ${JSON.stringify(desktopStartupIdentity)}`,
    );
    localeSettingsController = createLocaleSettingsController({
      store: createLocaleSettingsStore({
        settingsPath: path.join(
          app.getPath("userData"),
          "locale-settings.json",
        ),
        getSystemLocales: () => app.getPreferredSystemLanguages(),
      }),
      onSettingsChanged: (settings) => {
        setActiveDesktopLocale(settings.locale);
        forEachDesktopRenderer((target) => {
          target.send(IPC_CHANNELS.localeSettingsChanged, settings);
        });
        if (mainWindow && !mainWindow.isDestroyed()) {
          Menu.setApplicationMenu(buildMenu());
        }
      },
    });
    await localeSettingsController.initialize();
    canvasInteractionSettingsController =
      createCanvasInteractionSettingsController({
        store: createCanvasInteractionSettingsStore({
          settingsPath: path.join(
            app.getPath("userData"),
            "canvas-interaction-settings.json",
          ),
        }),
        onSettingsChanged: publishCanvasInteractionSettings,
      });
    await canvasInteractionSettingsController.initialize();
    appUpdateService = createAppUpdateService({
      currentVersion: DESKTOP_APP_VERSION,
      currentSystemVersion: process.getSystemVersion(),
      statePath: path.join(app.getPath("userData"), "app-update-state.json"),
      onAvailabilityChanged: publishAppUpdateAvailability,
    });
    await appUpdateService.initialize();
    modelCatalogService = createModelCatalogService({
      appVersion: DESKTOP_APP_VERSION,
      cacheDirectory: path.join(app.getPath("userData"), "model-catalog"),
    });
    const modelCatalog = await modelCatalogService.initialize();
    if (modelCatalog.catalog) {
      await migrateProviderDefaultModels(modelCatalog.catalog.modelAliases);
    }
    stableBoardActorResumeTokenService =
      createStableBoardActorResumeTokenService({
        secret: await loadOrCreateStableBoardActorTokenSecret(
          path.join(app.getPath("userData"), "stable-board-actor-token-secret"),
        ),
      });
    agentAccessEnabled = (
      await loadAgentAccessSettings({
        defaultEnabled: shouldDefaultAgentAccessEnabled(desktopRuntime.mode),
      })
    ).enabled;
    currentRecentProjects = await loadRecentProjects();
    await removeAgentSessionDescriptor(agentSessionPath).catch((error) => {
      console.error("[agent:session-cleanup-failed]", error);
    });
    registerIpcHandlers();
    await createWindow();
    if (process.env.CORESTUDIO_SMOKE_TEST !== "1") {
      void appUpdateService.checkAutomaticallyIfNeeded();
    }
    if (agentAccessEnabled) {
      await startLocalBridge().catch((error) => {
        console.error("[agent:bridge-startup-failed]", error);
      });
    }

    app.on("activate", async () => {
      if (process.env.CORESTUDIO_SMOKE_TEST !== "1") {
        void appUpdateService?.checkAutomaticallyIfNeeded();
      }
      if (BrowserWindow.getAllWindows().length === 0) {
        await createWindow();
        if (agentAccessEnabled) {
          await startLocalBridge().catch((error) => {
            console.error("[agent:bridge-startup-failed]", error);
          });
        }
      }
    });
  });
}

app.on("before-quit", () => {
  quitState.markQuitRequested();
});

app.on("will-quit", (event) => {
  if (localBridgeCleanupFinished) {
    return;
  }

  event.preventDefault();
  if (localBridgeCleanupStarted) {
    return;
  }

  void stopLocalBridge({ final: true })
    .then(() => agentReferenceImages.dispose())
    .then(() =>
      removeDesktopStartupIdentity(desktopIdentityPath, process.pid).catch(
        (error) => {
          console.error("[desktop:identity-cleanup-failed]", error);
        },
      ),
    )
    .finally(() => {
      localBridgeCleanupFinished = true;
      app.quit();
    });
});

app.on("window-all-closed", () => {
  if (quitState.shouldQuitWhenAllWindowsClosed(process.platform)) {
    app.quit();
  }
});
