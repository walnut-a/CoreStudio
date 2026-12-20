import type { PublicProviderSettings } from "../shared/desktopBridgeTypes";
import type { GenerationRequest } from "../shared/providerTypes";
import type { ImageRecordMap } from "../shared/projectTypes";
import {
  buildSelectionReference,
  getSelectionReferenceSignature,
} from "./selectionReference";
import {
  runGenerateReferenceCommitAction,
  runGenerateReferenceRemovalAction,
} from "./generatePromptRequest";

type GenerateDialogReferenceSceneSnapshot = Parameters<
  typeof getSelectionReferenceSignature
>[0];

export interface GenerateReferenceRemovalRendererActionInput {
  getScene: () => GenerateDialogReferenceSceneSnapshot;
  currentRequest: GenerationRequest;
  providerSettings: PublicProviderSettings | null;
  setRemovedSelectionReferenceSignature: (signature: string | null) => void;
  updateGenerateRequest: (
    updater: (current: GenerationRequest) => GenerationRequest,
  ) => void;
}

export interface GenerateReferenceCommitRendererActionInput {
  getScene: () => GenerateDialogReferenceSceneSnapshot;
  getImageRecords: () => ImageRecordMap | null;
  loadOriginalScene: (
    scene: GenerateDialogReferenceSceneSnapshot,
  ) => Promise<GenerateDialogReferenceSceneSnapshot>;
}

export const runGenerateReferenceRemovalRendererAction = ({
  getScene,
  currentRequest,
  providerSettings,
  ...input
}: GenerateReferenceRemovalRendererActionInput) => {
  const scene = getScene();

  return runGenerateReferenceRemovalAction({
    ...input,
    selectionReferenceSignature: getSelectionReferenceSignature(scene),
    customModels:
      providerSettings?.[currentRequest.provider]?.customModels ?? [],
  });
};

export const runGenerateReferenceCommitRendererAction = ({
  getScene,
  getImageRecords,
  loadOriginalScene,
}: GenerateReferenceCommitRendererActionInput) => {
  const scene = getScene();
  const imageRecords = getImageRecords();

  return runGenerateReferenceCommitAction({
    sourceScene: scene,
    loadOriginalScene,
    readSelectionReference: (scene) =>
      buildSelectionReference({
        scene,
        includeImage: true,
        imageRecords,
      }),
  });
};

export const createGenerateDialogReferenceRendererActions = ({
  getScene,
  getImageRecords,
  setRemovedSelectionReferenceSignature,
  getCurrentRequest,
  getProviderSettings,
  updateGenerateRequest,
  loadOriginalScene,
}: {
  getScene: () => GenerateDialogReferenceSceneSnapshot;
  getImageRecords: () => ImageRecordMap | null;
  setRemovedSelectionReferenceSignature: (signature: string | null) => void;
  getCurrentRequest: () => GenerationRequest;
  getProviderSettings: () => PublicProviderSettings | null;
  updateGenerateRequest: (
    updater: (current: GenerationRequest) => GenerationRequest,
  ) => void;
  loadOriginalScene: (
    scene: GenerateDialogReferenceSceneSnapshot,
  ) => Promise<GenerateDialogReferenceSceneSnapshot>;
}) => ({
  remove: () =>
    runGenerateReferenceRemovalRendererAction({
      getScene,
      currentRequest: getCurrentRequest(),
      providerSettings: getProviderSettings(),
      setRemovedSelectionReferenceSignature,
      updateGenerateRequest,
    }),
  commit: () =>
    runGenerateReferenceCommitRendererAction({
      getScene,
      getImageRecords,
      loadOriginalScene,
    }),
});
