import type { RenderAgentPreview } from "../../src/shared/agentDiagramPreview";
import type { ParseAgentDiagram } from "../../src/app/agent/agentDiagramCompiler";

interface AgentDiagramRendererWindow {
  loadURL: (url: string) => Promise<unknown>;
  loadFile: (filePath: string) => Promise<unknown>;
  webContents: {
    executeJavaScript: (code: string, userGesture: boolean) => Promise<unknown>;
  };
  isDestroyed: () => boolean;
  destroy: () => void;
}

const assertParsedDiagram = (
  value: unknown,
): Awaited<ReturnType<ParseAgentDiagram>> => {
  if (
    !value ||
    typeof value !== "object" ||
    !("elements" in value) ||
    !Array.isArray(value.elements)
  ) {
    throw new Error("CoreStudio diagram worker returned invalid data.");
  }
  return value as Awaited<ReturnType<ParseAgentDiagram>>;
};

export const createAgentDiagramRenderer = ({
  createWindow,
  rendererUrl,
  packagedWorkerPath,
}: {
  createWindow: () => AgentDiagramRendererWindow;
  rendererUrl: string | null;
  packagedWorkerPath: string;
}) => {
  const execute = async (
    method:
      | "__corestudioParseMermaid"
      | "__corestudioCompileSkeleton"
      | "__corestudioRenderPreview",
    ...args: unknown[]
  ) => {
    const worker = createWindow();
    try {
      if (rendererUrl) {
        await worker.loadURL(
          new URL("diagram-worker.html", `${rendererUrl}/`).toString(),
        );
      } else {
        await worker.loadFile(packagedWorkerPath);
      }
      return await worker.webContents.executeJavaScript(
        `globalThis.${method}(...JSON.parse(${JSON.stringify(
          JSON.stringify(args),
        )}))`,
        true,
      );
    } finally {
      if (!worker.isDestroyed()) {
        worker.destroy();
      }
    }
  };
  const parse: ParseAgentDiagram = async (source, options) =>
    assertParsedDiagram(
      await execute(
        options?.format === "skeleton"
          ? "__corestudioCompileSkeleton"
          : "__corestudioParseMermaid",
        source,
        options?.diagramId ?? null,
      ),
    );
  const preview: RenderAgentPreview = async (input) => {
    const bytes = await execute("__corestudioRenderPreview", input);
    if (typeof bytes !== "string")
      throw new Error("Invalid preview worker response.");
    return bytes;
  };
  return { parse, preview };
};
