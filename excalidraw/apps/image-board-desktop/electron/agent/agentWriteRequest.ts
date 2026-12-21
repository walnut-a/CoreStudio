import { createHash } from "node:crypto";
import type { AgentWriteRequest } from "../room/projectRoomAgentWriter";
import type { AgentBrowserRuntimeViewport } from "../../src/shared/agentBridgeTypes";
import { getPlacementViewportFromRuntimeViewport } from "../../src/app/agent/agentCommandBoardContext";

export const MAX_HTML_ARTIFACT_BYTES = 128 * 1024 * 1024;
export const MAX_MARKDOWN_ARTIFACT_BYTES = 16 * 1024 * 1024;

const canonicalize = (value: unknown): unknown => {
  if (Array.isArray(value)) return value.map(canonicalize);
  if (value && typeof value === "object") {
    return Object.fromEntries(
      Object.entries(value)
        .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
        .map(([key, item]) => [key, canonicalize(item)]),
    );
  }
  return value;
};

const withoutImageReadMetadata = (value: unknown) => {
  if (!value || typeof value !== "object" || Array.isArray(value)) return value;
  const {
    fileId: _id,
    createdAt: _createdAt,
    ...content
  } = value as Record<string, unknown>;
  return content;
};

export const parseAgentWriteRequest = (
  command: string,
  body: Record<string, unknown>,
): AgentWriteRequest | undefined => {
  const { requestId, ...content } = body;
  if (requestId === undefined) return undefined;
  if (
    typeof requestId !== "string" ||
    !/^[a-zA-Z0-9][a-zA-Z0-9._:-]{0,127}$/.test(requestId)
  ) {
    throw Object.assign(
      new Error(
        "requestId must contain 1–128 letters, digits, dots, underscores, colons or hyphens.",
      ),
      { code: "BAD_REQUEST" },
    );
  }
  const normalized =
    command === "scene.addImage" ||
    (command === "scene.deliverArtifact" && body.format === "image")
      ? {
          ...(withoutImageReadMetadata(content) as Record<string, unknown>),
          ...(Array.isArray(content.files)
            ? { files: content.files.map(withoutImageReadMetadata) }
            : {}),
        }
      : content;
  return {
    id: requestId,
    fingerprint: createHash("sha256")
      .update(JSON.stringify(canonicalize({ command, content: normalized })))
      .digest("hex"),
  };
};

export const parseArtifactWriteRequest = (
  body: Record<string, unknown>,
  viewport: AgentBrowserRuntimeViewport | undefined,
  assertActive: () => void,
): AgentWriteRequest => {
  assertActive();
  const { task, artifactId, format } = body;
  const request = parseAgentWriteRequest("scene.deliverArtifact", body);
  if (
    !request ||
    typeof task !== "string" ||
    !task.trim() ||
    task.length > 80 ||
    /[\r\n]/.test(task) ||
    typeof artifactId !== "string" ||
    !artifactId.trim() ||
    artifactId.length > 128 ||
    (format !== "image" && format !== "markdown" && format !== "html") ||
    (format !== "image" &&
      (typeof body.text !== "string" ||
        Buffer.byteLength(body.text) >
          (format === "html"
            ? MAX_HTML_ARTIFACT_BYTES
            : MAX_MARKDOWN_ARTIFACT_BYTES))) ||
    body.files !== undefined ||
    body.elementId !== undefined ||
    body.expectedVersion !== undefined ||
    body.dryRun !== undefined
  ) {
    throw Object.assign(
      new Error("每次投递需要一个成品、任务名、产物标识和请求 ID。"),
      { code: "BAD_REQUEST" },
    );
  }
  return {
    ...request,
    delivery: {
      task: task.trim(),
      artifactId: artifactId.trim(),
      fingerprint: request.fingerprint,
      viewport: getPlacementViewportFromRuntimeViewport(viewport),
      assertActive,
    },
  };
};
