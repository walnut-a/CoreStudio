import { applyPatch, validElements, type ScenePatch } from "./scenePatch";
import type { ClientViewportState, SceneDocument, SceneElement } from "./types";

export const DEFAULT_SCENE_FILE = "scene.excalidraw.json";

export function createEmptyScene(): SceneDocument {
  return {
    type: "excalidraw",
    version: 2,
    source: "corestudio",
    elements: [],
    appState: {
      viewBackgroundColor: "#ffffff",
      gridSize: null,
    },
    files: {},
  };
}

const record = (value: unknown): value is Record<string, unknown> =>
  !!value && typeof value === "object" && !Array.isArray(value);

export function validBoardScene(scene: unknown): scene is SceneDocument {
  return (
    record(scene) &&
    scene.type === "excalidraw" &&
    validElements(scene.elements) &&
    record(scene.appState) &&
    record(scene.files)
  );
}

// Standalone projects historically allowed missing appState and files.
export function decodeProjectScene(raw: unknown): SceneDocument {
  if (
    !record(raw) ||
    !validElements(raw.elements) ||
    (raw.appState != null && !record(raw.appState)) ||
    (raw.files != null && !record(raw.files))
  )
    throw new Error("无效的画布元素。");
  return {
    ...createEmptyScene(),
    ...raw,
    elements: raw.elements,
    appState: raw.appState ?? {},
    files: raw.files ?? {},
  };
}

export function withViewport(scene: SceneDocument, view: ClientViewportState): SceneDocument {
  const selected = new Set(view.selectedElementIds);
  const selectedElementIds = Object.fromEntries(
    scene.elements.filter((el) => !el.isDeleted && selected.has(el.id)).map((el) => [el.id, true]),
  );
  return {
    ...scene,
    appState: {
      ...scene.appState,
      zoom: { value: view.zoom },
      scrollX: view.scrollX,
      scrollY: view.scrollY,
      selectedElementIds,
    },
  };
}

export function sameRevision(a?: SceneElement, b?: SceneElement) {
  return (
    a === b ||
    (!!a && !!b && a.version === b.version && a.versionNonce === b.versionNonce && !!a.isDeleted === !!b.isDeleted)
  );
}

export function diffScene(before: SceneDocument, after: SceneDocument): ScenePatch {
  const prev = new Map(before.elements.map((el) => [el.id, el]));
  const upsert: SceneElement[] = [];
  let cursor = 0,
    reordered = false;
  for (const el of after.elements) {
    if (!sameRevision(prev.get(el.id), el)) upsert.push(el);
    if (before.elements[cursor]?.id === el.id) cursor++;
    else if (cursor < before.elements.length) reordered = true;
    prev.delete(el.id);
  }
  const patch: ScenePatch = { upsert, remove: [...prev.keys()] };
  if (reordered) {
    const order = after.elements.map((el) => el.id);
    if (applyPatch(before.elements, patch).some((el, i) => el.id !== order[i])) patch.order = order;
  }
  for (const key of ["viewBackgroundColor", "gridModeEnabled"]) {
    if (before.appState[key] !== after.appState[key]) (patch.appState ??= {})[key] = after.appState[key];
  }
  return patch;
}
