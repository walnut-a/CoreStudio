import type { ExcalidrawElement } from "@excalidraw/element/types";
import type { ProjectRoomScene } from "../../src/shared/projectRoomProtocol";
import { getElementsSceneBounds } from "../../src/app/sceneGeometry";
import {
  parsePreviewTarget,
  type RenderAgentPreview,
} from "../../src/shared/agentDiagramPreview";
import type { readProjectAssetPayloads } from "../projectFs";

export interface AgentPreviewServices {
  render: RenderAgentPreview;
  readAssets: typeof readProjectAssetPayloads;
  save: (png: Buffer) => Promise<string>;
}
const bad = (message: string) =>
  Object.assign(new Error(message), { code: "BAD_REQUEST" });

export async function readScenePreview(
  scene: ProjectRoomScene,
  projectPath: string,
  payload: unknown,
  selection: readonly string[],
  services: AgentPreviewServices,
) {
  if (!payload || typeof payload !== "object")
    throw bad("Invalid preview request.");
  const target = parsePreviewTarget(payload as Record<string, unknown>);
  const live = scene.elements.filter(
    (e) => !e.isDeleted,
  ) as unknown as ExcalidrawElement[];
  const ids = new Set(target.selectionOnly ? selection : target.elementIds);
  if (target.diagramId)
    for (const e of live)
      if (e.customData?.corestudioDiagram?.diagramId === target.diagramId)
        ids.add(e.id);
  if (target.elementIds?.some((id) => !live.some((e) => e.id === id)))
    throw bad("Preview element is missing.");
  // Include children of selected frames, then their bound text.
  for (const e of live) if (e.frameId && ids.has(e.frameId)) ids.add(e.id);
  for (const e of live)
    if (e.type === "text" && e.containerId && ids.has(e.containerId))
      ids.add(e.id);
  const elements = live.filter((e) => ids.has(e.id));
  const bounds = getElementsSceneBounds(elements);
  if (!bounds) throw bad("No visible elements to preview.");
  const fileIds = [
    ...new Set(
      elements.flatMap((e) =>
        e.type === "image" && e.fileId ? [e.fileId] : [],
      ),
    ),
  ];
  const assets = fileIds.length
    ? await services.readAssets({ projectPath, fileIds, rendition: "original" })
    : [];
  const loadedAssets = assets.filter((asset) => asset !== null);
  const loadedIds = new Set(loadedAssets.map((asset) => asset.fileId));
  const missing = fileIds.filter((id) => !loadedIds.has(id));
  if (missing.length)
    throw bad(`Preview image asset is missing: ${missing.join(", ")}.`);
  const background = scene.sharedSceneConfig.viewBackgroundColor;
  const png = Buffer.from(
    await services.render({
      elements: elements as unknown as ProjectRoomScene["elements"],
      assets: loadedAssets,
      maxDimension: target.maxDimension,
      background: typeof background === "string" ? background : undefined,
    }),
    "base64",
  );
  if (png.length < 24 || png.toString("hex", 0, 8) !== "89504e470d0a1a0a")
    throw new Error("Invalid preview PNG.");
  const width = png.readUInt32BE(16),
    height = png.readUInt32BE(20);
  if (!width || !height || Math.max(width, height) > target.maxDimension)
    throw new Error("Invalid preview dimensions.");
  return {
    path: await services.save(png),
    width,
    height,
    bounds,
    elementCount: elements.length,
  };
}
