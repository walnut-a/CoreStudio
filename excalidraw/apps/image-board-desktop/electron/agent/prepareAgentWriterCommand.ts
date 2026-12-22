import { randomUUID } from "node:crypto";
import { newEmbeddableElement, newElementWith } from "@excalidraw/element";
import type { ExcalidrawElement } from "@excalidraw/element/types";
import { htmlVersion } from "../project/agentHtmlWrite";
import {
  presentationAssetFromLink,
  PRESENTATION_LINK_PREFIX,
} from "../../src/shared/htmlPresentation";
import {
  assignRoomIndices,
  handleAgentWriteCommand,
} from "../../src/app/agent/agentCommandWriteRuntime";
import type { ParseAgentDiagram } from "../../src/app/agent/agentDiagramCompiler";
import type { DesktopProjectBundle } from "../../src/shared/desktopBridgeTypes";

import { MAX_HTML_ARTIFACT_BYTES } from "./agentWriteRequest";
import type { LocalBridgeServerOptions } from "./localBridgeServer";

export const createPrepareAgentWriterCommand =
  ({
    readProjectBundle,
    parseDiagram,
  }: {
    readProjectBundle: (
      projectPath: string,
    ) => Promise<Omit<DesktopProjectBundle, "projectPath">>;
    parseDiagram?: ParseAgentDiagram;
  }): NonNullable<LocalBridgeServerOptions["prepareAgentWriterCommand"]> =>
  async ({ command, project, payload, context }) => {
    if (command === "scene.addPrompt" && payload.format === "html") {
      const localHtml =
        payload.localArtifact &&
        typeof payload.localArtifact === "object" &&
        (payload.localArtifact as { format?: unknown }).format === "html" &&
        typeof (payload.localArtifact as { sourcePath?: unknown }).sourcePath ===
          "string" &&
        typeof (payload.localArtifact as { sha256?: unknown }).sha256 ===
          "string" &&
        typeof (payload.localArtifact as { byteLength?: unknown }).byteLength ===
          "number"
          ? (payload.localArtifact as {
              format: "html";
              sourcePath: string;
              sha256: string;
              byteLength: number;
            })
          : null;
      let version: string;
      let size: number;
      if (localHtml) {
        if (
          localHtml.byteLength <= 0 ||
          localHtml.byteLength > MAX_HTML_ARTIFACT_BYTES
        ) {
          throw new Error("HTML 源码无效或超过 128 MiB");
        }
        version = localHtml.sha256;
        size = localHtml.byteLength;
      } else {
        if (
          typeof payload.text !== "string" ||
          !payload.text.trim() ||
          Buffer.byteLength(payload.text) > MAX_HTML_ARTIFACT_BYTES
        ) {
          throw new Error("HTML 源码无效或超过 128 MiB");
        }
        version = htmlVersion(payload.text);
        size = Buffer.byteLength(payload.text);
      }
      const existing = context.scene
        .elements as unknown as readonly ExcalidrawElement[];
      const update = payload.elementId !== undefined;
      const target = update
        ? existing.find((el) => el.id === payload.elementId && !el.isDeleted)
        : undefined;
      const previous = presentationAssetFromLink(target?.link);
      if (
        update &&
        (!target || !previous || typeof payload.expectedVersion !== "string")
      )
        throw new Error("更新需要有效的 HTML 卡片及预期版本");
      const explicitName =
        typeof payload.name === "string" && payload.name.trim()
          ? payload.name.trim().slice(0, 120)
          : undefined;
      const name = explicitName ?? "Presentation.html";
      const asset = previous ?? "presentation-" + randomUUID() + ".html";
      const element = target
        ? newElementWith(target, {
            customData: {
              ...target.customData,
              ...(explicitName ? { presentationName: explicitName } : {}),
              htmlVersion: version,
              size,
            },
          })
        : newEmbeddableElement({
            type: "embeddable",
            x: 0,
            y: existing.reduce(
              (max, el) =>
                el.isDeleted ? max : Math.max(max, el.y + el.height + 20),
              0,
            ),
            width: 640,
            height: 400,
            link: PRESENTATION_LINK_PREFIX + asset,
            strokeColor: "transparent",
            roughness: 0,
            customData: {
              presentationName: name,
              htmlVersion: version,
              size,
            },
          });
      return {
        type: "agent-writer.prepared",
        elements: target
          ? [element]
          : assignRoomIndices(context.scene.elements, [element]),
        htmlWrite: {
          asset,
          ...(localHtml
            ? {
                sourcePath: localHtml.sourcePath,
                sourceHash: version,
                byteLength: size,
              }
            : { source: payload.text as string }),
          name: target ? explicitName : name,
          expectedVersion: update ? (payload.expectedVersion as string) : undefined,
        },
        result: {
          asset,
          elementId: element.id,
          version,
          ...(update ? { replacedElementCount: 1 } : {}),
        },
      };
    }
    // Only scene.addDiagram validates referenced image fileIds against imageRecords.
    // Skip redundant full bundle disk reads for image/prompt writes.
    const imageRecords =
      command === "scene.addDiagram"
        ? (await readProjectBundle(project.projectPath)).imageRecords
        : {};
    const result = await handleAgentWriteCommand(
      {
        requestId: `bridge:${context.sessionId}`,
        command,
        payload: {
          ...payload,
          projectRoomAgentWriter: context,
        },
      },
      {
        project: {
          projectPath: project.projectPath,
          imageRecords,
        },
        deps: {
          ...(parseDiagram ? { parseDiagram } : {}),
        },
      },
    );
    if (!result.handled) {
      throw Object.assign(
        new Error(`Unsupported direct Agent writer command: ${command}`),
        { code: "CAPABILITY_UNAVAILABLE" },
      );
    }
    return result.value;
  };
