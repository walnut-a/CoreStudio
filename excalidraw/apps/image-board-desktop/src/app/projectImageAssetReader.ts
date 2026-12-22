import type {
  DesktopBridgeApi,
  DesktopProjectBundle,
  ProjectAssetPayload,
} from "../shared/desktopBridgeTypes";
import type {
  ImageAssetRequestRendition,
  ProjectThumbnailReadMode,
} from "../shared/projectTypes";
import { imageRenditionRevision } from "./imageRenditionPolicy";

export interface ReadProjectImageAssetsInput {
  project: DesktopProjectBundle;
  fileIds: string[];
  rendition: ImageAssetRequestRendition;
  thumbnailMode?: ProjectThumbnailReadMode;
  readProjectAssetPayloads: DesktopBridgeApi["readProjectAssetPayloads"];
}

export const readProjectImageAssets = async ({
  project,
  fileIds,
  rendition,
  thumbnailMode,
  readProjectAssetPayloads,
}: ReadProjectImageAssetsInput): Promise<ProjectAssetPayload[]> => {
  if (!fileIds.length) {
    return [];
  }

  return readProjectAssetPayloads({
    projectPath: project.projectPath,
    fileIds,
    rendition,
    ...(thumbnailMode ? { thumbnailMode } : {}),
  });
};

export const createProjectImageAssetReader = (
  readProjectAssetPayloads: DesktopBridgeApi["readProjectAssetPayloads"],
) => {
  const inFlight = new Map<string, Promise<ProjectAssetPayload | null>>();

  return async (
    project: DesktopProjectBundle,
    fileIds: string[],
    rendition: ImageAssetRequestRendition,
    thumbnailMode?: ProjectThumbnailReadMode,
  ): Promise<ProjectAssetPayload[]> => {
    const uniqueFileIds = [...new Set(fileIds)];
    if (!uniqueFileIds.length) {
      return [];
    }

    const modeKey = thumbnailMode ?? "read-through";
    const keyOf = (fileId: string) => {
      const record = project.imageRecords[fileId];
      const rev = record ? imageRenditionRevision(record) : "";
      return `${project.projectPath}\0${rendition}\0${modeKey}\0${fileId}\0${rev}`;
    };
    const missingIds = uniqueFileIds.filter(
      (fileId) => !inFlight.has(keyOf(fileId)),
    );

    if (missingIds.length > 0) {
      const batchPromise = readProjectImageAssets({
        project,
        fileIds: missingIds,
        rendition,
        thumbnailMode,
        readProjectAssetPayloads,
      }).then((assets) => {
        const byId = new Map<string, ProjectAssetPayload>();
        for (const asset of assets) {
          byId.set(asset.fileId, asset);
        }
        return byId;
      });

      for (const fileId of missingIds) {
        const key = keyOf(fileId);
        const itemPromise = batchPromise
          .then((byId) => byId.get(fileId) ?? null)
          .finally(() => {
            if (inFlight.get(key) === itemPromise) {
              inFlight.delete(key);
            }
          });
        // Prevent unhandled rejection warnings for sibling keys if a batch fails
        // before every key is awaited, while preserving rejection for callers.
        itemPromise.catch(() => {});
        inFlight.set(key, itemPromise);
      }
    }

    const settled = await Promise.all(
      uniqueFileIds.map((fileId) => inFlight.get(keyOf(fileId)) ?? null),
    );
    return settled.filter(
      (asset): asset is ProjectAssetPayload => asset !== null,
    );
  };
};

export type ProjectImageAssetReader = ReturnType<
  typeof createProjectImageAssetReader
>;

export const createOriginalProjectImageAssetReader =
  (readProjectAssets: ProjectImageAssetReader) =>
  (project: DesktopProjectBundle, fileIds: string[]) =>
    readProjectAssets(project, fileIds, "original");
