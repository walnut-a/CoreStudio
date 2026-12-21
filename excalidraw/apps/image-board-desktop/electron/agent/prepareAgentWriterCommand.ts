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
      if (
        typeof payload.text !== "string" ||
        !payload.text.trim() ||
        Buffer.byteLength(payload.text) > MAX_HTML_ARTIFACT_BYTES
      )
        throw new Error("HTML 源码无效或超过 128 MiB");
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
      const version = htmlVersion(payload.text);
      const element = target
        ? newElementWith(target, {
            customData: {
              ...target.customData,
              ...(explicitName ? { presentationName: explicitName } : {}),
              htmlVersion: version,
              size: Buffer.byteLength(payload.text),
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
              size: Buffer.byteLength(payload.text),
            },
          });
      return {
        type: "agent-writer.prepared",
        elements: target
          ? [element]
          : assignRoomIndices(context.scene.elements, [element]),
        htmlWrite: {
          asset,
          source: payload.text,
          name: target ? explicitName : name,
          expectedVersion: update ? payload.expectedVersion : undefined,
        },
        result: {
          asset,
          elementId: element.id,
          version,
          ...(update ? { replacedElementCount: 1 } : {}),
        },
      };
    }
    const bundle = await readProjectBundle(project.projectPath);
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
          ...bundle,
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
