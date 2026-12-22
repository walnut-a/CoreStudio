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
  scheduleVisibleImageRenditionLoad: (scene: Scene) => void;
}) => {
  // Buffer assets.updated records that arrive during Agent Board bootstrap
  // before currentProjectRef is populated, then flush on the next ready tick.
  let bufferedRecords: ImageRecordMap | null = null;

  const mergeRecordsIntoProject = (records: ImageRecordMap) => {
    const project = getProject();
    if (!project) {
      bufferedRecords = { ...(bufferedRecords ?? {}), ...records };
      return false;
    }
    const combined = bufferedRecords
      ? { ...bufferedRecords, ...records }
      : records;
    bufferedRecords = null;
    const hasChanges = Object.entries(combined).some(
      ([fileId, record]) => project.imageRecords[fileId] !== record,
    );
    if (hasChanges) {
      updateProject({
        ...project,
        imageRecords: {
          ...project.imageRecords,
          ...combined,
        },
      });
    }
    return true;
  };

  return {
    applyImageRecords: (imageRecords: ImageRecordMap) => {
      mergeRecordsIntoProject(imageRecords);
      const scene = getLatestScene();
      if (scene) {
        scheduleVisibleImageRenditionLoad(scene);
      }
    },
    applyAuthoritativeScene: (scene: Scene) => {
      if (bufferedRecords) {
        mergeRecordsIntoProject({});
      }
      scheduleVisibleImageRenditionLoad(scene);
    },
    reset: () => {
      bufferedRecords = null;
    },
  };
};
