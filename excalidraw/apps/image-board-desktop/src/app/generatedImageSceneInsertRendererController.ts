import { CaptureUpdateAction } from "@excalidraw/element";

import type { ExcalidrawElement } from "@excalidraw/element/types";
import type {
  AppState,
  ExcalidrawImperativeAPI,
} from "@excalidraw/excalidraw/types";

import type {
  DesktopProjectBundle,
  PersistedImageAssetInput,
} from "../shared/desktopBridgeTypes";
import type { ImageRecordMap } from "../shared/projectTypes";
import { buildExcalidrawBinaryFilesFromImageAssets } from "./canvasImageAssetState";
import { resolveGenerationCanvasReadiness } from "./generationCanvasReadiness";
import { buildGeneratedImageSceneUpdate } from "./generationSceneElements";
import {
  getGeneratedImagePreviousBatchBounds,
  measureBatchBounds,
  placeGeneratedImages,
  resolveGeneratedImagePlacementViewport,
  type GeneratedImagePlacementViewport,
  type SceneBounds,
} from "./project/imagePlacement";
import {
  getSceneOccupiedBounds,
  getViewportCenterFromAppState,
} from "./sceneGeometry";

export interface GeneratedImageSceneInsertOptions {
  anchorBounds?: SceneBounds;
  anchorPoint?: { x: number; y: number } | null;
  expectedProjectPath?: string;
  placementViewport?: GeneratedImagePlacementViewport | null;
  requireReady?: boolean;
  deferPersistence?: boolean;
}

export type GeneratedImageSceneInsertEditorApi = Pick<
  ExcalidrawImperativeAPI,
  | "getAppState"
  | "getSceneElementsIncludingDeleted"
  | "addFiles"
  | "updateScene"
  | "getFiles"
>;

export interface GeneratedImageSceneInsertRendererActionsInput {
  getEditorApi: () => GeneratedImageSceneInsertEditorApi | null | undefined;
  getActiveProject: () => DesktopProjectBundle | null | undefined;
  assertActiveProject: (expectedProjectPath?: string) => void;
  getPreviousBatchBounds: () => SceneBounds | null;
  setPreviousBatchBounds: (bounds: SceneBounds | null) => void;
  setActiveProject: (project: DesktopProjectBundle) => void;
  flushProjectRoom: (options?: { strict?: boolean }) => Promise<unknown>;
  getFallbackCreatedAt: () => number;
}

export const runGeneratedImageSceneInsertRendererAction = async ({
  assets,
  imageRecords,
  options = {},
  getEditorApi,
  getActiveProject,
  assertActiveProject,
  getPreviousBatchBounds,
  setPreviousBatchBounds,
  setActiveProject,
  flushProjectRoom,
  getFallbackCreatedAt,
}: GeneratedImageSceneInsertRendererActionsInput & {
  assets: readonly PersistedImageAssetInput[];
  imageRecords: ImageRecordMap;
  options?: GeneratedImageSceneInsertOptions;
}): Promise<void> => {
  assertActiveProject(options.expectedProjectPath);
  const initialReadiness = resolveGenerationCanvasReadiness({
    api: getEditorApi(),
    project: getActiveProject(),
    requireReady: options.requireReady,
  });
  if (initialReadiness.status === "skip") {
    return;
  }

  const { api } = initialReadiness;
  const appState = api.getAppState();
  const elements = api.getSceneElementsIncludingDeleted();
  const explicitPlacementViewport = options.placementViewport ?? null;
  const placementViewport = resolveGeneratedImagePlacementViewport({
    explicitViewport: explicitPlacementViewport,
    appViewport: {
      viewportCenter: getViewportCenterFromAppState(appState),
      viewportSize: {
        width: appState.width,
        height: appState.height,
      },
      zoomValue: appState.zoom.value,
    },
  });
  const anchorPoint = options.anchorPoint ?? null;
  const placements = placeGeneratedImages({
    images: assets.map((asset) => ({
      width: asset.width,
      height: asset.height,
    })),
    anchorPoint,
    anchorBounds: options.anchorBounds,
    viewportCenter: placementViewport.viewportCenter,
    viewportSize: placementViewport.viewportSize,
    zoomValue: placementViewport.zoomValue,
    previousBatchBounds: getGeneratedImagePreviousBatchBounds({
      anchorPoint,
      anchorBounds: options.anchorBounds,
      previousBatchBounds: getPreviousBatchBounds(),
    }),
    occupiedBounds: getSceneOccupiedBounds(elements),
  });

  const filesToAdd = buildExcalidrawBinaryFilesFromImageAssets({
    assets,
    fallbackCreatedAt: getFallbackCreatedAt(),
  });

  assertActiveProject(options.expectedProjectPath);
  const activeReadiness = resolveGenerationCanvasReadiness({
    api: getEditorApi(),
    project: getActiveProject(),
    requireReady: options.requireReady,
  });
  if (activeReadiness.status === "skip") {
    return;
  }

  const { api: activeApi, project: activeProject } = activeReadiness;
  activeApi.addFiles(filesToAdd);
  const sceneUpdate = buildGeneratedImageSceneUpdate({
    existingElements: activeApi.getSceneElementsIncludingDeleted(),
    appState: activeApi.getAppState(),
    assets,
    placements,
  });
  activeApi.updateScene({
    elements: sceneUpdate.elements,
    appState: {
      selectedElementIds: sceneUpdate.selectedElementIds,
    },
    captureUpdate: CaptureUpdateAction.IMMEDIATELY,
  });

  setPreviousBatchBounds(measureBatchBounds(placements));
  setActiveProject({
    ...activeProject,
    imageRecords,
  });
  if (!options.deferPersistence) {
    await flushProjectRoom({ strict: Boolean(options.requireReady) });
  }
};

export const createGeneratedImageSceneInsertRendererActions = (
  input: GeneratedImageSceneInsertRendererActionsInput,
) => ({
  insertAssets: (
    assets: readonly PersistedImageAssetInput[],
    imageRecords: ImageRecordMap,
    options?: GeneratedImageSceneInsertOptions,
  ) =>
    runGeneratedImageSceneInsertRendererAction({
      ...input,
      assets,
      imageRecords,
      options,
    }),
});
