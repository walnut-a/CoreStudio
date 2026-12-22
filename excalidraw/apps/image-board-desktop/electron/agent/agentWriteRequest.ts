import { createHash, type Hash } from "node:crypto";
import type { AgentWriteRequest } from "../room/projectRoomAgentWriter";
import type { AgentBrowserRuntimeViewport } from "../../src/shared/agentBridgeTypes";
import { getPlacementViewportFromRuntimeViewport } from "../../src/app/agent/agentCommandBoardContext";

export const MAX_HTML_ARTIFACT_BYTES = 128 * 1024 * 1024;
export const MAX_MARKDOWN_ARTIFACT_BYTES = 16 * 1024 * 1024;

// Zero-allocation streaming canonical JSON hasher: produces a deterministic
// SHA-256 digest without allocating multi-megabyte intermediate JSON strings.
const updateCanonicalHash = (hash: Hash, value: unknown): void => {
  if (value === null || value === undefined) {
    hash.update("null");
    return;
  }
  const type = typeof value;
  if (type === "string") {
    const str = value as string;
    if (str.length > 65_536) {
      // Hash large strings directly with length framing (avoids multi-MB JSON escaping).
      hash.update(`"__str:${str.length}:`);
      hash.update(str);
      hash.update('"');
    } else {
      hash.update(JSON.stringify(str));
    }
    return;
  }
  if (type === "number" || type === "boolean") {
    hash.update(JSON.stringify(value));
    return;
  }
  if (Array.isArray(value)) {
    hash.update("[");
    for (let i = 0; i < value.length; i += 1) {
      if (i > 0) hash.update(",");
      updateCanonicalHash(hash, value[i]);
    }
    hash.update("]");
    return;
  }
  if (type === "object") {
    const record = value as Record<string, unknown>;
    const keys = Object.keys(record).sort();
    hash.update("{");
    let written = 0;
    for (let i = 0; i < keys.length; i += 1) {
      const key = keys[i];
      const item = record[key];
      if (item === undefined) continue;
      if (written > 0) hash.update(",");
      hash.update(JSON.stringify(key));
      hash.update(":");
      updateCanonicalHash(hash, item);
      written += 1;
    }
    hash.update("}");
  }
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

interface LocalArtifactHint {
  format?: unknown;
  sourcePath?: unknown;
  sha256?: unknown;
  byteLength?: unknown;
}

const getLocalArtifactHint = (value: unknown): LocalArtifactHint | null => {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const hint = value as LocalArtifactHint;
  if (
    (hint.format === "html" ||
      hint.format === "markdown" ||
      hint.format === "image") &&
    typeof hint.sourcePath === "string" &&
    typeof hint.sha256 === "string" &&
    typeof hint.byteLength === "number"
  ) {
    return hint;
  }
  return null;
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
  const localArtifact = getLocalArtifactHint(content.localArtifact);
  let normalized: Record<string, unknown>;
  if (localArtifact) {
    const {
      localArtifact: _la,
      localSourcePath: _lsp,
      localContentHash: _lch,
      fileId: _id,
      createdAt: _createdAt,
      text: _text,
      dataBase64: _b64,
      ...rest
    } = content;
    normalized = {
      ...rest,
      contentSha256: localArtifact.sha256,
    };
  } else if (
    command === "scene.addImage" ||
    (command === "scene.deliverArtifact" && body.format === "image")
  ) {
    normalized = {
      ...(withoutImageReadMetadata(content) as Record<string, unknown>),
      ...(Array.isArray(content.files)
        ? { files: content.files.map(withoutImageReadMetadata) }
        : {}),
    };
  } else {
    normalized = content;
  }
  const hash = createHash("sha256");
  updateCanonicalHash(hash, { command, content: normalized });
  return {
    id: requestId,
    fingerprint: hash.digest("hex"),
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
  const localArtifact = getLocalArtifactHint(body.localArtifact);
  const hasValidTextPayload =
    format === "image"
      ? true
      : format === "html" && localArtifact?.format === "html"
      ? typeof localArtifact.byteLength === "number" &&
        localArtifact.byteLength > 0 &&
        localArtifact.byteLength <= MAX_HTML_ARTIFACT_BYTES
      : typeof body.text === "string" &&
        Buffer.byteLength(body.text) <=
          (format === "html"
            ? MAX_HTML_ARTIFACT_BYTES
            : MAX_MARKDOWN_ARTIFACT_BYTES);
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
    !hasValidTextPayload ||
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
