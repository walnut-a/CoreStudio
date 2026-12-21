import type { ImageRecordMap } from "../shared/projectTypes";

interface ProjectWithImageRecords {
  imageRecords: ImageRecordMap;
}

export const createProjectRoomAssetRefreshRendererActions = <
  Project extends ProjectWithImageRecords,
  Scene,
>({
  getProject,
  getLatestScene,
  updateProject,
  scheduleVisibleImageRenditionLoad,
}: {
  getProject: () => Project | null;
  getLatestScene: () => Scene | null;
  updateProject: (project: Project) => void;
  hydrateImageRecords?: (
    project: Project,
    fileIds: string[],
  ) => Promise<readonly string[]>;
  scheduleVisibleImageRenditionLoad: (scene: Scene) => void;
}) => ({
  applyImageRecords: (imageRecords: ImageRecordMap) => {
    const project = getProject();
    if (project) {
      const hasChanges = Object.entries(imageRecords).some(
        ([fileId, record]) => project.imageRecords[fileId] !== record,
      );
      if (hasChanges) {
        updateProject({
          ...project,
          imageRecords: {
            ...project.imageRecords,
            ...imageRecords,
          },
        });
      }
    }

    // Route all missing/updated room images through the single adaptive
    // rendition scheduler so viewport priority, batching, and memory budgets
    // are always respected (never bulk-fetching all records at preview size).
    const scene = getLatestScene();
    if (scene) {
      scheduleVisibleImageRenditionLoad(scene);
    }
  },
  applyAuthoritativeScene: (scene: Scene) => {
    scheduleVisibleImageRenditionLoad(scene);
  },
});
