import { parsePreviewTarget } from "../../src/shared/agentDiagramPreview";
import { readFile as fsReadFile } from "node:fs/promises";
import { createHash, randomUUID } from "node:crypto";
import path from "node:path";
import { IMAGE_FILE_EXTENSIONS } from "../../src/shared/imageFormatProtocol";

import {
  AGENT_BRIDGE_PROTOCOL_VERSION,
  AGENT_HTTP_ROUTES,
  createAgentError,
  createAgentOk,
  isAgentErrorCode,
} from "../../src/shared/agentBridgeTypes";
import { AGENT_INTEGRATION_VERSION } from "../../src/shared/agentIntegrationContract";
import { getPersistedImageAssetIntegrityError } from "../../src/shared/projectRecordIntegrity";
import { DESKTOP_APP_VERSION } from "../appVersion";
import {
  inspectImageDimensions,
  readLocalImagePayload,
} from "./localImagePayload";
import {
  MAX_HTML_ARTIFACT_BYTES,
  MAX_MARKDOWN_ARTIFACT_BYTES,
} from "./agentWriteRequest";
import { getAgentSessionPath } from "./sessionPaths";

import type { AgentEnvelope } from "../../src/shared/agentBridgeTypes";
import type { ImportedImagePayload } from "../../src/shared/desktopBridgeTypes";
import type { LocalImagePayloadOptions } from "./localImagePayload";

type OutputMode = "human" | "json" | "jsonl";

interface CliWritable {
  write: (chunk: string) => unknown;
}

interface CliFetchInit {
  method?: string;
  headers?: Record<string, string>;
  body?: string;
}

interface CliFetchResponse {
  json: () => Promise<unknown>;
}

type CliFetch = (url: string, init?: CliFetchInit) => Promise<CliFetchResponse>;

export interface CliRuntimeOptions {
  stdout: CliWritable;
  stderr: CliWritable;
  env?: NodeJS.ProcessEnv;
  executablePath?: string;
  fetch?: CliFetch;
  readFile?: (filePath: string, encoding: "utf8") => Promise<string>;
  readImageFile?: (filePath: string) => Promise<Buffer>;
  diagramSource?: string;
  markdownSource?: string;
  readImagePayload?: (filePath: string) => Promise<ImportedImagePayload>;
  now?: () => Date;
  randomId?: () => string;
  platform?: NodeJS.Platform;
  homeDir?: string;
}

interface BridgeSession {
  baseUrl: string;
  projectToken: string;
  participantIssuerToken?: string;
}

interface CliCommand {
  route?: string;
  method?: "GET" | "POST";
  body?: Record<string, unknown>;
  imagePaths?: string[];
  diagramSourcePath?: string;
  markdownSourcePath?: string;
  local?: (
    bridge: BridgeSession,
    options: CliRuntimeOptions,
  ) => AgentEnvelope<unknown>;
  transformEnvelope?: (
    envelope: AgentEnvelope<unknown>,
    bridge: BridgeSession,
  ) => AgentEnvelope<unknown>;
  formatHuman?: (data: unknown) => string;
  requiresParticipantIssuer?: boolean;
}

type CliParticipant =
  | { sessionRef: string }
  | { threadId: string; displayLabel: string };

interface ParsedArgs {
  flags: Record<string, string>;
  boolFlags: Set<string>;
  positionals: string[];
}

const bridgeUnavailableEnvelope = () =>
  createAgentError(
    "BRIDGE_UNAVAILABLE",
    "CoreStudio is not running or Agent Bridge is not enabled.",
    {
      hint: "启动 CoreStudio 客户端并确认设置中的 Agent Bridge 已开启，或启动无头 SyncKernel 后重试。",
    },
  );

const discoveredBridgeUnavailableEnvelope = (
  bridge: BridgeSession,
  error: unknown,
  requestId?: string,
) =>
  createAgentError(
    "BRIDGE_UNAVAILABLE",
    requestId
      ? "The write response was not received. Its outcome is unknown. Retry only with the same --request-id in the same project room; after reconnecting or restarting, inspect the Board before writing again."
      : "CoreStudio session was discovered, but the CLI could not connect to its local Agent Bridge. If the current Agent uses a network sandbox, allow this command to access localhost and retry once.",
    {
      baseUrl: bridge.baseUrl,
      sessionDiscovered: true,
      cause: getErrorMessage(error),
      ...(requestId
        ? {
            writeStatus: {
              requestId,
              accepted: "unknown",
              persisted: "unknown",
            },
          }
        : {}),
    },
  );

const badRequestEnvelope = (message: string) =>
  createAgentError("BAD_REQUEST", message);

const commandFailedEnvelope = (message: string, details?: unknown) =>
  createAgentError("COMMAND_FAILED", message, details);

const isObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

const isEnvelope = (value: unknown): value is AgentEnvelope<never> =>
  isObject(value) && "ok" in value;

const isAgentEnvelope = (value: unknown): value is AgentEnvelope<unknown> => {
  if (!isObject(value)) {
    return false;
  }

  if (value.ok === true) {
    return "data" in value;
  }

  if (value.ok !== false || !isObject(value.error)) {
    return false;
  }

  return (
    isAgentErrorCode(value.error.code) &&
    typeof value.error.message === "string"
  );
};

const hasFlag = (argv: readonly string[], flag: string) => argv.includes(flag);

const getOutputMode = (argv: readonly string[]): OutputMode => {
  if (hasFlag(argv, "--jsonl")) {
    return "jsonl";
  }
  if (hasFlag(argv, "--json")) {
    return "json";
  }
  return "human";
};

const normalizeBaseUrl = (baseUrl: string) => baseUrl.replace(/\/+$/, "");

const shellQuote = (value: string) => `'${value.replace(/'/g, `'\\''`)}'`;

const getErrorMessage = (error: unknown) =>
  error instanceof Error ? error.message : String(error);

const CLI_HELP_TEXT = `CoreStudio CLI

Usage: corestudio <tool> <command> [options]

Tools:
  mcp     Serve local MCP tools over stdio
  agent   Connect this local Agent conversation to CoreStudio
  read    Read project and bridge state
  board   Connect a stable Board page to the current Agent conversation
  write   Deliver an artifact or write images, notes, presentations and diagrams
  edit    Locate or select scene content
  generate Generate content with an explicitly authorized CoreStudio capability
  bash    Print shell integration helpers

Global options:
  -v, --version   Print CoreStudio and integration versions
  -h, --help      Print this help
  --json          Print a JSON envelope
  --jsonl         Print a JSON Lines envelope
  --agent-session Use a Bridge-issued local Agent session

Open projects:
  read capabilities --json reports openProject support on compatible runtimes.
  read status --agent-session <sessionRef> --json reports projectRoom.storage.
  Bridge ready does not mean project files are saved or free of conflicts.
  Use read health for asset diagnostics; resolve file conflicts in CoreStudio.

Examples:
  corestudio agent connect --json
  corestudio read context --json
  corestudio read projects --json
  corestudio read board-url --json
  corestudio read board-url --project /path/to/project --json
  corestudio board claim --stable-board-id <id> --page-nonce <nonce> --json
  corestudio generate image --prompt "..." --count 1 --json
  corestudio write image ./generated-a.png ./generated-b.png --source-type generated --origin agent-board --prompt "..." --json
  corestudio write image ./searched.png --source-type imported --json
  corestudio write artifact --file ./report.md --task "方案评审" --agent-session <sessionRef> --json
  corestudio write html --file <path> --request-id <id> [--name <name>] [--element-id <id> --expected-version <sha256>]
  corestudio write markdown --file ./notes.md --json
  corestudio write prompt --text "..." --request-id <unique-write-id> --json
  corestudio write diagram --format mermaid --file ./process.mmd --anchor auto --json
  corestudio edit locate --file-id <file-id> --json
`;

const getVersionData = () => ({
  appVersion: DESKTOP_APP_VERSION,
  integrationVersion: AGENT_INTEGRATION_VERSION,
  bridgeProtocolVersion: AGENT_BRIDGE_PROTOCOL_VERSION,
});

const formatVersionHuman = () =>
  `CoreStudio ${DESKTOP_APP_VERSION} (Agent integration ${AGENT_INTEGRATION_VERSION}, bridge protocol ${AGENT_BRIDGE_PROTOCOL_VERSION})`;

const parseArgs = (
  tokens: readonly string[],
  config: {
    valueFlags?: readonly string[];
    boolFlags?: readonly string[];
  } = {},
): ParsedArgs | AgentEnvelope<never> => {
  const valueFlags = new Set(config.valueFlags ?? []);
  const boolFlags = new Set(["--json", "--jsonl", ...(config.boolFlags ?? [])]);
  const parsed: ParsedArgs = {
    flags: {},
    boolFlags: new Set<string>(),
    positionals: [],
  };

  for (let index = 0; index < tokens.length; index++) {
    const token = tokens[index];
    if (!token.startsWith("--")) {
      parsed.positionals.push(token);
      continue;
    }

    if (boolFlags.has(token)) {
      parsed.boolFlags.add(token);
      continue;
    }

    if (!valueFlags.has(token)) {
      return badRequestEnvelope(`Unknown flag: ${token}`);
    }

    const value = tokens[index + 1];
    if (!value || value.startsWith("--")) {
      return badRequestEnvelope(`${token} requires a value.`);
    }

    parsed.flags[token] = value;
    index++;
  }

  return parsed;
};

const expectNoPositionals = (
  commandName: string,
  parsed: ParsedArgs,
): AgentEnvelope<never> | null => {
  if (parsed.positionals.length > 0) {
    return badRequestEnvelope(
      `${commandName} does not accept positional arguments.`,
    );
  }
  return null;
};

const requiredString = (
  value: string | undefined,
  message: string,
): string | AgentEnvelope<never> => {
  if (!value || !value.trim()) {
    return badRequestEnvelope(message);
  }
  return value;
};

const parseCsvFlag = (
  value: string | undefined,
  flagName: string,
): string[] | undefined | AgentEnvelope<never> => {
  if (value === undefined) {
    return undefined;
  }

  const values = Array.from(
    new Set(
      value
        .split(",")
        .map((item) => item.trim())
        .filter(Boolean),
    ),
  );
  if (!values.length) {
    return badRequestEnvelope(`${flagName} must include at least one value.`);
  }
  return values;
};

const parseFileIdsFlag = (
  value: string | undefined,
): string[] | undefined | AgentEnvelope<never> =>
  parseCsvFlag(value, "--file-ids");

const parseReferenceIdsFlag = (
  value: string | undefined,
  flagName: "--reference-file-ids" | "--reference-element-ids",
): string[] | undefined | AgentEnvelope<never> => parseCsvFlag(value, flagName);

const parseCommand = (
  argv: readonly string[],
): CliCommand | AgentEnvelope<never> => {
  const [tool, target] = argv;

  if (tool === "agent" && target === "connect") {
    const parsed = parseArgs(argv.slice(2), {
      valueFlags: ["--host", "--label", "--external-conversation-id"],
    });
    if (isEnvelope(parsed)) {
      return parsed;
    }
    const positionalsError = expectNoPositionals("agent connect", parsed);
    if (positionalsError) {
      return positionalsError;
    }
    const label = parsed.flags["--label"]?.trim();
    return {
      route: AGENT_HTTP_ROUTES.agentSession,
      method: "POST",
      requiresParticipantIssuer: true,
      body: {
        displayLabel: label || "Agent",
        ...(parsed.flags["--external-conversation-id"]?.trim()
          ? {
              externalConversationId:
                parsed.flags["--external-conversation-id"].trim(),
            }
          : {}),
      },
    };
  }

  if (tool === "agent") {
    return badRequestEnvelope("agent requires: connect.");
  }

  if (tool === "board" && target === "claim") {
    const parsed = parseArgs(argv.slice(2), {
      valueFlags: ["--stable-board-id", "--page-nonce"],
    });
    if (isEnvelope(parsed)) {
      return parsed;
    }
    const positionalsError = expectNoPositionals("board claim", parsed);
    if (positionalsError) {
      return positionalsError;
    }
    const stableBoardId = parsed.flags["--stable-board-id"];
    const pageNonce = parsed.flags["--page-nonce"];
    if (!stableBoardId || !pageNonce) {
      return badRequestEnvelope(
        "board claim requires --stable-board-id and --page-nonce.",
      );
    }
    return {
      route: AGENT_HTTP_ROUTES.stableBoardSessionClaim,
      method: "POST",
      body: { stableBoardId, pageNonce },
    };
  }

  if (tool === "read") {
    if (target === "preview") {
      const args = parseArgs(argv.slice(2), {
        valueFlags: ["--diagram-id", "--element-ids", "--max-dimension"],
        boolFlags: ["--selection"],
      });
      if (isEnvelope(args)) return args;
      const error = expectNoPositionals("read preview", args);
      if (error) return error;
      const ids = parseFileIdsFlag(args.flags["--element-ids"]);
      if (isEnvelope(ids)) return ids;
      try {
        const body = parsePreviewTarget({
          diagramId: args.flags["--diagram-id"],
          elementIds: ids,
          selectionOnly: args.boolFlags.has("--selection") || undefined,
          maxDimension:
            args.flags["--max-dimension"] === undefined
              ? undefined
              : Number(args.flags["--max-dimension"]),
        });
        return { route: AGENT_HTTP_ROUTES.scenePreview, method: "POST", body };
      } catch (error) {
        return badRequestEnvelope(getErrorMessage(error));
      }
    }
    if (target === "image-paths") {
      const parsed = parseArgs(argv.slice(2), {
        valueFlags: ["--file-ids", "--element-ids"],
        boolFlags: ["--selection", "--all", "--visible"],
      });
      if (isEnvelope(parsed)) {
        return parsed;
      }
      const positionalsError = expectNoPositionals("read image-paths", parsed);
      if (positionalsError) {
        return positionalsError;
      }
      const fileIds = parseFileIdsFlag(parsed.flags["--file-ids"]);
      if (isEnvelope(fileIds)) {
        return fileIds;
      }
      const elementIds = parseFileIdsFlag(parsed.flags["--element-ids"]);
      if (isEnvelope(elementIds)) return elementIds;
      const visible = parsed.boolFlags.has("--visible");
      if (elementIds && !visible)
        return badRequestEnvelope("--element-ids requires --visible.");
      if (
        visible &&
        (parsed.boolFlags.has("--all") ||
          (!elementIds && !parsed.boolFlags.has("--selection")))
      )
        return badRequestEnvelope(
          "--visible requires --element-ids or --selection, without --all.",
        );
      if (
        !fileIds &&
        !elementIds &&
        !parsed.boolFlags.has("--selection") &&
        !parsed.boolFlags.has("--all")
      ) {
        return badRequestEnvelope(
          "read image-paths requires --selection, --file-ids, or --all.",
        );
      }
      return {
        route: AGENT_HTTP_ROUTES.sceneImagePaths,
        method: "POST",
        body: {
          ...(fileIds ? { fileIds } : {}),
          ...(visible ? { visible: true } : {}),
          ...(elementIds ? { elementIds } : {}),
          ...(parsed.boolFlags.has("--selection")
            ? { selectionOnly: true }
            : {}),
          ...(parsed.boolFlags.has("--all") ? { all: true } : {}),
        },
      };
    }

    const readRoutes: Record<
      string,
      {
        route: string;
        method: "GET" | "POST";
        formatHuman?: CliCommand["formatHuman"];
      }
    > = {
      status: { route: AGENT_HTTP_ROUTES.status, method: "GET" },
      capabilities: { route: AGENT_HTTP_ROUTES.capabilities, method: "GET" },
      context: { route: AGENT_HTTP_ROUTES.context, method: "GET" },
      project: { route: AGENT_HTTP_ROUTES.projectCurrent, method: "GET" },
      records: { route: AGENT_HTTP_ROUTES.projectRecords, method: "GET" },
      health: { route: AGENT_HTTP_ROUTES.projectHealth, method: "GET" },
      board: { route: AGENT_HTTP_ROUTES.sceneBoard, method: "GET" },
      scene: { route: AGENT_HTTP_ROUTES.sceneSnapshot, method: "GET" },
      selection: { route: AGENT_HTTP_ROUTES.sceneSelection, method: "GET" },
      projects: {
        route: AGENT_HTTP_ROUTES.boardSession,
        method: "POST",
      },
      "board-url": {
        route: AGENT_HTTP_ROUTES.boardSession,
        method: "POST",
        formatHuman: (data) =>
          isObject(data) && typeof data.boardUrl === "string"
            ? data.boardUrl
            : "OK",
      },
    };
    const route = target ? readRoutes[target] : null;
    if (!route) {
      return badRequestEnvelope(
        "read requires one of: status, capabilities, context, project, projects, records, health, board, scene, selection, image-paths, board-url.",
      );
    }
    const parsed = parseArgs(argv.slice(2), {
      valueFlags: target === "board-url" ? ["--project"] : [],
    });
    if (isEnvelope(parsed)) {
      return parsed;
    }
    const positionalsError = expectNoPositionals(`read ${target}`, parsed);
    if (positionalsError) {
      return positionalsError;
    }
    if (target === "board-url") {
      return {
        ...route,
        body: parsed.flags["--project"]
          ? { projectPath: parsed.flags["--project"] }
          : undefined,
        transformEnvelope: (envelope, bridge) => {
          if (!envelope.ok) {
            return envelope;
          }
          const data = envelope.data;
          if (
            !isObject(data) ||
            typeof data.boardUrl !== "string" ||
            (data.selectionToken !== undefined &&
              typeof data.selectionToken !== "string")
          ) {
            return commandFailedEnvelope(
              "Agent Bridge did not return a stable Board URL or project-selection session.",
            );
          }
          const boardUrl = new URL(data.boardUrl);
          boardUrl.searchParams.delete("projectToken");
          boardUrl.searchParams.delete("token");
          if (typeof data.selectionToken === "string") {
            boardUrl.searchParams.set(
              "projectSelectionToken",
              data.selectionToken as string,
            );
          }
          return {
            ok: true,
            data: {
              boardUrl: boardUrl.toString(),
            },
          };
        },
      };
    }
    if (target === "projects") {
      return {
        ...route,
        body: { listProjects: true },
      };
    }
    return route;
  }

  if (tool === "write" && target === "artifact") {
    const parsed = parseArgs(argv.slice(2), {
      valueFlags: [
        "--file",
        "--task",
        "--artifact-id",
        "--request-id",
        "--prompt",
        "--reference-file-ids",
        "--reference-element-ids",
      ],
    });
    if (isEnvelope(parsed)) return parsed;
    const error = expectNoPositionals("write artifact", parsed);
    if (error) return error;
    const file = requiredString(
      parsed.flags["--file"],
      "write artifact requires --file.",
    );
    if (typeof file !== "string") return file;
    const task = requiredString(
      parsed.flags["--task"],
      "write artifact requires --task.",
    );
    if (typeof task !== "string") return task;
    const ext = path.extname(file).toLowerCase().slice(1);
    const format = ["md", "markdown"].includes(ext)
      ? "markdown"
      : ["html", "htm"].includes(ext)
      ? "html"
      : IMAGE_FILE_EXTENSIONS.some((value) => value === ext)
      ? "image"
      : null;
    if (!format)
      return badRequestEnvelope(
        "Only images, Markdown and HTML are supported for delivery.",
      );
    const imageFlags = [
      "--prompt",
      "--reference-file-ids",
      "--reference-element-ids",
    ].flatMap((flag) => (parsed.flags[flag] ? [flag, parsed.flags[flag]] : []));
    if (format !== "image" && imageFlags.length)
      return badRequestEnvelope("Only image deliveries accept image metadata.");
    const image =
      format === "image"
        ? parseCommand([
            "write",
            "image",
            file,
            "--origin",
            "agent-board",
            ...imageFlags,
          ])
        : undefined;
    if (image && isEnvelope(image)) return image;
    return {
      route: AGENT_HTTP_ROUTES.sceneDeliverArtifact,
      method: "POST",
      ...(format === "image"
        ? { imagePaths: [file] }
        : { markdownSourcePath: file }),
      body: {
        format,
        task,
        sourcePath: path.resolve(file),
        artifactId:
          parsed.flags["--artifact-id"] ??
          createHash("sha256").update(path.resolve(file)).digest("hex"),
        ...(parsed.flags["--request-id"]
          ? { requestId: parsed.flags["--request-id"] }
          : {}),
        ...(format === "html" ? { name: path.basename(file) } : {}),
        ...image?.body,
      },
    };
  }

  if (tool === "write" && target === "image") {
    const parsed = parseArgs(argv.slice(2), {
      valueFlags: [
        "--origin",
        "--request-id",
        "--source-type",
        "--prompt",
        "--parent-file-id",
        "--reference-file-ids",
        "--reference-element-ids",
      ],
      boolFlags: ["--dry-run"],
    });
    if (isEnvelope(parsed)) {
      return parsed;
    }
    if (!parsed.positionals.length) {
      return badRequestEnvelope(
        "write image requires at least one image path.",
      );
    }
    const imagePaths = parsed.positionals.map((value) =>
      requiredString(value, "write image requires an image path."),
    );
    const invalidImagePath = imagePaths.find(
      (value): value is AgentEnvelope<never> => typeof value !== "string",
    );
    if (invalidImagePath) {
      return invalidImagePath;
    }
    const referenceFileIds = parseReferenceIdsFlag(
      parsed.flags["--reference-file-ids"],
      "--reference-file-ids",
    );
    if (isEnvelope(referenceFileIds)) {
      return referenceFileIds;
    }
    const referenceElementIds = parseReferenceIdsFlag(
      parsed.flags["--reference-element-ids"],
      "--reference-element-ids",
    );
    if (isEnvelope(referenceElementIds)) {
      return referenceElementIds;
    }
    return {
      route: AGENT_HTTP_ROUTES.sceneAddImage,
      method: "POST",
      imagePaths: imagePaths as string[],
      body: {
        sourceType: parsed.flags["--source-type"] ?? "generated",
        ...(parsed.flags["--request-id"]
          ? { requestId: parsed.flags["--request-id"] }
          : {}),
        ...(parsed.flags["--origin"]
          ? { generationOrigin: parsed.flags["--origin"] }
          : {}),
        ...(parsed.flags["--prompt"]
          ? { prompt: parsed.flags["--prompt"] }
          : {}),
        ...(parsed.flags["--parent-file-id"]
          ? { parentFileId: parsed.flags["--parent-file-id"] }
          : {}),
        ...(referenceFileIds ? { referenceFileIds } : {}),
        ...(referenceElementIds ? { referenceElementIds } : {}),
        ...(parsed.boolFlags.has("--dry-run") ? { dryRun: true } : {}),
      },
    };
  }

  if (tool === "generate" && target === "image") {
    const parsed = parseArgs(argv.slice(2), {
      valueFlags: [
        "--prompt",
        "--count",
        "--reference-file-ids",
        "--reference-element-ids",
      ],
    });
    if (isEnvelope(parsed)) {
      return parsed;
    }
    const positionalsError = expectNoPositionals("generate image", parsed);
    if (positionalsError) {
      return positionalsError;
    }
    const prompt = requiredString(
      parsed.flags["--prompt"],
      "generate image requires --prompt.",
    );
    if (typeof prompt !== "string") {
      return prompt;
    }
    const rawCount = parsed.flags["--count"];
    const count = rawCount === undefined ? 1 : Number(rawCount);
    if (!Number.isInteger(count) || count <= 0) {
      return badRequestEnvelope(
        "generate image --count must be a positive integer.",
      );
    }
    const referenceFileIds = parseReferenceIdsFlag(
      parsed.flags["--reference-file-ids"],
      "--reference-file-ids",
    );
    if (isEnvelope(referenceFileIds)) {
      return referenceFileIds;
    }
    const referenceElementIds = parseReferenceIdsFlag(
      parsed.flags["--reference-element-ids"],
      "--reference-element-ids",
    );
    if (isEnvelope(referenceElementIds)) {
      return referenceElementIds;
    }
    return {
      route: AGENT_HTTP_ROUTES.imageGeneration,
      method: "POST",
      body: {
        prompt: prompt.trim(),
        count,
        ...(referenceFileIds ? { referenceFileIds } : {}),
        ...(referenceElementIds ? { referenceElementIds } : {}),
      },
    };
  }

  if (tool === "generate") {
    return badRequestEnvelope("generate requires: image.");
  }

  if (tool === "write" && target === "html") {
    const parsed = parseArgs(argv.slice(2), {
      valueFlags: [
        "--file",
        "--request-id",
        "--name",
        "--element-id",
        "--expected-version",
      ],
      boolFlags: ["--dry-run"],
    });
    if (isEnvelope(parsed)) return parsed;
    const error = expectNoPositionals("write html", parsed);
    if (error) return error;
    const file = requiredString(
      parsed.flags["--file"],
      "write html requires --file.",
    );
    if (typeof file !== "string") return file;
    if (
      !parsed.flags["--request-id"] ||
      !!parsed.flags["--element-id"] !== !!parsed.flags["--expected-version"]
    )
      return badRequestEnvelope(
        "HTML writes require --request-id. Updates require --element-id and --expected-version together.",
      );
    const isLocalFile = file !== "<mcp>";
    return {
      route: AGENT_HTTP_ROUTES.sceneAddPrompt,
      method: "POST",
      markdownSourcePath: file,
      body: {
        format: "html",
        ...(isLocalFile ? { sourcePath: path.resolve(file) } : {}),
        name:
          parsed.flags["--name"] ??
          (isLocalFile ? path.basename(file) : undefined),
        elementId: parsed.flags["--element-id"],
        expectedVersion: parsed.flags["--expected-version"],
        requestId: parsed.flags["--request-id"],
        ...(parsed.boolFlags.has("--dry-run") ? { dryRun: true } : {}),
      },
    };
  }
  if (tool === "write" && target === "markdown") {
    const parsed = parseArgs(argv.slice(2), {
      valueFlags: ["--file", "--request-id"],
      boolFlags: ["--dry-run"],
    });
    if (isEnvelope(parsed)) return parsed;
    const error = expectNoPositionals("write markdown", parsed);
    if (error) return error;
    const file = requiredString(
      parsed.flags["--file"],
      "write markdown requires --file.",
    );
    if (typeof file !== "string") return file;
    return {
      route: AGENT_HTTP_ROUTES.sceneAddPrompt,
      method: "POST",
      markdownSourcePath: file,
      body: {
        format: "markdown",
        ...(parsed.flags["--request-id"]
          ? { requestId: parsed.flags["--request-id"] }
          : {}),
        ...(parsed.boolFlags.has("--dry-run") ? { dryRun: true } : {}),
      },
    };
  }
  if (tool === "write" && target === "prompt") {
    const parsed = parseArgs(argv.slice(2), {
      valueFlags: ["--text", "--request-id"],
      boolFlags: ["--dry-run"],
    });
    if (isEnvelope(parsed)) {
      return parsed;
    }
    const positionalsError = expectNoPositionals("write prompt", parsed);
    if (positionalsError) {
      return positionalsError;
    }
    const text = requiredString(
      parsed.flags["--text"],
      "write prompt requires --text.",
    );
    if (typeof text !== "string") {
      return text;
    }
    return {
      route: AGENT_HTTP_ROUTES.sceneAddPrompt,
      method: "POST",
      body: {
        text,
        ...(parsed.flags["--request-id"]
          ? { requestId: parsed.flags["--request-id"] }
          : {}),
        ...(parsed.boolFlags.has("--dry-run") ? { dryRun: true } : {}),
      },
    };
  }

  if (tool === "write" && target === "diagram") {
    const parsed = parseArgs(argv.slice(2), {
      valueFlags: [
        "--format",
        "--file",
        "--anchor",
        "--request-id",
        "--replace",
      ],
      boolFlags: ["--dry-run"],
    });
    if (isEnvelope(parsed)) {
      return parsed;
    }
    const positionalsError = expectNoPositionals("write diagram", parsed);
    if (positionalsError) {
      return positionalsError;
    }
    if (!["mermaid", "skeleton"].includes(parsed.flags["--format"] ?? "")) {
      return badRequestEnvelope(
        "write diagram requires --format mermaid or skeleton.",
      );
    }
    const filePath = requiredString(
      parsed.flags["--file"],
      "write diagram requires --file.",
    );
    if (typeof filePath !== "string") {
      return filePath;
    }
    const anchor = parsed.flags["--anchor"] ?? "auto";
    if (anchor !== "auto" && anchor !== "selection" && anchor !== "viewport") {
      return badRequestEnvelope(
        "write diagram --anchor must be auto, selection, or viewport.",
      );
    }
    return {
      route: AGENT_HTTP_ROUTES.sceneAddDiagram,
      method: "POST",
      diagramSourcePath: filePath,
      body: {
        format: parsed.flags["--format"],
        ...(parsed.flags["--replace"]
          ? { replaceDiagramId: parsed.flags["--replace"] }
          : {}),
        ...(!parsed.flags["--replace"] || parsed.flags["--anchor"]
          ? { anchor }
          : {}),
        ...(parsed.flags["--request-id"]
          ? { requestId: parsed.flags["--request-id"] }
          : {}),
        ...(parsed.boolFlags.has("--dry-run") ? { dryRun: true } : {}),
      },
    };
  }

  if (tool === "write") {
    return badRequestEnvelope(
      "write requires one of: artifact, image, prompt, markdown, html, diagram.",
    );
  }

  if (tool === "edit") {
    if (target === "locate") {
      const parsed = parseArgs(argv.slice(2), {
        valueFlags: ["--element-id", "--file-id"],
      });
      if (isEnvelope(parsed)) {
        return parsed;
      }
      const positionalsError = expectNoPositionals("edit locate", parsed);
      if (positionalsError) {
        return positionalsError;
      }
      const elementId = parsed.flags["--element-id"]?.trim();
      const fileId = parsed.flags["--file-id"]?.trim();
      if (!elementId && !fileId) {
        return badRequestEnvelope(
          "edit locate requires --element-id or --file-id.",
        );
      }
      return {
        route: AGENT_HTTP_ROUTES.sceneLocate,
        method: "POST",
        body: {
          ...(elementId ? { elementId } : {}),
          ...(fileId ? { fileId } : {}),
        },
      };
    }

    if (target === "select") {
      const parsed = parseArgs(argv.slice(2), {
        valueFlags: ["--element-ids", "--file-ids"],
      });
      if (isEnvelope(parsed)) {
        return parsed;
      }
      const positionalsError = expectNoPositionals("edit select", parsed);
      if (positionalsError) {
        return positionalsError;
      }
      const elementIds = parseCsvFlag(
        parsed.flags["--element-ids"],
        "--element-ids",
      );
      if (isEnvelope(elementIds)) {
        return elementIds;
      }
      const fileIds = parseFileIdsFlag(parsed.flags["--file-ids"]);
      if (isEnvelope(fileIds)) {
        return fileIds;
      }
      if (!elementIds && !fileIds) {
        return badRequestEnvelope(
          "edit select requires --element-ids or --file-ids.",
        );
      }
      return {
        route: AGENT_HTTP_ROUTES.sceneSelect,
        method: "POST",
        body: {
          ...(elementIds ? { elementIds } : {}),
          ...(fileIds ? { fileIds } : {}),
        },
      };
    }
    return badRequestEnvelope("edit requires one of: locate, select.");
  }

  if (tool === "bash") {
    if (target !== "env" && target !== "examples") {
      return badRequestEnvelope("bash requires one of: env, examples.");
    }
    const parsed = parseArgs(argv.slice(2));
    if (isEnvelope(parsed)) {
      return parsed;
    }
    const positionalsError = expectNoPositionals(`bash ${target}`, parsed);
    if (positionalsError) {
      return positionalsError;
    }
    return {
      local: (bridge, options) => {
        const environment = {
          CORESTUDIO_AGENT_BRIDGE_URL: bridge.baseUrl,
          CORESTUDIO_AGENT_PROJECT_TOKEN: bridge.projectToken,
        };
        const envPrefix = Object.entries(environment)
          .map(([key, value]) => `${key}=${shellQuote(value)}`)
          .join(" ");
        const executable = options.executablePath
          ? `node ${shellQuote(options.executablePath)}`
          : "corestudio";
        const examples = [
          `${envPrefix} ${executable} read context --json`,
          `${envPrefix} ${executable} read selection --json`,
          `${envPrefix} ${executable} read board --json`,
          `${envPrefix} ${executable} read image-paths --selection --json`,
          `${envPrefix} ${executable} read records --json`,
          `${envPrefix} ${executable} read health --json`,
          `${envPrefix} ${executable} write image /absolute/path/to/generated-a.png /absolute/path/to/generated-b.png --source-type generated --origin agent-board --prompt "..." --json`,
          `${envPrefix} ${executable} write image /absolute/path/to/searched.png --source-type imported --json`,
          `${envPrefix} ${executable} write diagram --format mermaid --file /absolute/path/to/process.mmd --anchor auto --json`,
          `${envPrefix} ${executable} edit locate --file-id <fileId> --json`,
          `${envPrefix} ${executable} write prompt --text "..." --json`,
        ];
        return {
          ok: true,
          data:
            target === "env"
              ? {
                  environment,
                  shell: envPrefix,
                }
              : {
                  environment,
                  examples,
                },
        };
      },
      formatHuman: (data) => {
        if (!isObject(data)) {
          return "OK";
        }
        if (typeof data.shell === "string") {
          return data.shell;
        }
        return Array.isArray(data.examples) ? data.examples.join("\n") : "OK";
      },
    };
  }

  return badRequestEnvelope(
    "CoreStudio CLI tools are: agent, read, board, write, edit, generate, bash.",
  );
};

const extractAgentSessionFlag = (
  argv: readonly string[],
): { argv: string[]; sessionRef?: string } | AgentEnvelope<never> => {
  const nextArgv: string[] = [];
  let sessionRef: string | undefined;
  for (let index = 0; index < argv.length; index++) {
    const token = argv[index];
    if (token !== "--agent-session") {
      nextArgv.push(token);
      continue;
    }
    if (sessionRef !== undefined) {
      return badRequestEnvelope("--agent-session may only be provided once.");
    }
    const value = argv[index + 1];
    if (!value || value.startsWith("--")) {
      return badRequestEnvelope("--agent-session requires a value.");
    }
    sessionRef = value.trim();
    if (!sessionRef) {
      return badRequestEnvelope("--agent-session requires a value.");
    }
    index++;
  }
  return { argv: nextArgv, ...(sessionRef ? { sessionRef } : {}) };
};

const defaultReadImagePayload = async (
  filePath: string,
  options: CliRuntimeOptions,
) => {
  const imageOptions: LocalImagePayloadOptions = {
    inspectImage: inspectImageDimensions,
    ...(options.readImageFile ? { readFile: options.readImageFile } : {}),
    ...(options.now ? { now: options.now } : {}),
    ...(options.randomId ? { randomId: options.randomId } : {}),
  };
  return readLocalImagePayload(filePath, imageOptions);
};

const getAddImageMetadataDefaults = (
  command: CliCommand,
  options: CliRuntimeOptions,
) => {
  if (command.route !== AGENT_HTTP_ROUTES.sceneAddImage) {
    return {};
  }

  return {};
};

const normalizeAddImageReferenceIds = (
  value: unknown,
  fieldName: "referenceFileIds" | "referenceElementIds",
): string[] | undefined | AgentEnvelope<never> => {
  if (value === undefined) {
    return undefined;
  }

  const values = Array.isArray(value)
    ? value
    : typeof value === "string"
    ? value.split(",")
    : null;

  if (!values) {
    return badRequestEnvelope(`${fieldName} must be a comma list or array.`);
  }

  const normalized = Array.from(
    new Set(
      values
        .map((item) => (typeof item === "string" ? item.trim() : ""))
        .filter(Boolean),
    ),
  );
  if (!normalized.length) {
    return badRequestEnvelope(`${fieldName} must include at least one value.`);
  }
  return normalized;
};

const normalizeAddImageBody = (
  command: CliCommand,
  body: Record<string, unknown> | undefined,
): Record<string, unknown> | undefined | AgentEnvelope<never> => {
  if (command.route !== AGENT_HTTP_ROUTES.sceneAddImage || !body) {
    return body;
  }

  const referenceFileIds = normalizeAddImageReferenceIds(
    body.referenceFileIds,
    "referenceFileIds",
  );
  if (isEnvelope(referenceFileIds)) {
    return referenceFileIds;
  }
  const referenceElementIds = normalizeAddImageReferenceIds(
    body.referenceElementIds,
    "referenceElementIds",
  );
  if (isEnvelope(referenceElementIds)) {
    return referenceElementIds;
  }

  return {
    ...body,
    ...(referenceFileIds ? { referenceFileIds } : {}),
    ...(referenceElementIds ? { referenceElementIds } : {}),
  };
};

const getPreparedAddImageBodyError = (
  command: CliCommand,
  body: Record<string, unknown> | undefined,
) => {
  if (command.route !== AGENT_HTTP_ROUTES.sceneAddImage) {
    return null;
  }

  const error = getPersistedImageAssetIntegrityError({
    sourceType: body?.sourceType,
    generationOrigin: body?.generationOrigin,
  });
  if (!error) {
    return null;
  }

  if (body?.sourceType === "generated" && !body.generationOrigin) {
    return "write image requires --origin.";
  }

  return error;
};

const prepareRequestBody = async (
  command: CliCommand,
  options: CliRuntimeOptions,
): Promise<Record<string, unknown> | undefined | AgentEnvelope<never>> => {
  const metadataDefaults = getAddImageMetadataDefaults(command, options);
  const hasMetadataDefaults = Object.keys(metadataDefaults).length > 0;
  const commandBody = command.body
    ? { ...metadataDefaults, ...command.body }
    : hasMetadataDefaults
    ? metadataDefaults
    : undefined;
  const normalizedCommandBody = normalizeAddImageBody(command, commandBody);
  if (isEnvelope(normalizedCommandBody)) {
    return normalizedCommandBody;
  }
  const preparedAddImageBodyError = getPreparedAddImageBodyError(
    command,
    normalizedCommandBody,
  );
  if (preparedAddImageBodyError) {
    return badRequestEnvelope(preparedAddImageBodyError);
  }

  const sourcePath = command.markdownSourcePath ?? command.diagramSourcePath;
  if (sourcePath) {
    const type =
      command.body?.format === "html"
        ? "HTML"
        : command.markdownSourcePath
        ? "Markdown"
        : "Diagram";
    const isHtmlSource = type === "HTML";
    const isMarkdownSource = type === "Markdown";
    const maxBytes = isHtmlSource
      ? MAX_HTML_ARTIFACT_BYTES
      : isMarkdownSource
      ? MAX_MARKDOWN_ARTIFACT_BYTES
      : 256 * 1024;
    const maxLabel = isHtmlSource
      ? "128 MiB"
      : isMarkdownSource
      ? "16 MiB"
      : "256 KiB";
    let source: string;
    try {
      if (command.markdownSourcePath && options.markdownSource !== undefined)
        source = options.markdownSource;
      else if (options.diagramSource !== undefined)
        source = options.diagramSource;
      else if (options.readFile)
        source = await options.readFile(sourcePath, "utf8");
      else {
        const bytes = await fsReadFile(sourcePath);
        if (bytes.length > maxBytes)
          return badRequestEnvelope(
            `${type} source file exceeds the ${maxLabel} limit.`,
          );
        try {
          source = new TextDecoder("utf-8", { fatal: true }).decode(bytes);
        } catch {
          return badRequestEnvelope(`${type} source must be valid UTF-8.`);
        }
      }
    } catch (error) {
      const cause = getErrorMessage(error);
      return commandFailedEnvelope(
        `Failed to read ${type.toLowerCase()} source: ${cause}`,
        {
          stage: "read-" + type.toLowerCase() + "-source",
          filePath: sourcePath,
          cause,
        },
      );
    }
    if (!source.trim()) {
      return badRequestEnvelope(`${type} source file must not be empty.`);
    }
    if (Buffer.byteLength(source, "utf8") > maxBytes) {
      return badRequestEnvelope(
        `${type} source file exceeds the ${maxLabel} limit.`,
      );
    }
    return {
      ...(normalizedCommandBody ?? {}),
      ...(command.markdownSourcePath ? { text: source } : { source }),
    };
  }

  if (!command.imagePaths?.length) {
    return normalizedCommandBody;
  }

  const readImagePayload =
    options.readImagePayload ??
    ((filePath: string) => defaultReadImagePayload(filePath, options));
  const imagePayloads: ImportedImagePayload[] = [];
  for (const imagePath of command.imagePaths) {
    try {
      imagePayloads.push(await readImagePayload(imagePath));
    } catch (error) {
      const cause = getErrorMessage(error);
      return commandFailedEnvelope(`Failed to read image payload: ${cause}`, {
        stage: "read-image-payload",
        imagePath,
        cause,
      });
    }
  }

  if (imagePayloads.length === 1) {
    return {
      ...imagePayloads[0],
      ...(normalizedCommandBody ?? {}),
    };
  }

  return {
    ...(normalizedCommandBody ?? {}),
    files: imagePayloads,
  };
};

const readSessionDescriptor = async (
  options: CliRuntimeOptions,
): Promise<BridgeSession | null> => {
  const env = options.env ?? process.env;
  const sessionPath = getAgentSessionPath({
    env,
    platform: options.platform,
    homeDir: options.homeDir,
  });
  const readFile =
    options.readFile ??
    ((filePath: string, encoding: "utf8") =>
      fsReadFile(filePath, { encoding }));

  try {
    const contents = await readFile(sessionPath, "utf8");
    const descriptor = JSON.parse(contents) as {
      bridge?: { baseUrl?: unknown };
      projectToken?: unknown;
      participantIssuerToken?: unknown;
    };
    if (
      typeof descriptor.bridge?.baseUrl !== "string" ||
      typeof descriptor.projectToken !== "string"
    ) {
      return null;
    }
    return {
      baseUrl: normalizeBaseUrl(descriptor.bridge.baseUrl),
      projectToken: descriptor.projectToken,
      ...(typeof descriptor.participantIssuerToken === "string"
        ? { participantIssuerToken: descriptor.participantIssuerToken }
        : {}),
    };
  } catch {
    return null;
  }
};

const discoverBridge = async (
  options: CliRuntimeOptions,
): Promise<BridgeSession | null> => {
  const env = options.env ?? process.env;
  const envBaseUrl = env.CORESTUDIO_AGENT_BRIDGE_URL;
  const envProjectToken = env.CORESTUDIO_AGENT_PROJECT_TOKEN;
  const envParticipantIssuerToken =
    env.CORESTUDIO_AGENT_PARTICIPANT_ISSUER_TOKEN;
  if (
    envBaseUrl &&
    (envProjectToken !== undefined || envParticipantIssuerToken)
  ) {
    return {
      baseUrl: normalizeBaseUrl(envBaseUrl),
      projectToken: envProjectToken ?? "",
      ...(envParticipantIssuerToken
        ? { participantIssuerToken: envParticipantIssuerToken }
        : {}),
    };
  }

  return readSessionDescriptor(options);
};

const requestBridge = async (
  command: CliCommand,
  bridge: BridgeSession,
  fetchImpl: CliFetch,
  body: Record<string, unknown> | undefined,
  participant?: CliParticipant,
): Promise<AgentEnvelope<unknown>> => {
  const init: CliFetchInit = {
    method: command.method,
    headers: {
      Accept: "application/json",
      ...(bridge.projectToken
        ? { Authorization: `Bearer ${bridge.projectToken}` }
        : {}),
    },
  };

  if (body) {
    init.headers = {
      ...init.headers,
      "Content-Type": "application/json",
    };
    init.body = JSON.stringify(body);
  }
  if (participant && "sessionRef" in participant) {
    init.headers = {
      ...init.headers,
      "X-CoreStudio-Agent-Session": participant.sessionRef,
    };
  } else if (bridge.participantIssuerToken && participant) {
    init.headers = {
      ...init.headers,
      "X-CoreStudio-Participant-Issuer": bridge.participantIssuerToken,
      "X-CoreStudio-Participant-Thread": participant.threadId,
      "X-CoreStudio-Participant-Label": encodeURIComponent(
        participant.displayLabel,
      ),
    };
  }
  if (command.requiresParticipantIssuer && bridge.participantIssuerToken) {
    init.headers = {
      ...init.headers,
      "X-CoreStudio-Participant-Issuer": bridge.participantIssuerToken,
    };
  }

  const response = await fetchImpl(`${bridge.baseUrl}${command.route}`, init);
  const invalidWriteResponse = (message: string) =>
    commandFailedEnvelope(
      message,
      typeof body?.requestId === "string"
        ? {
            writeStatus: {
              requestId: body.requestId,
              accepted: "unknown",
              persisted: "unknown",
            },
          }
        : undefined,
    );
  let json: unknown;
  try {
    json = await response.json();
  } catch {
    return invalidWriteResponse("Agent Bridge returned a non-JSON response.");
  }

  if (!isAgentEnvelope(json)) {
    return invalidWriteResponse("Agent Bridge returned an invalid response.");
  }

  if (
    body?.visible === true &&
    command.route === AGENT_HTTP_ROUTES.sceneImagePaths &&
    json.ok
  ) {
    const data = json.data as {
      rendition?: string;
      items?: Array<{ rendition?: string }>;
    } | null;
    if (
      data?.rendition !== "visible" ||
      !Array.isArray(data.items) ||
      data.items.some((item) => item.rendition !== "visible")
    ) {
      return commandFailedEnvelope(
        "当前 CoreStudio 未返回可见参考图，请更新客户端；不会使用原图替代。",
      );
    }
  }
  return json;
};

const writeEnvelope = (
  envelope: AgentEnvelope<unknown>,
  mode: OutputMode,
  stdout: CliWritable,
  stderr: CliWritable,
  formatHuman?: (data: unknown) => string,
) => {
  if (mode === "json" || mode === "jsonl") {
    stdout.write(`${JSON.stringify(envelope)}\n`);
    return;
  }

  if (envelope.ok) {
    stdout.write(`${formatHuman ? formatHuman(envelope.data) : "OK"}\n`);
    return;
  }

  stderr.write(`${envelope.error.code}: ${envelope.error.message}\n`);
};

const finishWithEnvelope = (
  envelope: AgentEnvelope<unknown>,
  mode: OutputMode,
  stdout: CliWritable,
  stderr: CliWritable,
  formatHuman?: (data: unknown) => string,
) => {
  writeEnvelope(envelope, mode, stdout, stderr, formatHuman);
  return envelope.ok ? 0 : 1;
};

export const runCli = async (
  argv: readonly string[],
  options: CliRuntimeOptions,
): Promise<number> => {
  const mode = getOutputMode(argv);
  const [firstArg, ...remainingArgs] = argv;
  if (
    (firstArg === "--version" || firstArg === "-v") &&
    remainingArgs.every((arg) => arg === "--json" || arg === "--jsonl")
  ) {
    return finishWithEnvelope(
      createAgentOk(getVersionData()),
      mode,
      options.stdout,
      options.stderr,
      formatVersionHuman,
    );
  }
  if (
    (firstArg === "--help" || firstArg === "-h") &&
    remainingArgs.length === 0
  ) {
    options.stdout.write(`${CLI_HELP_TEXT}\n`);
    return 0;
  }

  const env = options.env ?? process.env;
  const extractedAgentSession = extractAgentSessionFlag(argv);
  if (isEnvelope(extractedAgentSession)) {
    return finishWithEnvelope(
      extractedAgentSession,
      mode,
      options.stdout,
      options.stderr,
    );
  }
  const effectiveSessionRef =
    extractedAgentSession.sessionRef ??
    (env.CORESTUDIO_AGENT_SESSION?.trim() || undefined);

  // Batch artifact delivery: `write artifact --task "..." file1 file2 ...`
  // or repeated `--file` flags. Single-file invocations fall through unchanged.
  if (
    extractedAgentSession.argv[0] === "write" &&
    extractedAgentSession.argv[1] === "artifact"
  ) {
    const tokens = extractedAgentSession.argv.slice(2);
    const files: string[] = [];
    const passthrough: string[] = [];
    let hasSingleOnlyFlag = false;
    const valueFlags = new Set([
      "--file",
      "--task",
      "--artifact-id",
      "--request-id",
      "--prompt",
      "--reference-file-ids",
      "--reference-element-ids",
    ]);
    for (let i = 0; i < tokens.length; i += 1) {
      const token = tokens[i];
      if (token === "--json" || token === "--jsonl") continue;
      if (token === "--file") {
        const value = tokens[i + 1];
        if (value && !value.startsWith("--")) {
          files.push(value);
          i += 1;
        }
        continue;
      }
      if (token.startsWith("--")) {
        if (token === "--artifact-id" || token === "--request-id") {
          hasSingleOnlyFlag = true;
        }
        passthrough.push(token);
        if (valueFlags.has(token) && i + 1 < tokens.length) {
          passthrough.push(tokens[++i]);
        }
        continue;
      }
      files.push(token);
    }
    if (files.length > 1) {
      if (files.length > 32) {
        return finishWithEnvelope(
          badRequestEnvelope("批量投递单次最多支持 32 个文件。"),
          mode,
          options.stdout,
          options.stderr,
        );
      }
      if (hasSingleOnlyFlag) {
        return finishWithEnvelope(
          badRequestEnvelope(
            "批量投递多个文件时不能指定单个 --artifact-id 或 --request-id。",
          ),
          mode,
          options.stdout,
          options.stderr,
        );
      }
      const results: Array<{
        file: string;
        ok: boolean;
        data?: unknown;
        error?: unknown;
      }> = [];
      let delivered = 0;
      let unchanged = 0;
      let failed = 0;
      let frameId: string | undefined;
      const linkedDirectories = new Set<string>();
      for (const file of files) {
        let itemOut = "";
        await runCli(
          [
            "write",
            "artifact",
            "--file",
            file,
            ...passthrough,
            ...(effectiveSessionRef
              ? ["--agent-session", effectiveSessionRef]
              : []),
            "--json",
          ],
          {
            ...options,
            stdout: {
              write: (chunk) => {
                itemOut += chunk;
              },
            },
            stderr: {
              write: (chunk) => {
                itemOut += chunk;
              },
            },
          },
        );
        const parsedItem = JSON.parse(itemOut) as AgentEnvelope<
          Record<string, unknown>
        >;
        if (parsedItem.ok) {
          if (parsedItem.data?.unchanged === true) unchanged += 1;
          else delivered += 1;
          if (typeof parsedItem.data?.frameId === "string") {
            frameId = parsedItem.data.frameId;
          }
          if (typeof parsedItem.data?.linkedDirectory === "string") {
            linkedDirectories.add(parsedItem.data.linkedDirectory);
          }
          results.push({ file, ok: true, data: parsedItem.data });
        } else {
          failed += 1;
          results.push({ file, ok: false, error: parsedItem.error });
        }
      }
      const summary = {
        total: files.length,
        delivered,
        unchanged,
        failed,
        ...(frameId ? { frameId } : {}),
        linkedDirectories: [...linkedDirectories],
        results,
      };
      return finishWithEnvelope(
        failed === 0
          ? createAgentOk(summary)
          : createAgentError(
              "COMMAND_FAILED",
              `批量投递部分失败：成功 ${delivered + unchanged}/${files.length}，失败 ${failed}。`,
              summary,
            ),
        mode,
        options.stdout,
        options.stderr,
      );
    }
  }

  const command = parseCommand(extractedAgentSession.argv);
  if (isEnvelope(command)) {
    return finishWithEnvelope(command, mode, options.stdout, options.stderr);
  }

  const bridge = await discoverBridge(options);
  const globalFetch = (globalThis as typeof globalThis & { fetch?: CliFetch })
    .fetch;
  const fetchImpl = options.fetch ?? globalFetch?.bind(globalThis);
  if (!bridge) {
    return finishWithEnvelope(
      bridgeUnavailableEnvelope(),
      mode,
      options.stdout,
      options.stderr,
    );
  }

  if (command.local) {
    return finishWithEnvelope(
      command.local(bridge, options),
      mode,
      options.stdout,
      options.stderr,
      command.formatHuman,
    );
  }

  if (!fetchImpl) {
    return finishWithEnvelope(
      bridgeUnavailableEnvelope(),
      mode,
      options.stdout,
      options.stderr,
    );
  }

  if (!command.route || !command.method) {
    return finishWithEnvelope(
      commandFailedEnvelope("CoreStudio CLI command is not routable."),
      mode,
      options.stdout,
      options.stderr,
    );
  }

  // Never read a candidate file for a closed page or an older Bridge. Pin
  // the target across the file read, even if the agent changes projects.
  if (command.route === AGENT_HTTP_ROUTES.sceneDeliverArtifact) {
    const sessionRef = effectiveSessionRef;
    const inactive = createAgentError(
      "AGENT_TARGET_REQUIRED",
      "当前对话没有在线的内嵌画布，自动投递已停止。",
      {
        hint: "请确认已调用 agent_connect 与 board_claim（或传入 --agent-session / 设置 CORESTUDIO_AGENT_SESSION），并保持画布在线。",
      },
    );
    if (!sessionRef)
      return finishWithEnvelope(inactive, mode, options.stdout, options.stderr);
    const status = await requestBridge(
      { method: "GET", route: AGENT_HTTP_ROUTES.status },
      bridge,
      fetchImpl,
      undefined,
      { sessionRef },
    ).catch((error) => discoveredBridgeUnavailableEnvelope(bridge, error));
    if (!status.ok)
      return finishWithEnvelope(status, mode, options.stdout, options.stderr);
    const data = status.data as {
      localFileTransfer?: boolean;
      autoDelivery?: { active?: boolean };
      currentProject?: { agentRoomId?: string };
    };
    const roomId = data?.currentProject?.agentRoomId;
    if (data?.autoDelivery?.active !== true || !roomId)
      return finishWithEnvelope(inactive, mode, options.stdout, options.stderr);
    command.body = { ...command.body, roomId };
    // Fast-path: let the local SyncKernel read directly from disk instead of
    // inflating multi-megabyte files into HTTP JSON/Base64 payloads.
    if (
      data.localFileTransfer === true &&
      !options.readFile &&
      options.markdownSource === undefined &&
      !options.readImageFile &&
      !options.readImagePayload
    ) {
      delete command.imagePaths;
      delete command.markdownSourcePath;
    }
  } else if (
    command.route === AGENT_HTTP_ROUTES.sceneAddPrompt &&
    command.body?.format === "html" &&
    typeof command.body.sourcePath === "string" &&
    !options.readFile &&
    options.markdownSource === undefined
  ) {
    const status = await requestBridge(
      { method: "GET", route: AGENT_HTTP_ROUTES.status },
      bridge,
      fetchImpl,
      undefined,
      effectiveSessionRef ? { sessionRef: effectiveSessionRef } : undefined,
    ).catch(() => null);
    if (
      status?.ok &&
      (status.data as { localFileTransfer?: boolean } | null)
        ?.localFileTransfer === true
    ) {
      delete command.markdownSourcePath;
    }
  }

  let body = await prepareRequestBody(command, options);
  if (isAgentEnvelope(body)) {
    return finishWithEnvelope(body, mode, options.stdout, options.stderr);
  }
  const isWriteCommand =
    command.route === AGENT_HTTP_ROUTES.sceneDeliverArtifact ||
    command.route === AGENT_HTTP_ROUTES.sceneAddImage ||
    command.route === AGENT_HTTP_ROUTES.sceneAddPrompt ||
    command.route === AGENT_HTTP_ROUTES.sceneAddDiagram;
  if (isWriteCommand && body && body.dryRun !== true) {
    body = {
      ...body,
      requestId: body.requestId ?? (options.randomId ?? randomUUID)(),
    };
  }
  const threadId = env.CODEX_THREAD_ID?.trim();
  const participant: CliParticipant | undefined = effectiveSessionRef
    ? { sessionRef: effectiveSessionRef }
    : threadId && bridge.participantIssuerToken
    ? {
        threadId,
        displayLabel: env.CODEX_TASK_TITLE?.trim()
          ? `Codex · ${env.CODEX_TASK_TITLE.trim()}`
          : `Codex Agent · ${threadId.slice(0, 8)}`,
      }
    : undefined;
  if (
    command.route === AGENT_HTTP_ROUTES.boardSession ||
    command.route === AGENT_HTTP_ROUTES.stableBoardSessionClaim
  ) {
    if (!participant) {
      return finishWithEnvelope(
        badRequestEnvelope(
          "read board-url requires a trusted local Agent session or Codex conversation identity.",
        ),
        mode,
        options.stdout,
        options.stderr,
      );
    }
    if ("threadId" in participant) {
      body = {
        ...(body ?? {}),
        threadId: participant.threadId,
        displayLabel: participant.displayLabel,
      };
    }
  }

  try {
    const envelope = await requestBridge(
      command,
      bridge,
      fetchImpl,
      body,
      participant,
    );
    const nextEnvelope = command.transformEnvelope
      ? command.transformEnvelope(envelope, bridge)
      : envelope;
    return finishWithEnvelope(
      nextEnvelope,
      mode,
      options.stdout,
      options.stderr,
      command.formatHuman,
    );
  } catch (error) {
    return finishWithEnvelope(
      discoveredBridgeUnavailableEnvelope(
        bridge,
        error,
        typeof body?.requestId === "string" ? body.requestId : undefined,
      ),
      mode,
      options.stdout,
      options.stderr,
    );
  }
};
