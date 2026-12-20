import { expect, it, vi } from "vitest";
import type { ExcalidrawElement } from "@excalidraw/element/types";
import type { AppState } from "@excalidraw/excalidraw/types";
import type { DesktopProjectBundle } from "../shared/desktopBridgeTypes";
import type { GenerationRequest } from "../shared/providerTypes";
import {
  readPendingSelection,
  runCanvasSceneChangeRendererAction,
} from "./canvasSceneChangeRendererController";

const scene = {
  elements: ["embeddable", "rectangle"].map((type) => ({
    id: type,
    type,
    groupIds: [],
    isDeleted: false,
    version: 1,
  })) as unknown as ExcalidrawElement[],
  files: {},
  appState: {
    selectedElementIds: { rectangle: true, embeddable: true },
  } as unknown as AppState,
};

function change(
  generationActive: boolean,
  selectedIds = scene.appState.selectedElementIds,
) {
  const setGenerateRequest = vi.fn();
  const updateSelectedInspector = vi.fn();
  runCanvasSceneChangeRendererAction({
    ...scene,
    appState: { ...scene.appState, selectedElementIds: selectedIds },
    activeProject: { imageRecords: {} } as DesktopProjectBundle,
    generationActive,
    removedSelectionReferenceSignature: null,
    setRemovedSelectionReferenceSignature: vi.fn(),
    updateSceneImageFileIds: vi.fn(),
    scheduleVisibleImageRenditionLoad: vi.fn(),
    scheduleAgentBrowserRuntimeStatePublish: vi.fn(),
    setLatestScene: vi.fn(),
    updateSelectedInspector,
    setGenerateRequest,
  });
  expect(updateSelectedInspector).toHaveBeenCalledOnce();
  return setGenerateRequest;
}

it("leaves the generation draft alone when its tab is hidden", () => {
  expect(change(false)).not.toHaveBeenCalled();
});

it("includes only visual elements when creating a pending image reference", () => {
  const draft = {
    provider: "gemini",
    model: "gemini-2.5-flash-image",
    prompt: "保留文字",
    reference: null,
  } as GenerationRequest;
  const update = change(true).mock.calls[0][0];
  expect(update(draft).reference?.elementCount).toBe(1);
  expect(
    change(true, { embeddable: true }).mock.calls[0][0](draft).reference,
  ).toBeNull();
});

it("does not offer the same selection twice when the generation panel reopens", () => {
  const pending = readPendingSelection(scene, null);
  expect(pending.reference?.elementCount).toBe(1);
  expect(readPendingSelection(scene, pending.signature).reference).toBeNull();
  expect(readPendingSelection(scene, "previous").reference).toEqual(
    pending.reference,
  );
});

it("keeps a failed generation placeholder out of the prompt when retrying it", () => {
  const isPlaceholder = (id: string) => id === "rectangle";
  expect(readPendingSelection(scene, null, isPlaceholder)).toEqual({
    signature: null,
    reference: null,
  });
  expect(
    readPendingSelection(scene, null, () => false).reference?.elementCount,
  ).toBe(1);
});
