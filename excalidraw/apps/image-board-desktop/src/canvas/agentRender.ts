import {
  convertToExcalidrawElements,
  exportScene,
  getNonDeletedElements,
} from "@excalidraw/excalidraw";
import { MERMAID_TO_EXCALIDRAW_CONFIG } from "@excalidraw/excalidraw/mermaid";
import type { ExcalidrawElement } from "@excalidraw/element/types";
import type { CoreStudioNativeHost, RenderRequest, RenderResult } from "../../electron/preload";
import type { SceneElement } from "../client/types";
import { KernelHttpClient } from "../client/kernelClient";
import { cardOf } from "../../kernel/cards";
import { markdownExcerpt } from "../workspace/markdownRender";
import { originalFiles } from "./originalFiles";

export async function renderForAgent(request: RenderRequest, host: CoreStudioNativeHost): Promise<RenderResult> {
  if (request.type === "diagram") {
    const { elements, mermaid } = request.source;
    let skeleton = elements as Parameters<typeof convertToExcalidrawElements>[0];
    if (mermaid) {
      const { parseMermaidToExcalidraw } = await import("@excalidraw/mermaid-to-excalidraw");
      const result = await parseMermaidToExcalidraw(mermaid, MERMAID_TO_EXCALIDRAW_CONFIG);
      if (Object.keys(result.files ?? {}).length) throw new Error("此图表不能转换为原生图形。");
      skeleton = result.elements;
    }
    return convertToExcalidrawElements(skeleton, { regenerateIds: true }) as unknown as SceneElement[];
  }

  const { kernelBaseUrl, kernelToken } = await host.getBootstrap();
  const { projectId, maxDimension } = request.source;
  const client = new KernelHttpClient(kernelBaseUrl, kernelToken);
  // Excalidraw paints the link as an embed's label in PNGs. Change only the export copy.
  const preview: SceneElement[] = [];
  for (const element of request.source.elements) {
    const card = element.type === "embeddable" ? cardOf(element) : null;
    if (!card) {
      preview.push(element);
      continue;
    }
    let caption = card.title;
    if (card.kind === "markdown" || card.kind === "text") {
      const text = card.assetRef
        ? await client.fetchDocumentText(projectId, card.assetRef).catch(() => "")
        : card.markdown;
      caption = (card.kind === "text" ? text?.slice(0, 160) : markdownExcerpt(text ?? "")) || caption;
    }
    preview.push({ ...element, link: caption, backgroundColor: "#f4f5f7", fillStyle: "solid" });
  }
  const elements = getNonDeletedElements(preview as unknown as ExcalidrawElement[]);
  const files = await originalFiles(client, projectId, elements);
  const blob = await exportScene({
    type: "png",
    data: { elements, files },
    config: { maxWidthOrHeight: maxDimension, padding: 16, canvasBackgroundColor: "#fff" },
  });
  return new Uint8Array(await blob.arrayBuffer());
}
