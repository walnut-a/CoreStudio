import { syncInvalidIndicesImmutable } from "@excalidraw/element";
import type { ExcalidrawElement } from "@excalidraw/element/types";

// Excalidraw validates the incoming order *before* its own index repair.
// Keep project revisions intact so normalization never becomes a local edit.
export function canvasOrder(elements: readonly ExcalidrawElement[]) {
  const ordered = syncInvalidIndicesImmutable(elements);
  return ordered ? Array.from(ordered.values()) : [...elements];
}
