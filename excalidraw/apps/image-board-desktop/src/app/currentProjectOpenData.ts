import type {
  AppState,
  BinaryFiles,
  ExcalidrawInitialDataState,
} from "@excalidraw/excalidraw/types";

import type {
  DesktopProjectBundle,
  ProjectAssetPayload,
} from "../shared/desktopBridgeTypes";
import type {
  ImageAssetRequestRendition,
  ProjectThumbnailReadMode,
} from "../shared/projectTypes";

import { collectAgentImageFileIds } from "./agent/agentCommandHandlers";
import { buildExcalidrawBinaryFilesFromProjectAssets } from "./canvasImageAssetState";
import { readInitialProjectImageRenditionAssets } from "./imageRenditionLoadPlan";
import { createImageRenditionCropGuard } from "./imageRenditionPolicy";
import {
  buildProjectMissingThumbnailFileIds,
  buildProjectThumbnailMaintenanceFromMissingFileIds,
  type ProjectThumbnailMaintenanceResult,
} from "./project/projectMaintenanceController";
import { deserializeSceneFromProject } from "./project/sceneSerialization";

export interface ProjectBundleOpenAssetReadInput {
  projectPath: string;
  fileIds: string[];
  rendition: ImageAssetRequestRendition;
  thumbnailMode?: ProjectThumbnailReadMode;
}

export interface ProjectBundleOpenLatestScene {
  elements: NonNullable<ExcalidrawInitialDataState["elements"]>;
  appState: AppState;
  files: BinaryFiles;
}

export interface ProjectBundleOpenData {
  assets: ProjectAssetPayload[];
  deferredThumbnailFileIds: string[];
  missingThumbnailFileIds: string[];
  thumbnailMaintenance: ProjectThumbnailMaintenanceResult;
  initialData: ExcalidrawInitialDataState;
  latestScene: ProjectBundleOpenLatestScene;
}

const INITIAL_THUMBNAIL_EAGER_THRESHOLD = 48;
const INITIAL_THUMBNAIL_MIN_COUNT = 24;
const INITIAL_THUMBNAIL_MAX_COUNT = 48;
const DEFAULT_OPEN_VIEWPORT_WIDTH = 1440;
const DEFAULT_OPEN_VIEWPORT_HEIGHT = 900;
const INITIAL_VIEWPORT_PADDING_RATIO = 0.6;

const partitionInitialThumbnailFileIds = (
  elements: readonly NonNullable<ExcalidrawInitialDataState["elements"]>[number][],
  appState: Partial<AppState> | null | undefined,
  allFileIds: readonly string[],
): { initialFileIds: string[]; deferredFileIds: string[] } => {
  if (allFileIds.length <= INITIAL_THUMBNAIL_EAGER_THRESHOLD) {
    return { initialFileIds: [...allFileIds], deferredFileIds: [] };
  }

  const hasExplicitViewport =
    (typeof appState?.scrollX === "number" && appState.scrollX !== 0) ||
    (typeof appState?.scrollY === "number" && appState.scrollY !== 0) ||
    (typeof appState?.zoom?.value === "number" && appState.zoom.value !== 1);

  const zoom =
    typeof appState?.zoom?.value === "number" && appState.zoom.value > 0
      ? appState.zoom.value
      : 1;
  const viewWidth =
    (typeof appState?.width === "number" && appState.width > 0
      ? appState.width
      : DEFAULT_OPEN_VIEWPORT_WIDTH) / zoom;
  const viewHeight =
    (typeof appState?.height === "number" && appState.height > 0
      ? appState.height
      : DEFAULT_OPEN_VIEWPORT_HEIGHT) / zoom;

  let viewX = -(typeof appState?.scrollX === "number" ? appState.scrollX : 0);
  let viewY = -(typeof appState?.scrollY === "number" ? appState.scrollY : 0);
  let centerX = viewX + viewWidth / 2;
  let centerY = viewY + viewHeight / 2;
  const padX = viewWidth * INITIAL_VIEWPORT_PADDING_RATIO;
  const padY = viewHeight * INITIAL_VIEWPORT_PADDING_RATIO;

  const hasImageNearOrigin =
    hasExplicitViewport ||
    elements.some((element) => {
      if (element.isDeleted || element.type !== "image" || !element.fileId) {
        return false;
      }
      const ex = element.x ?? 0;
      const ey = element.y ?? 0;
      const ew = element.width ?? 0;
      const eh = element.height ?? 0;
      return (
        ex + ew >= viewX - padX &&
        ex <= viewX + viewWidth + padX &&
        ey + eh >= viewY - padY &&
        ey <= viewY + viewHeight + padY
      );
    });
  const usePersistedViewport = hasExplicitViewport || hasImageNearOrigin;
  if (!usePersistedViewport) {
    let minX = Number.POSITIVE_INFINITY;
    let minY = Number.POSITIVE_INFINITY;
    let maxX = Number.NEGATIVE_INFINITY;
    let maxY = Number.NEGATIVE_INFINITY;
    for (const element of elements) {
      if (element.isDeleted || element.type !== "image" || !element.fileId) {
        continue;
      }
      const ex = element.x ?? 0;
      const ey = element.y ?? 0;
      const ew = element.width ?? 0;
      const eh = element.height ?? 0;
      if (ex < minX) minX = ex;
      if (ey < minY) minY = ey;
      if (ex + ew > maxX) maxX = ex + ew;
      if (ey + eh > maxY) maxY = ey + eh;
    }
    if (Number.isFinite(minX) && Number.isFinite(maxX)) {
      centerX = (minX + maxX) / 2;
      centerY = (minY + maxY) / 2;
    }
    viewX = centerX - viewWidth / 2;
    viewY = centerY - viewHeight / 2;
  }

  const minDistanceByFileId = new Map<string, number>();
  const nearViewportIds = new Set<string>();
  const thumbnailCroppedIds = new Set<string>();

  for (const element of elements) {
    if (element.isDeleted || element.type !== "image" || !element.fileId) {
      continue;
    }
    const id = element.fileId;
    const ex = element.x ?? 0;
    const ey = element.y ?? 0;
    const ew = element.width ?? 0;
    const eh = element.height ?? 0;
    // Only pre-request thumbnails for cropped images whose crop space is
    // actually thumbnail-sized (320px); preview/original crops would be
    // discarded by createImageRenditionCropGuard and crowd out visible images.
    if (
      element.crop &&
      Math.max(element.crop.naturalWidth, element.crop.naturalHeight) === 320
    ) {
      thumbnailCroppedIds.add(id);
    }
    const inNearViewport =
      usePersistedViewport &&
      ex + ew >= viewX - padX &&
      ex <= viewX + viewWidth + padX &&
      ey + eh >= viewY - padY &&
      ey <= viewY + viewHeight + padY;
    if (inNearViewport) {
      nearViewportIds.add(id);
    }
    const dx = ex + ew / 2 - centerX;
    const dy = ey + eh / 2 - centerY;
    const distSq = dx * dx + dy * dy;
    const prev = minDistanceByFileId.get(id);
    if (prev === undefined || distSq < prev) {
      minDistanceByFileId.set(id, distSq);
    }
  }

  const sortedAll = [...allFileIds].sort(
    (a, b) =>
      (minDistanceByFileId.get(a) ?? Number.POSITIVE_INFINITY) -
      (minDistanceByFileId.get(b) ?? Number.POSITIVE_INFINITY),
  );

  const initialSet = new Set<string>();
  const targetCount = usePersistedViewport
    ? INITIAL_THUMBNAIL_MIN_COUNT
    : INITIAL_THUMBNAIL_MAX_COUNT;
  for (const id of sortedAll) {
    if (nearViewportIds.has(id) && initialSet.size < INITIAL_THUMBNAIL_MAX_COUNT) {
      initialSet.add(id);
    }
  }
  for (const id of thumbnailCroppedIds) {
    if (initialSet.size < INITIAL_THUMBNAIL_MAX_COUNT) {
      initialSet.add(id);
    }
  }
  for (const id of sortedAll) {
    if (initialSet.size >= targetCount) {
      break;
    }
    initialSet.add(id);
  }

  const initialFileIds: string[] = [];
  const deferredFileIds: string[] = [];
  for (const id of sortedAll) {
    if (initialSet.has(id)) {
      initialFileIds.push(id);
    } else {
      deferredFileIds.push(id);
    }
  }
  return { initialFileIds, deferredFileIds };
};

export const prepareProjectBundleOpenData = async ({
  project,
  devicePixelRatio,
  fallbackCreatedAt,
  readProjectAssets,
}: {
  project: DesktopProjectBundle;
  devicePixelRatio: number;
  fallbackCreatedAt: number;
  readProjectAssets: (
    input: ProjectBundleOpenAssetReadInput,
  ) => Promise<ProjectAssetPayload[]>;
}): Promise<ProjectBundleOpenData> => {
  const restored = await deserializeSceneFromProject(project.sceneJson);
  const restoredElements = restored.elements || [];
  const restoredAppState = restored.appState as AppState;
  const fileIds = collectAgentImageFileIds(restoredElements);
  const { initialFileIds, deferredFileIds } = project.safeMode
    ? { initialFileIds: [], deferredFileIds: [] }
    : partitionInitialThumbnailFileIds(
        restoredElements,
        restoredAppState,
        fileIds,
      );
  const [thumbnailAssets, visibleRenditionAssets] = project.safeMode
    ? [[], []]
    : await Promise.all([
        readProjectAssets({
          projectPath: project.projectPath,
          fileIds: initialFileIds,
          rendition: "thumbnail",
          thumbnailMode: "cache-only",
        }),
        readInitialProjectImageRenditionAssets({
          project,
          scene: {
            elements: restoredElements,
            appState: restoredAppState,
          },
          devicePixelRatio,
          readProjectAssets: ({ projectPath, fileIds: reqIds, rendition }) =>
            readProjectAssets({
              projectPath,
              fileIds: reqIds,
              rendition,
            }),
        }),
      ]);

  // A mismatched thumbnail would draw the saved crop in the wrong pixel space.
  // Omit it until the matching rendition arrives through the bounded queue.
  const assets = [...thumbnailAssets, ...visibleRenditionAssets].filter(
    createImageRenditionCropGuard(restoredElements),
  );
  const files = buildExcalidrawBinaryFilesFromProjectAssets({
    assets,
    imageRecords: project.imageRecords,
    fallbackCreatedAt,
  });
  const missingThumbnailFileIds =
    buildProjectMissingThumbnailFileIds(thumbnailAssets);
  const initialData: ExcalidrawInitialDataState = {
    elements: restored.elements,
    appState: restored.appState,
    files,
  };
  const latestScene = {
    elements: restoredElements,
    appState: restoredAppState,
    files,
  };

  return {
    assets,
    deferredThumbnailFileIds: deferredFileIds,
    missingThumbnailFileIds,
    thumbnailMaintenance: buildProjectThumbnailMaintenanceFromMissingFileIds(
      missingThumbnailFileIds,
    ),
    initialData,
    latestScene,
  };
};
