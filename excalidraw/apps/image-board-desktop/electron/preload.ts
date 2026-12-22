import { contextBridge, ipcRenderer, webUtils } from "electron";

import {
  IPC_CHANNELS,
  type DesktopBridgeApi,
  type DesktopProjectRoomFlushRequest,
  type DesktopCurrentProject,
  type DesktopMenuEvent,
} from "../src/shared/desktopBridgeTypes";
import type { DesktopProjectRoomEventEnvelope } from "../src/shared/projectRoomProtocol";
import { isAgentErrorCode } from "../src/shared/agentBridgeTypes";
import { installNativeEditContextReporter } from "../src/shared/nativeEditContextReporter";

import type {
  AgentRendererCommandRequest,
  AgentRendererCommandResponse,
} from "../src/shared/agentBridgeTypes";

const getAgentErrorCode = (error: unknown) =>
  error &&
  typeof error === "object" &&
  "code" in error &&
  isAgentErrorCode(error.code)
    ? error.code
    : undefined;

const getAgentErrorDetails = (error: unknown) =>
  error && typeof error === "object" && "details" in error
    ? error.details
    : undefined;

if (process.platform === "darwin") {
  ipcRenderer.on(IPC_CHANNELS.projectViewLeft, (_event, left: number) => {
    document.documentElement.style.setProperty(
      "--desktop-project-view-left",
      `${left}px`,
    );
  });
}

const markHiddenDesktopTitlebar = () => {
  if (process.platform !== "darwin") {
    return;
  }
  const routeMode = new URL(window.location.href).searchParams.get(
    "desktopMode",
  );
  if (routeMode === "project") {
    document.documentElement.classList.add(
      "image-board-desktop-project-renderer",
    );
    return;
  }
  document.documentElement.classList.add("image-board-desktop-titlebar-hidden");
};

if (document.readyState === "loading") {
  window.addEventListener("DOMContentLoaded", markHiddenDesktopTitlebar, {
    once: true,
  });
} else {
  markHiddenDesktopTitlebar();
}

type PresentationListener = Parameters<NonNullable<DesktopBridgeApi["onHtmlPresentationEvent"]>>[0];
const presentationListeners = new Set<PresentationListener>();
ipcRenderer.on(IPC_CHANNELS.htmlPresentationEvent, (_event, data: Parameters<PresentationListener>[0]) => {
  for (const listener of presentationListeners) listener(data);
});

const desktopBridge: DesktopBridgeApi = {
  createProject: () => ipcRenderer.invoke(IPC_CHANNELS.createProject),
  openProject: () => ipcRenderer.invoke(IPC_CHANNELS.openProject),
  resolveProjectStorage: (input) =>
    ipcRenderer.invoke(IPC_CHANNELS.resolveProjectStorage, input),
  openRecentProject: (projectPath) =>
    ipcRenderer.invoke(IPC_CHANNELS.openRecentProject, projectPath),
  loadRecentProjects: () => ipcRenderer.invoke(IPC_CHANNELS.loadRecentProjects),
  removeRecentProject: (projectPath) =>
    ipcRenderer.invoke(IPC_CHANNELS.removeRecentProject, projectPath),
  readProjectAssetPayloads: (input) =>
    ipcRenderer.invoke(IPC_CHANNELS.readProjectAssetPayloads, input),
  confirmProjectImage: (input) =>
    ipcRenderer.invoke(IPC_CHANNELS.confirmProjectImage, input),
  inspectProjectHealth: (input) =>
    ipcRenderer.invoke(IPC_CHANNELS.inspectProjectHealth, input),
  rebuildProjectThumbnails: (input) =>
    ipcRenderer.invoke(IPC_CHANNELS.rebuildProjectThumbnails, input),
  cleanProjectCache: (input) =>
    ipcRenderer.invoke(IPC_CHANNELS.cleanProjectCache, input),
  persistImageAssets: (input) =>
    ipcRenderer.invoke(IPC_CHANNELS.persistImageAssets, input),
  updateImageRecordMetadata: (input) =>
    ipcRenderer.invoke(IPC_CHANNELS.updateImageRecordMetadata, input),
  beginImageWriteback: (input) =>
    ipcRenderer.invoke(IPC_CHANNELS.beginImageWriteback, input),
  commitImageWriteback: (input) =>
    ipcRenderer.invoke(IPC_CHANNELS.commitImageWriteback, input),
  rollbackImageWriteback: (input) =>
    ipcRenderer.invoke(IPC_CHANNELS.rollbackImageWriteback, input),
  onPresentationPointer: (listener) => {
    const handler = (_event: unknown, point: Parameters<typeof listener>[0]) =>
      listener(point);
    ipcRenderer.on(IPC_CHANNELS.presentationPointer, handler);
    return () => ipcRenderer.off(IPC_CHANNELS.presentationPointer, handler);
  },
  onPresentationTitlebar: (listener) => {
    const handler = (_event: unknown, visible: boolean) => listener(visible);
    ipcRenderer.on(IPC_CHANNELS.presentationTitlebar, handler);
    return () => ipcRenderer.off(IPC_CHANNELS.presentationTitlebar, handler);
  },
  setPresentationFullscreen: (enabled, exitTo) =>
    ipcRenderer.invoke(IPC_CHANNELS.setPresentationFullscreen, enabled, exitTo),
  copyDroppedImage: async (projectPath, file) => {
    const sourcePath = webUtils.getPathForFile(file);
    return sourcePath
      ? ipcRenderer.invoke(IPC_CHANNELS.copyDroppedImage, {
          projectPath,
          sourcePath,
        })
      : null;
  },
  linkedDirectories: (project, action, folder) => {
    let selected = folder ? webUtils.getPathForFile(folder) : undefined;
    if (folder?.webkitRelativePath && selected) {
      const relative = folder.webkitRelativePath.split("/").slice(1).join("/");
      const absolute = selected.replace(/\\/g, "/");
      if (!relative || !absolute.endsWith("/" + relative))
        throw new Error("请选择文件夹");
      selected = absolute.slice(0, -(relative.length + 1));
    }
    return ipcRenderer.invoke(
      IPC_CHANNELS.linkedDirectories,
      project,
      action,
      selected,
    );
  },
  onLinkedChanges: (listener) => {
    const handle = (
      _event: Electron.IpcRendererEvent,
      ...args: Parameters<typeof listener>
    ) => listener(...args);
    ipcRenderer.on(IPC_CHANNELS.linkedChanges, handle);
    return () => {
      ipcRenderer.removeListener(IPC_CHANNELS.linkedChanges, handle);
    };
  },
  linkedPreview: (project, id, original) =>
    ipcRenderer.invoke(IPC_CHANNELS.linkedPreview, project, id, original),
  collectLinkedFile: (project, id) =>
    ipcRenderer.invoke(IPC_CHANNELS.collectLinkedFile, project, id),
  importDocument: (projectPath, file) =>
    ipcRenderer.invoke(
      IPC_CHANNELS.importDocument,
      projectPath,
      webUtils.getPathForFile(file),
    ),
  accessDocument: (projectPath, asset, action) =>
    ipcRenderer.invoke(IPC_CHANNELS.accessDocument, projectPath, asset, action),
  saveMarkdown: (projectPath, asset, before, source) =>
    ipcRenderer.invoke(
      IPC_CHANNELS.saveMarkdown,
      projectPath,
      asset,
      before,
      source,
    ),
  listHtmlPresentations: (projectPath) =>
    ipcRenderer.invoke(IPC_CHANNELS.listHtmlPresentations, projectPath),
  presentationCover: (project, asset, discard) =>
    ipcRenderer.invoke(IPC_CHANNELS.presentationCover, project, asset, discard),
  presentationSurface: (project, url, action) =>
    ipcRenderer.invoke(IPC_CHANNELS.presentationSurface, project, url, action),
  presentationSource: (project, asset, action) =>
    ipcRenderer.invoke(IPC_CHANNELS.presentationSource, project, asset, action),
  importPresentationDirectory: (projectPath, folder) =>
    ipcRenderer.invoke(
      IPC_CHANNELS.importPresentationDirectory,
      projectPath,
      webUtils.getPathForFile(folder),
    ),
  importHtmlPresentation: (projectPath, file) =>
    ipcRenderer.invoke(IPC_CHANNELS.importHtmlPresentation, {
      projectPath,
      sourcePath: webUtils.getPathForFile(file),
    }),
  htmlPresentationAccess: (projectPath, asset, change, file) => {
    let folder: string | undefined;
    if (file) {
      const relative = file.webkitRelativePath.split("/").slice(1).join("/");
      const absolute = webUtils.getPathForFile(file).replace(/\\/g, "/");
      if (!relative || !absolute.endsWith("/" + relative))
        throw new Error("请选择配套文件夹");
      folder = absolute.slice(0, -(relative.length + 1));
    }
    return ipcRenderer.invoke(IPC_CHANNELS.htmlPresentationAccess, {
      projectPath,
      asset,
      change,
      folder,
    });
  },
  onHtmlPresentationEvent: (listener) => {
    presentationListeners.add(listener);
    return () => {
      presentationListeners.delete(listener);
    };
  },
  openHtmlPresentation: (input) =>
    ipcRenderer.invoke(IPC_CHANNELS.openHtmlPresentation, input),
  importImages: () => ipcRenderer.invoke(IPC_CHANNELS.importImages),
  revealProjectInFinder: (projectPath) =>
    ipcRenderer.invoke(IPC_CHANNELS.revealProjectInFinder, projectPath),
  getStableAgentBoardUrl: (projectPath) =>
    ipcRenderer.invoke(IPC_CHANNELS.getStableAgentBoardUrl, projectPath),
  loadAppInfo: () => ipcRenderer.invoke(IPC_CHANNELS.loadAppInfo),
  loadAppUpdateAvailability: () =>
    ipcRenderer.invoke(IPC_CHANNELS.loadAppUpdateAvailability),
  checkForAppUpdates: () => ipcRenderer.invoke(IPC_CHANNELS.checkForAppUpdates),
  onAppUpdateAvailabilityChanged: (listener) => {
    const handler = (
      _event: unknown,
      availability: Parameters<typeof listener>[0],
    ) => listener(availability);
    ipcRenderer.on(IPC_CHANNELS.appUpdateAvailabilityChanged, handler);
    return () => {
      ipcRenderer.removeListener(
        IPC_CHANNELS.appUpdateAvailabilityChanged,
        handler,
      );
    };
  },
  openExternal: (url) => ipcRenderer.invoke(IPC_CHANNELS.openExternal, url),
  inspectAgentIntegration: () =>
    ipcRenderer.invoke(IPC_CHANNELS.inspectAgentIntegration),
  installAgentIntegration: () =>
    ipcRenderer.invoke(IPC_CHANNELS.installAgentIntegration),
  removeAgentIntegration: () =>
    ipcRenderer.invoke(IPC_CHANNELS.removeAgentIntegration),
  loadProviderSettings: () =>
    ipcRenderer.invoke(IPC_CHANNELS.loadProviderSettings),
  saveProviderSettings: (input) =>
    ipcRenderer.invoke(IPC_CHANNELS.saveProviderSettings, input),
  saveProjectGenerationModelSelection: (input) =>
    ipcRenderer.invoke(IPC_CHANNELS.saveProjectGenerationModelSelection, input),
  deleteProviderSettings: (input) =>
    ipcRenderer.invoke(IPC_CHANNELS.deleteProviderSettings, input),
  onGenerationEnabledChanged: (listener) => {
    const handler = (_event: unknown, enabled: boolean) => listener(enabled);
    ipcRenderer.on(IPC_CHANNELS.generationEnabledChanged, handler);
    return () =>
      ipcRenderer.removeListener(
        IPC_CHANNELS.generationEnabledChanged,
        handler,
      );
  },
  setGenerateComposerVisible: (visible) =>
    ipcRenderer.invoke(IPC_CHANNELS.setGenerateComposerVisible, visible),
  refreshModelCatalog: () =>
    ipcRenderer.invoke(IPC_CHANNELS.refreshModelCatalog),
  generateImages: (input) =>
    ipcRenderer.invoke(IPC_CHANNELS.generateImages, input),
  cancelGenerateImages: (generationJobId) =>
    ipcRenderer.invoke(IPC_CHANNELS.cancelGenerateImages, generationJobId),
  readClipboardImage: () => ipcRenderer.invoke(IPC_CHANNELS.readClipboardImage),
  saveProjectImageExport: (input) =>
    ipcRenderer.invoke(IPC_CHANNELS.saveProjectImageExport, input),
  writeProjectClipboard: (input) =>
    ipcRenderer.invoke(IPC_CHANNELS.writeProjectClipboard, input),
  loadLocaleSettings: () => ipcRenderer.invoke(IPC_CHANNELS.loadLocaleSettings),
  saveLocalePreference: (preference) =>
    ipcRenderer.invoke(IPC_CHANNELS.saveLocalePreference, preference),
  onLocaleSettingsChanged: (listener) => {
    const handler = (
      _event: unknown,
      settings: Parameters<typeof listener>[0],
    ) => listener(settings);
    ipcRenderer.on(IPC_CHANNELS.localeSettingsChanged, handler);
    return () => {
      ipcRenderer.removeListener(IPC_CHANNELS.localeSettingsChanged, handler);
    };
  },
  loadCanvasInteractionSettings: () =>
    ipcRenderer.invoke(IPC_CHANNELS.loadCanvasInteractionSettings),
  saveNavigationCollapsed: (collapsed) =>
    ipcRenderer.invoke(IPC_CHANNELS.saveNavigationCollapsed, collapsed),
  openAppSettings: () => ipcRenderer.invoke(IPC_CHANNELS.openAppSettings),
  setProjectSettingsVisible: (open) =>
    ipcRenderer.send(IPC_CHANNELS.projectSettingsVisibility, open),
  saveTrackpadZoomSpeed: (speed) =>
    ipcRenderer.invoke(IPC_CHANNELS.saveTrackpadZoomSpeed, speed),
  saveCanvasPreferences: (preferences) =>
    ipcRenderer.invoke(IPC_CHANNELS.saveCanvasPreferences, preferences),
  onCanvasInteractionSettingsChanged: (listener) => {
    const handler = (
      _event: unknown,
      settings: Parameters<typeof listener>[0],
    ) => listener(settings);
    ipcRenderer.on(IPC_CHANNELS.canvasInteractionSettingsChanged, handler);
    return () => {
      ipcRenderer.removeListener(
        IPC_CHANNELS.canvasInteractionSettingsChanged,
        handler,
      );
    };
  },
  onMenuAction: (listener) => {
    const handler = (_event: unknown, menuEvent: DesktopMenuEvent) => {
      listener(menuEvent);
    };
    ipcRenderer.on(IPC_CHANNELS.menuAction, handler);
    return () => {
      ipcRenderer.removeListener(IPC_CHANNELS.menuAction, handler);
    };
  },
  notifyRendererReady: () => {
    ipcRenderer.send(IPC_CHANNELS.rendererReady);
  },
  notifyProjectStateChanged: (currentProject: DesktopCurrentProject | null) => {
    ipcRenderer.send(IPC_CHANNELS.projectStateChanged, {
      currentProject,
    });
  },
  getAgentBridgeStatus: () =>
    ipcRenderer.invoke(IPC_CHANNELS.getAgentBridgeStatus),
  setAgentBridgeEnabled: (enabled) =>
    ipcRenderer.invoke(IPC_CHANNELS.setAgentBridgeEnabled, enabled),
  getAgentIntegrationSettings: () =>
    ipcRenderer.invoke(IPC_CHANNELS.getAgentIntegrationSettings),
  setAgentImageGenerationEnabled: (enabled) =>
    ipcRenderer.invoke(IPC_CHANNELS.setAgentImageGenerationEnabled, enabled),
  joinProjectRoom: (input) =>
    ipcRenderer.invoke(IPC_CHANNELS.projectRoomJoin, input),
  resyncProjectRoom: (sessionId) =>
    ipcRenderer.invoke(IPC_CHANNELS.projectRoomResync, sessionId),
  submitProjectRoomOperation: (input) =>
    ipcRenderer.invoke(IPC_CHANNELS.projectRoomOperation, input),
  flushProjectRoomPersistence: (sessionId) =>
    ipcRenderer.invoke(IPC_CHANNELS.projectRoomFlushPersistence, sessionId),
  leaveProjectRoom: (sessionId) =>
    ipcRenderer.invoke(IPC_CHANNELS.projectRoomLeave, sessionId),
  getProjectRoomCloseState: (input) =>
    ipcRenderer.invoke(IPC_CHANNELS.projectRoomCloseState, input),
  closeProjectRoom: (input) =>
    ipcRenderer.invoke(IPC_CHANNELS.projectRoomClose, input),
  onProjectRoomEvent: (listener) => {
    const handler = (
      _event: unknown,
      envelope: DesktopProjectRoomEventEnvelope,
    ) => {
      listener(envelope.sessionId, envelope.event);
    };
    ipcRenderer.on(IPC_CHANNELS.projectRoomEvent, handler);
    return () => {
      ipcRenderer.removeListener(IPC_CHANNELS.projectRoomEvent, handler);
    };
  },
  loadProjectViewsState: () =>
    ipcRenderer.invoke(IPC_CHANNELS.loadProjectViewsState),
  endAgentConnection: (actorId) =>
    ipcRenderer.invoke(IPC_CHANNELS.endAgentConnection, actorId),
  loadAgentActiveProjects: () =>
    ipcRenderer.invoke(IPC_CHANNELS.loadAgentActiveProjects),
  openProjectView: (projectPath, options) =>
    ipcRenderer.invoke(IPC_CHANNELS.openProjectView, projectPath, options),
  activateProjectView: (projectPath) =>
    ipcRenderer.invoke(IPC_CHANNELS.activateProjectView, projectPath),
  closeProjectView: (projectPath) =>
    ipcRenderer.invoke(IPC_CHANNELS.closeProjectView, projectPath),
  reorderProjectViews: (projectPaths) =>
    ipcRenderer.invoke(IPC_CHANNELS.reorderProjectViews, projectPaths),
  recoverProjectView: (projectPath) =>
    ipcRenderer.invoke(IPC_CHANNELS.recoverProjectView, projectPath),
  notifyProjectThemeChanged: (payload) => {
    ipcRenderer.send(IPC_CHANNELS.projectThemeChanged, payload);
  },
  onProjectViewsState: (listener) => {
    const handler = (
      _event: unknown,
      state: import("../src/shared/desktopBridgeTypes").DesktopProjectViewsState,
    ) => {
      listener(state);
    };
    ipcRenderer.on(IPC_CHANNELS.projectViewsState, handler);
    return () => {
      ipcRenderer.removeListener(IPC_CHANNELS.projectViewsState, handler);
    };
  },
  onAgentActiveProjectsChanged: (listener) => {
    const handler = (
      _event: unknown,
      projects: import("../src/shared/desktopBridgeTypes").DesktopAgentActiveProject[],
    ) => {
      listener(projects);
    };
    ipcRenderer.on(IPC_CHANNELS.agentActiveProjectsChanged, handler);
    return () => {
      ipcRenderer.removeListener(
        IPC_CHANNELS.agentActiveProjectsChanged,
        handler,
      );
    };
  },
  onFlushProjectRoomRequest: (listener) => {
    const handler = async (
      _event: unknown,
      request: DesktopProjectRoomFlushRequest,
    ) => {
      try {
        await listener();
        ipcRenderer.send(IPC_CHANNELS.flushProjectRoomResponse, {
          requestId: request.requestId,
          ok: true,
        });
      } catch (error) {
        ipcRenderer.send(IPC_CHANNELS.flushProjectRoomResponse, {
          requestId: request.requestId,
          ok: false,
          errorMessage:
            error instanceof Error ? error.message : String(error || ""),
        });
      }
    };
    ipcRenderer.on(IPC_CHANNELS.flushProjectRoomRequest, handler);
    return () => {
      ipcRenderer.removeListener(IPC_CHANNELS.flushProjectRoomRequest, handler);
    };
  },
  onAgentCommandRequest: (listener) => {
    const handler = async (
      _event: unknown,
      request: AgentRendererCommandRequest,
    ) => {
      try {
        const data = await listener(request);
        const response: AgentRendererCommandResponse = {
          requestId: request.requestId,
          ok: true,
          data,
        };
        ipcRenderer.send(IPC_CHANNELS.agentCommandResponse, response);
      } catch (error) {
        const response: AgentRendererCommandResponse = {
          requestId: request.requestId,
          ok: false,
          errorCode: getAgentErrorCode(error),
          errorMessage:
            error instanceof Error ? error.message : String(error || ""),
          errorDetails: getAgentErrorDetails(error),
        };
        ipcRenderer.send(IPC_CHANNELS.agentCommandResponse, response);
      }
    };
    ipcRenderer.on(IPC_CHANNELS.agentCommandRequest, handler);
    return () => {
      ipcRenderer.removeListener(IPC_CHANNELS.agentCommandRequest, handler);
    };
  },
};

installNativeEditContextReporter((nativeTextContext) => {
  ipcRenderer.send(IPC_CHANNELS.nativeEditContextChanged, nativeTextContext);
});
contextBridge.exposeInMainWorld("imageBoardDesktop", desktopBridge);
