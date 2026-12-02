import type { ProjectAssetPayload } from "./desktopBridgeTypes";
import type { ProjectRoomSceneElement } from "./projectRoomProtocol";
export interface AgentPreviewRenderInput {
  elements: ProjectRoomSceneElement[];
  assets: ProjectAssetPayload[];
  maxDimension: number;
  background?: string;
}
export type RenderAgentPreview = (
  input: AgentPreviewRenderInput,
) => Promise<string>;

export function parsePreviewTarget(input: Record<string, unknown>) {
  const bad = (message: string): never => {
    throw Object.assign(new Error(message), { code: "BAD_REQUEST" });
  };
  const { diagramId, elementIds, selectionOnly, maxDimension = 1400 } = input;
  if (
    [diagramId, elementIds, selectionOnly].filter((v) => v !== undefined)
      .length !== 1
  )
    return bad("Choose one of --diagram-id, --selection or --element-ids.");
  if (
    typeof maxDimension !== "number" ||
    !Number.isInteger(maxDimension) ||
    maxDimension < 1 ||
    maxDimension > 2048
  )
    return bad("--max-dimension must be an integer between 1 and 2048.");
  if (typeof diagramId === "string" && diagramId.trim())
    return { diagramId, maxDimension };
  if (selectionOnly === true) return { selectionOnly, maxDimension };
  if (
    Array.isArray(elementIds) &&
    elementIds.length &&
    elementIds.every((id) => typeof id === "string" && id.trim())
  )
    return { elementIds: elementIds as string[], maxDimension };
  return bad("Invalid preview target.");
}
