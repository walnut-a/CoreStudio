import { randomId, ROUNDNESS } from "@excalidraw/common";
import {
  convertToExcalidrawElements,
  type ExcalidrawElementSkeleton,
} from "@excalidraw/element/transform";

export type DiagramFormat = "mermaid" | "skeleton";
export const MAX_DIAGRAM_ELEMENTS = 500;
const types = new Set([
  "rectangle",
  "ellipse",
  "diamond",
  "text",
  "line",
  "arrow",
  "frame",
  "freedraw",
  "image",
]);
const forbidden = new Set([
  "dataURL",
  "dataBase64",
  "files",
  "url",
  "link",
  "src",
  "__proto__",
  "prototype",
  "constructor",
  "customData",
  "boundElements",
  "startBinding",
  "endBinding",
  "containerId",
  "frameId",
  "isDeleted",
  "index",
  "version",
  "versionNonce",
]);
const object = (v: unknown): v is Record<string, unknown> =>
  !!v && typeof v === "object" && !Array.isArray(v);

function isValidRoundness(value: unknown): boolean {
  return (
    value === null ||
    (object(value) &&
      Object.values(ROUNDNESS).some((type) => type === value.type) &&
      (value.value === undefined || Number.isFinite(value.value)) &&
      Object.keys(value).every((key) => key === "type" || key === "value"))
  );
}

function checkFields(value: unknown, depth = 0): void {
  if (depth > 16) throw new Error("Skeleton nesting exceeds the limit.");
  if (Array.isArray(value)) {
    value.forEach((item) => checkFields(item, depth + 1));
    return;
  }
  if (!object(value)) return;
  for (const [key, item] of Object.entries(value)) {
    if (key === "roundness" && !isValidRoundness(item)) {
      throw new Error("Invalid skeleton roundness.");
    }
    if (
      (key === "start" || key === "end") &&
      object(item) &&
      item.type !== undefined &&
      !types.has(String(item.type))
    ) {
      throw new Error("Unsupported skeleton endpoint type.");
    }
    if (forbidden.has(key)) {
      throw new Error(`Unsupported skeleton field or type: ${key}`);
    }
    if (typeof item === "number" && !Number.isFinite(item))
      throw new Error("Skeleton numbers must be finite.");
    checkFields(item, depth + 1);
  }
}

export function parseDiagramSkeleton(
  source: string,
): ExcalidrawElementSkeleton[] {
  const json: unknown = JSON.parse(source);
  const elements =
    object(json) && Object.keys(json).length === 1 ? json.elements : json;
  if (
    !Array.isArray(elements) ||
    !elements.length ||
    elements.length > MAX_DIAGRAM_ELEMENTS
  ) {
    throw new Error("Skeleton requires an array of 1–500 elements.");
  }
  const ids = new Set<string>();
  for (const e of elements) {
    if (!object(e) || !types.has(String(e.type)))
      throw new Error("Unsupported skeleton element type.");
    if (e.id !== undefined) {
      if (typeof e.id !== "string" || !e.id.trim() || ids.has(e.id))
        throw new Error("Invalid or duplicate skeleton id.");
      ids.add(e.id);
    }
    checkFields(e);
    if (
      e.type === "image" &&
      (typeof e.fileId !== "string" ||
        !e.fileId.trim() ||
        typeof e.width !== "number" ||
        e.width <= 0 ||
        typeof e.height !== "number" ||
        e.height <= 0)
    ) {
      throw new Error(
        "Image skeleton requires a registered fileId and positive dimensions.",
      );
    }
    for (const key of [
      "x",
      "y",
      "width",
      "height",
      "angle",
      "fontSize",
      "strokeWidth",
    ]) {
      if (e[key] !== undefined && typeof e[key] !== "number")
        throw new Error(`Invalid skeleton ${key}`);
    }
    if (e.type === "text" && typeof e.text !== "string")
      throw new Error("Text skeleton requires text.");
    if (
      e.groupIds !== undefined &&
      (!Array.isArray(e.groupIds) ||
        !e.groupIds.every((id) => typeof id === "string"))
    )
      throw new Error("Invalid groupIds.");
  }
  return elements as ExcalidrawElementSkeleton[];
}

export function convertDiagramSkeletons(
  elements: ExcalidrawElementSkeleton[],
  diagramId: string,
  format: DiagramFormat,
) {
  if (elements.length > MAX_DIAGRAM_ELEMENTS)
    throw new Error("Diagram exceeds the 500-element limit.");
  const groups = new Map<string, string>();
  const native = convertToExcalidrawElements(
    elements.map((e, i) => ({
      ...e,
      ...(e.groupIds
        ? {
            groupIds: e.groupIds.map((id) => {
              if (!groups.has(id)) groups.set(id, randomId());
              return groups.get(id)!;
            }),
          }
        : {}),
      customData: {
        ...e.customData,
        corestudioDiagram: {
          schemaVersion: 1,
          diagramId,
          format,
          semanticId: e.id ?? `${e.type}-${i + 1}`,
        },
      },
    })),
    { regenerateIds: true },
  );
  if (native.length > MAX_DIAGRAM_ELEMENTS)
    throw new Error("Diagram exceeds the 500-element limit.");
  // The converter creates extra native elements for labels and inline endpoints.
  return native.map((e, i) => ({
    ...e,
    customData: {
      ...e.customData,
      corestudioDiagram: e.customData?.corestudioDiagram ?? {
        schemaVersion: 1,
        diagramId,
        format,
        semanticId: `generated-${e.type}-${i + 1}`,
      },
    },
  }));
}
