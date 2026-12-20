import type { ExcalidrawElement } from "@excalidraw/element/types";
import type { AppState, BinaryFiles } from "@excalidraw/excalidraw/types";

import type { DesktopProjectBundle } from "../shared/desktopBridgeTypes";
import type {
  GenerationReferencePayload,
  GenerationRequest,
} from "../shared/providerTypes";
import type { ImageRecordMap } from "../shared/projectTypes";
import type { SceneSnapshot } from "./sceneSnapshot";
import { syncSelectionReferenceIntoRequest } from "./generationRequestState";
import {
  buildSelectionReferenceSummary,
  getSelectionReferenceSignature,
  getVisualGenerationScene,
} from "./selectionReference";

// Opening the composer and editing the canvas must agree on which selection
// is still pending. A committed or dismissed selection stays dismissed.
export function readPendingSelection(
  scene: Parameters<typeof getVisualGenerationScene>[0],
  dismissed: string | null,
  isGenerationPlaceholder?: (id: string) => boolean,
) {
  const visual = getVisualGenerationScene(scene, isGenerationPlaceholder);
  const signature = getSelectionReferenceSignature(visual);
  return {
    signature,
    reference: signature && signature !== dismissed
      ? buildSelectionReferenceSummary(visual)
      : null,
  };
}

export type CanvasSceneChangeRendererActionResult =
  | { status: "updated" }
  | { status: "skipped"; reason: "missing-project" };

export interface CanvasSceneChangeRendererActionsInput<
  Elements extends readonly ExcalidrawElement[],
  AppStateValue extends AppState,
  Files extends BinaryFiles,
> {
  generationActive: boolean;
  isGenerationPlaceholder?: (id: string) => boolean;
  getActiveProject: () => DesktopProjectBundle | null;
  getRemovedSelectionReferenceSignature: () => string | null;
  setRemovedSelectionReferenceSignature: (signature: string | null) => void;
  setLatestScene: (
    scene: SceneSnapshot<Elements, AppStateValue, Files>,
  ) => void;
  updateSceneImageFileIds: (elements: Elements) => void;
  scheduleVisibleImageRenditionLoad: (
    scene: SceneSnapshot<Elements, AppStateValue, Files>,
  ) => void;
  scheduleAgentBrowserRuntimeStatePublish: (
    scene: SceneSnapshot<Elements, AppStateValue, Files>,
  ) => void;
  updateSelectionReference?: (input: {
    signature: string | null;
    getReference: () => GenerationReferencePayload | null;
  }) => void;
  setGenerateRequest: (
    updater: (current: GenerationRequest) => GenerationRequest,
  ) => void;
  updateSelectedInspector: (input: {
    elements: Elements;
    appState: AppStateValue;
    imageRecords: ImageRecordMap;
  }) => void;
}

export const runCanvasSceneChangeRendererAction = <
  Elements extends readonly ExcalidrawElement[],
  AppStateValue extends AppState,
  Files extends BinaryFiles,
>({
  elements,
  appState,
  files,
  activeProject,
  generationActive,
  isGenerationPlaceholder,
  removedSelectionReferenceSignature,
  setRemovedSelectionReferenceSignature,
  setLatestScene,
  updateSceneImageFileIds,
  scheduleVisibleImageRenditionLoad,
  scheduleAgentBrowserRuntimeStatePublish,
  updateSelectionReference,
  setGenerateRequest,
  updateSelectedInspector,
}: {
  elements: Elements;
  appState: AppStateValue;
  files: Files;
  generationActive: boolean;
  isGenerationPlaceholder?: (id: string) => boolean;
  activeProject: DesktopProjectBundle | null;
  removedSelectionReferenceSignature: string | null;
  setRemovedSelectionReferenceSignature: (signature: string | null) => void;
  setLatestScene: (
    scene: SceneSnapshot<Elements, AppStateValue, Files>,
  ) => void;
  updateSceneImageFileIds: (elements: Elements) => void;
  scheduleVisibleImageRenditionLoad: (
    scene: SceneSnapshot<Elements, AppStateValue, Files>,
  ) => void;
  scheduleAgentBrowserRuntimeStatePublish: (
    scene: SceneSnapshot<Elements, AppStateValue, Files>,
  ) => void;
  updateSelectionReference?: (input: {
    signature: string | null;
    getReference: () => GenerationReferencePayload | null;
  }) => void;
  setGenerateRequest: (
    updater: (current: GenerationRequest) => GenerationRequest,
  ) => void;
  updateSelectedInspector: (input: {
    elements: Elements;
    appState: AppStateValue;
    imageRecords: ImageRecordMap;
  }) => void;
}): CanvasSceneChangeRendererActionResult => {
  if (!activeProject) {
    return { status: "skipped", reason: "missing-project" };
  }

  const nextScene = {
    elements,
    appState,
    files,
  };
  updateSelectionReference?.({
    signature: getSelectionReferenceSignature(nextScene),
    getReference: () => buildSelectionReferenceSummary(nextScene),
  });

  if (generationActive) {
    const { signature, reference } = readPendingSelection(
      nextScene,
      removedSelectionReferenceSignature,
      isGenerationPlaceholder,
    );
    if (removedSelectionReferenceSignature && removedSelectionReferenceSignature !== signature) {
      setRemovedSelectionReferenceSignature(null);
    }
    setGenerateRequest((current) => syncSelectionReferenceIntoRequest(current, reference));
  }

  setLatestScene(nextScene);
  updateSceneImageFileIds(elements);
  scheduleVisibleImageRenditionLoad(nextScene);
  scheduleAgentBrowserRuntimeStatePublish(nextScene);
  updateSelectedInspector({
    elements,
    appState,
    imageRecords: activeProject.imageRecords,
  });

  return { status: "updated" };
};

export const createCanvasSceneChangeRendererActions = <
  Elements extends readonly ExcalidrawElement[],
  AppStateValue extends AppState,
  Files extends BinaryFiles,
>({
  generationActive,
  isGenerationPlaceholder,
  getActiveProject,
  getRemovedSelectionReferenceSignature,
  setRemovedSelectionReferenceSignature,
  setLatestScene,
  updateSceneImageFileIds,
  scheduleVisibleImageRenditionLoad,
  scheduleAgentBrowserRuntimeStatePublish,
  updateSelectionReference,
  setGenerateRequest,
  updateSelectedInspector,
}: CanvasSceneChangeRendererActionsInput<Elements, AppStateValue, Files>) => ({
  changeScene: (elements: Elements, appState: AppStateValue, files: Files) =>
    runCanvasSceneChangeRendererAction({
      elements,
      appState,
      files,
      activeProject: getActiveProject(),
      generationActive,
      isGenerationPlaceholder,
      removedSelectionReferenceSignature:
        getRemovedSelectionReferenceSignature(),
      setRemovedSelectionReferenceSignature,
      setLatestScene,
      updateSceneImageFileIds,
      scheduleVisibleImageRenditionLoad,
      scheduleAgentBrowserRuntimeStatePublish,
      updateSelectionReference,
      setGenerateRequest,
      updateSelectedInspector,
    }),
});
