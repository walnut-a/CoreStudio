import "./excalidrawAssets";
import { buildExcalidrawBinaryFilesFromProjectAssets } from "./app/canvasImageAssetState";
import {
  convertDiagramSkeletons,
  parseDiagramSkeleton,
} from "./app/agent/agentDiagramSkeleton";
import type { AgentPreviewRenderInput } from "./shared/agentDiagramPreview";
import type { NonDeletedExcalidrawElement } from "@excalidraw/element/types";

Object.assign(globalThis, {
  __corestudioParseMermaid: async (
    source: string,
    diagramId: string | null,
  ) => {
    const { parseMermaidToExcalidraw } = await import(
      "@excalidraw/mermaid-to-excalidraw"
    );
    const parsed = await parseMermaidToExcalidraw(source);
    if (!diagramId || Object.keys(parsed.files ?? {}).length) return parsed;
    return {
      ...parsed,
      nativeElements: convertDiagramSkeletons(
        parsed.elements,
        diagramId,
        "mermaid",
      ),
    };
  },
  __corestudioCompileSkeleton: (source: string, diagramId: string) => {
    const elements = parseDiagramSkeleton(source);
    return {
      elements,
      nativeElements: convertDiagramSkeletons(elements, diagramId, "skeleton"),
    };
  },
  __corestudioRenderPreview: async ({
    elements,
    assets,
    maxDimension,
    background,
  }: AgentPreviewRenderInput) => {
    const { exportScene } = await import("@excalidraw/excalidraw/scene/export");
    const files = buildExcalidrawBinaryFilesFromProjectAssets({
      assets,
      imageRecords: {},
      fallbackCreatedAt: 0,
    });
    const blob = await exportScene({
      type: "png",
      data: {
        elements: elements as unknown as NonDeletedExcalidrawElement[],
        files,
      },
      config: {
        maxWidthOrHeight: maxDimension,
        padding: Math.min(12, Math.floor((maxDimension - 1) / 2)),
        canvasBackgroundColor: background,
        frames: { name: false, outline: false, clip: true },
      },
    });
    return new Promise<string>((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result).split(",")[1]);
      reader.onerror = () => reject(reader.error);
      reader.readAsDataURL(blob);
    });
  },
});
