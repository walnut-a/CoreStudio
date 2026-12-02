import {
  convertDiagramSkeletons,
  parseDiagramSkeleton,
  MAX_DIAGRAM_ELEMENTS,
  type DiagramFormat,
} from "./agentDiagramSkeleton";
import type { ExcalidrawElementSkeleton } from "@excalidraw/element/transform";
import type { ExcalidrawElement } from "@excalidraw/element/types";

import { findNearestOpenScenePlacement } from "../project/imagePlacement";
import {
  getElementsSceneBounds,
  getSceneOccupiedBounds,
  type SceneBounds,
} from "../sceneGeometry";

export type ParseAgentDiagram = (
  source: string,
  options?: { diagramId: string; format?: DiagramFormat },
) => Promise<{
  elements: ExcalidrawElementSkeleton[];
  files?: Record<string, unknown>;
  nativeElements?: ExcalidrawElement[];
}>;



const DEFAULT_DIAGRAM_GAP = 64;


const parseMermaidDiagram: ParseAgentDiagram = async (source) => {
  const { parseMermaidToExcalidraw } = await import(
    "@excalidraw/mermaid-to-excalidraw"
  );
  return parseMermaidToExcalidraw(source);
};

const hasBinaryFiles = (files: Record<string, unknown> | undefined) =>
  files !== undefined && Object.keys(files).length > 0;

const translateElements = (
  elements: readonly ExcalidrawElement[],
  deltaX: number,
  deltaY: number,
) =>
  elements.map(
    (element) =>
      ({
        ...element,
        x: element.x + deltaX,
        y: element.y + deltaY,
      } as ExcalidrawElement),
  );

export const compileAgentDiagram = async ({
  source,
  diagramId,
  anchorBounds,
  viewportCenter,
  existingElements,
  format,
  replaceBounds,
  parseDiagram,
}: {
  source: string;
  format: DiagramFormat;
  replaceBounds?: SceneBounds | null;
  diagramId: string;
  anchorBounds: SceneBounds | null;
  viewportCenter: { x: number; y: number };
  existingElements: readonly ExcalidrawElement[];
  parseDiagram?: ParseAgentDiagram;
}) => {
  const parsed = parseDiagram
    ? await parseDiagram(source, { diagramId, format })
    : format === "skeleton"
    ? { elements: parseDiagramSkeleton(source) }
    : await parseMermaidDiagram(source);

  if (hasBinaryFiles(parsed.files)) {
    throw new Error(
      "Diagram requires binary image assets and is not supported.",
    );
  }
  if (!parsed.elements.length) {
    throw new Error("Diagram did not produce any native elements.");
  }
  if (parsed.elements.length > MAX_DIAGRAM_ELEMENTS) {
    throw new Error(
      `Diagram exceeds the ${MAX_DIAGRAM_ELEMENTS}-element limit.`,
    );
  }

  const converted =
    parsed.nativeElements ??
    convertDiagramSkeletons(parsed.elements, diagramId, format);
  if (converted.length > MAX_DIAGRAM_ELEMENTS) {
    throw new Error(
      `Diagram exceeds the ${MAX_DIAGRAM_ELEMENTS}-element limit.`,
    );
  }
  const sourceBounds = getElementsSceneBounds(converted);
  if (!sourceBounds) {
    throw new Error("Diagram produced invalid element bounds.");
  }

  const preferredCenter = anchorBounds
    ? {
        x:
          anchorBounds.x +
          anchorBounds.width +
          DEFAULT_DIAGRAM_GAP +
          sourceBounds.width / 2,
        y: anchorBounds.y + anchorBounds.height / 2,
      }
    : viewportCenter;
  const openStart =
    replaceBounds ??
    findNearestOpenScenePlacement({
      startX: preferredCenter.x - sourceBounds.width / 2,
      startY: preferredCenter.y - sourceBounds.height / 2,
      totalWidth: sourceBounds.width,
      totalHeight: sourceBounds.height,
      occupiedBounds: getSceneOccupiedBounds(existingElements),
      gap: DEFAULT_DIAGRAM_GAP,
    });
  const elements = translateElements(
    converted,
    openStart.x - sourceBounds.x,
    openStart.y - sourceBounds.y,
  );
  const bounds = getElementsSceneBounds(elements);
  if (!bounds) {
    throw new Error("Diagram placement produced invalid bounds.");
  }

  return { elements, bounds };
};
