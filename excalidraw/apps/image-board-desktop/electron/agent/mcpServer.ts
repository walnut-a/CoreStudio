import { randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import type { CallToolResult } from "@modelcontextprotocol/sdk/types.js";
import { z } from "zod";
import { runCli, type CliRuntimeOptions } from "./cliRuntime";
import { AGENT_INTEGRATION_VERSION } from "../../src/shared/agentIntegrationContract";
import {
  MAX_HTML_ARTIFACT_BYTES,
  MAX_MARKDOWN_ARTIFACT_BYTES,
} from "./agentWriteRequest";

type Runtime = Omit<CliRuntimeOptions, "stdout" | "stderr">;
const session = z
  .string()
  .min(1)
  .optional()
  .describe(
    "Session returned by agent_connect for this task. Optional once connected in this MCP session.",
  );
const id = z.string().min(1);

const RECOVERY_HINTS: Record<string, string> = {
  BRIDGE_UNAVAILABLE:
    "Start CoreStudio (or headless SyncKernel daemon) and ensure Agent Bridge is enabled, then retry.",
  AGENT_TARGET_REQUIRED:
    "Call board_claim(stableBoardId, pageNonce) to bind this conversation to the target Board, or confirm the claimed Board page is still live.",
  ACTOR_CLAIM_REQUIRED:
    "Open the Board URL from read_board_url and call board_claim(stableBoardId, pageNonce).",
  WRITEBACK_CONFLICT:
    "The user edited, locked, or deleted the target card on canvas. Keep the user's changes or use a new artifactId/requestId if creating a separate variant.",
  PROJECT_MISMATCH:
    "The Board claim or reference belongs to a different project. Ask the user to copy a fresh connection reference from the active Board.",
};

function enrichEnvelope(result: Record<string, unknown>) {
  if (
    result.ok === false &&
    result.error &&
    typeof result.error === "object" &&
    !Array.isArray(result.error)
  ) {
    const err = result.error as Record<string, unknown>;
    const code = typeof err.code === "string" ? err.code : "";
    const recoveryHint = RECOVERY_HINTS[code];
    if (recoveryHint && !err.recoveryHint) {
      return {
        ...result,
        error: {
          ...err,
          recoveryHint,
        },
      };
    }
  }
  return result;
}

export function createAgentMcpServer(runtime: Runtime = {}) {
  let activeSessionRef: string | undefined;
  const server = new McpServer(
    {
      name: "corestudio",
      version: AGENT_INTEGRATION_VERSION,
    },
    {
      instructions:
        "Workflow: 1) Call board_claim(stableBoardId, pageNonce) to bind (auto-connects if agent_connect was not called yet). 2) Use read_workspace for a one-shot briefing of status, project context, selection, and selected image paths. 3) When status.autoDelivery.active is true, deliver finished user-facing artifacts via deliver_artifact (single) or deliver_artifacts (batch, up to 32 files). Prefer passing local file paths (file=...) to deliver_artifact / write_html / write_markdown to avoid wasting tokens and to use zero-copy local transfer (up to 128 MiB HTML). 4) Use locate_canvas to pan the designer's view to an element you are discussing. Stop automatic delivery when the page disconnects; never switch targets.",
    },
  );

  async function runJson(
    args: string[],
    options: {
      sessionRef?: string;
      markdownSource?: string;
      diagramSource?: string;
    } = {},
  ): Promise<Record<string, unknown>> {
    let output = "";
    const resolvedSessionRef = options.sessionRef ?? activeSessionRef;
    const cliArgs = [...args];
    if (resolvedSessionRef) cliArgs.push("--agent-session", resolvedSessionRef);
    await runCli([...cliArgs, "--json"], {
      ...runtime,
      markdownSource: options.markdownSource,
      diagramSource: options.diagramSource,
      stdout: {
        write: (text) => {
          output += text;
        },
      },
      stderr: {
        write: (text) => {
          output += text;
        },
      },
    });
    const parsed = JSON.parse(output) as Record<string, unknown>;
    if (
      parsed.ok &&
      args[0] === "agent" &&
      args[1] === "connect" &&
      parsed.data &&
      typeof (parsed.data as { sessionRef?: unknown }).sessionRef ===
        "string" &&
      (parsed.data as { sessionRef: string }).sessionRef
    ) {
      activeSessionRef = (parsed.data as { sessionRef: string }).sessionRef;
    }
    return enrichEnvelope(parsed);
  }

  async function call(
    args: string[],
    options: {
      sessionRef?: string;
      markdownSource?: string;
      diagramSource?: string;
      preview?: boolean;
    } = {},
  ): Promise<CallToolResult> {
    const result = await runJson(args, options);
    const response: CallToolResult = {
      content: [{ type: "text", text: JSON.stringify(result) }],
      isError: !result.ok,
    };
    if (result.ok && options.preview) {
      const data = result.data as { path?: string } | undefined;
      if (data?.path) {
        const bytes = await readFile(data.path);
        response.content.push({
          type: "image",
          mimeType: "image/png",
          data: bytes.toString("base64"),
        });
      }
    }
    return response;
  }

  server.registerTool(
    "agent_connect",
    {
      description:
        "Start a session for this conversation. Stored automatically for subsequent MCP calls in this session.",
      inputSchema: { label: z.string().trim().min(1).optional() },
    },
    ({ label }) =>
      call(["agent", "connect", ...(label ? ["--label", label] : [])]),
  );

  server.registerTool(
    "read_board_url",
    {
      description:
        "Get the local Board URL. Open it to select a project and obtain the stable Board ID and page nonce.",
      inputSchema: { project: z.string().optional() },
    },
    ({ project }) =>
      call(["read", "board-url", ...(project ? ["--project", project] : [])]),
  );

  server.registerTool(
    "board_claim",
    {
      description:
        "Bind this conversation to the selected Board (auto-connects if agent_connect has not been called yet). Once connected, use deliver_artifact or deliver_artifacts while autoDelivery.active is true.",
      inputSchema: {
        sessionRef: session,
        stableBoardId: id,
        pageNonce: id,
        label: z.string().trim().min(1).optional(),
      },
    },
    async ({ sessionRef, stableBoardId, pageNonce, label }) => {
      let resolvedSession = sessionRef ?? activeSessionRef;
      if (!resolvedSession) {
        const connected = await runJson([
          "agent",
          "connect",
          ...(label ? ["--label", label] : []),
        ]);
        if (!connected.ok) {
          return {
            content: [{ type: "text", text: JSON.stringify(connected) }],
            isError: true,
          };
        }
        resolvedSession = activeSessionRef;
      }
      const claimed = await runJson(
        [
          "board",
          "claim",
          "--stable-board-id",
          stableBoardId,
          "--page-nonce",
          pageNonce,
        ],
        { sessionRef: resolvedSession },
      );
      if (claimed.ok && claimed.data && typeof claimed.data === "object") {
        (claimed.data as Record<string, unknown>).sessionRef = resolvedSession;
      }
      return {
        content: [{ type: "text", text: JSON.stringify(claimed) }],
        isError: !claimed.ok,
      };
    },
  );

  server.registerTool(
    "read_workspace",
    {
      description:
        "One-shot workspace briefing: fetches status, project context, current selection, and selected image paths in a single call.",
      inputSchema: { sessionRef: session },
    },
    async ({ sessionRef }) => {
      const [status, context, selection] = await Promise.all([
        runJson(["read", "status"], { sessionRef }),
        runJson(["read", "context"], { sessionRef }),
        runJson(["read", "selection"], { sessionRef }),
      ]);
      if (!status.ok) {
        return {
          content: [{ type: "text", text: JSON.stringify(status) }],
          isError: true,
        };
      }
      const selectionData = selection.ok
        ? (selection.data as {
            fileIds?: unknown[];
            elementIds?: unknown[];
          } | null)
        : null;
      const hasSelectedImages =
        Array.isArray(selectionData?.fileIds) &&
        selectionData.fileIds.length > 0;
      const selectedImages = hasSelectedImages
        ? await runJson(["read", "image-paths", "--selection"], { sessionRef })
        : null;
      const payload = {
        ok: true,
        data: {
          sessionRef: sessionRef ?? activeSessionRef ?? null,
          status: status.data,
          context: context.ok ? context.data : null,
          selection: selection.ok ? selection.data : null,
          ...(selectedImages?.ok ? { selectedImages: selectedImages.data } : {}),
        },
      };
      return {
        content: [{ type: "text", text: JSON.stringify(payload) }],
        isError: false,
      };
    },
  );

  server.registerTool(
    "read_context",
    {
      description:
        "Read the bound project's context, current selection, status or capabilities.",
      inputSchema: {
        sessionRef: session,
        view: z
          .enum([
            "context",
            "project",
            "selection",
            "board",
            "capabilities",
            "status",
          ])
          .default("context"),
      },
    },
    ({ sessionRef, view }) => call(["read", view], { sessionRef }),
  );

  server.registerTool(
    "read_image_paths",
    {
      description:
        "Get original image paths and file IDs for the task's selection.",
      inputSchema: { sessionRef: session },
    },
    ({ sessionRef }) =>
      call(["read", "image-paths", "--selection"], { sessionRef }),
  );

  server.registerTool(
    "deliver_artifact",
    {
      description:
        "Deliver one finished user-facing image, Markdown or HTML file via zero-copy local transfer (up to 128 MiB HTML) and automatically link its source directory to the project. Keep the task title constant for the group; reuse the path or artifactId for revisions.",
      inputSchema: {
        sessionRef: session,
        file: id.describe("Absolute local path of one completed artifact."),
        task: z
          .string()
          .trim()
          .min(1)
          .max(80)
          .describe("Short task title shown on the frame."),
        artifactId: id.optional(),
        requestId: id.optional(),
        prompt: id.optional(),
        referenceFileIds: z.array(id).optional(),
        referenceElementIds: z.array(id).optional(),
      },
    },
    ({
      sessionRef,
      file,
      task,
      artifactId,
      requestId,
      prompt,
      referenceFileIds,
      referenceElementIds,
    }) =>
      call(
        [
          "write",
          "artifact",
          "--file",
          file,
          "--task",
          task,
          ...(artifactId ? ["--artifact-id", artifactId] : []),
          ...(requestId ? ["--request-id", requestId] : []),
          ...(prompt ? ["--prompt", prompt] : []),
          ...(referenceFileIds?.length
            ? ["--reference-file-ids", referenceFileIds.join(",")]
            : []),
          ...(referenceElementIds?.length
            ? ["--reference-element-ids", referenceElementIds.join(",")]
            : []),
        ],
        { sessionRef },
      ),
  );

  server.registerTool(
    "deliver_artifacts",
    {
      description:
        "Deliver a batch of 1–32 finished user-facing artifacts (images, Markdown, HTML) into the same task frame in one call, using zero-copy local transfer and automatically linking their source directories.",
      inputSchema: {
        sessionRef: session,
        files: z
          .array(id)
          .min(1)
          .max(32)
          .describe("Absolute local paths of completed artifacts to deliver."),
        task: z
          .string()
          .trim()
          .min(1)
          .max(80)
          .describe("Short task title shown on the shared task frame."),
        prompt: id.optional(),
        referenceFileIds: z.array(id).optional(),
        referenceElementIds: z.array(id).optional(),
      },
    },
    async ({
      sessionRef,
      files,
      task,
      prompt,
      referenceFileIds,
      referenceElementIds,
    }) => {
      const sharedFlags = [
        "--task",
        task,
        ...(prompt ? ["--prompt", prompt] : []),
        ...(referenceFileIds?.length
          ? ["--reference-file-ids", referenceFileIds.join(",")]
          : []),
        ...(referenceElementIds?.length
          ? ["--reference-element-ids", referenceElementIds.join(",")]
          : []),
      ];
      if (files.length === 1) {
        const single = await runJson(
          ["write", "artifact", "--file", files[0], ...sharedFlags],
          { sessionRef },
        );
        if (!single.ok) {
          return {
            content: [{ type: "text", text: JSON.stringify(single) }],
            isError: true,
          };
        }
        const data = (single.data ?? {}) as Record<string, unknown>;
        const unchanged = data.unchanged === true ? 1 : 0;
        const summary = {
          ok: true,
          data: {
            total: 1,
            delivered: 1 - unchanged,
            unchanged,
            failed: 0,
            ...(typeof data.frameId === "string"
              ? { frameId: data.frameId }
              : {}),
            linkedDirectories:
              typeof data.linkedDirectory === "string"
                ? [data.linkedDirectory]
                : [],
            results: [{ file: files[0], ok: true, data }],
          },
        };
        return {
          content: [{ type: "text", text: JSON.stringify(summary) }],
          isError: false,
        };
      }
      return call(
        [
          "write",
          "artifact",
          ...files.flatMap((file) => ["--file", file]),
          ...sharedFlags,
        ],
        { sessionRef },
      );
    },
  );

  server.registerTool(
    "write_html",
    {
      description:
        "Create or update a local HTML presentation card. Prefer passing `file` (absolute local path) for zero-token, zero-copy transfer up to 128 MiB; `source` inline text is also supported. `requestId` is auto-generated if omitted.",
      inputSchema: {
        sessionRef: session,
        file: id
          .optional()
          .describe("Absolute local path to an HTML file (preferred)."),
        source: z.string().min(1).max(MAX_HTML_ARTIFACT_BYTES).optional(),
        name: z.string().optional(),
        requestId: id.optional(),
        elementId: id.optional(),
        expectedVersion: z
          .string()
          .regex(/^[0-9a-f]{64}$/)
          .optional(),
        dryRun: z.boolean().optional(),
      },
    },
    ({
      sessionRef,
      file,
      source,
      name,
      requestId,
      elementId,
      expectedVersion,
      dryRun,
    }) => {
      if (!file && !source) {
        return Promise.resolve({
          content: [
            {
              type: "text",
              text: JSON.stringify({
                ok: false,
                error: {
                  code: "BAD_REQUEST",
                  message: "write_html requires either `file` or `source`.",
                },
              }),
            },
          ],
          isError: true,
        });
      }
      return call(
        [
          "write",
          "html",
          "--file",
          file ?? "<mcp>",
          "--request-id",
          requestId ?? randomUUID(),
          ...(name ? ["--name", name] : []),
          ...(elementId ? ["--element-id", elementId] : []),
          ...(expectedVersion ? ["--expected-version", expectedVersion] : []),
          ...(dryRun ? ["--dry-run"] : []),
        ],
        { sessionRef, ...(file ? {} : { markdownSource: source }) },
      );
    },
  );

  server.registerTool(
    "write_markdown",
    {
      description:
        "Add an editable Markdown note to the claimed project. Accepts either `file` (absolute local path) or inline `source`. `requestId` is auto-generated if omitted.",
      inputSchema: {
        sessionRef: session,
        file: id.optional().describe("Absolute local path to a Markdown file."),
        source: z.string().min(1).max(MAX_MARKDOWN_ARTIFACT_BYTES).optional(),
        requestId: id.optional(),
        dryRun: z.boolean().optional(),
      },
    },
    ({ sessionRef, file, source, requestId, dryRun }) => {
      if (!file && !source) {
        return Promise.resolve({
          content: [
            {
              type: "text",
              text: JSON.stringify({
                ok: false,
                error: {
                  code: "BAD_REQUEST",
                  message:
                    "write_markdown requires either `file` or `source`.",
                },
              }),
            },
          ],
          isError: true,
        });
      }
      return call(
        [
          "write",
          "markdown",
          "--file",
          file ?? "<mcp>",
          "--request-id",
          requestId ?? randomUUID(),
          ...(dryRun ? ["--dry-run"] : []),
        ],
        { sessionRef, ...(file ? {} : { markdownSource: source }) },
      );
    },
  );

  server.registerTool(
    "write_diagram",
    {
      description:
        "Write native diagram elements or replace a diagram by ID. `requestId` is auto-generated if omitted; pass the same `requestId` to retry safely.",
      inputSchema: {
        sessionRef: session,
        elements: z.array(z.record(z.string(), z.unknown())).min(1).max(500),
        replaceDiagramId: id.optional(),
        requestId: id.optional(),
        anchor: z.enum(["auto", "viewport", "selection"]).optional(),
        dryRun: z.boolean().optional(),
      },
    },
    ({ sessionRef, elements, replaceDiagramId, requestId, anchor, dryRun }) =>
      call(
        [
          "write",
          "diagram",
          "--format",
          "skeleton",
          "--file",
          "<mcp>",
          "--request-id",
          requestId ?? randomUUID(),
          ...(replaceDiagramId ? ["--replace", replaceDiagramId] : []),
          ...(anchor ? ["--anchor", anchor] : []),
          ...(dryRun ? ["--dry-run"] : []),
        ],
        { sessionRef, diagramSource: JSON.stringify(elements) },
      ),
  );

  server.registerTool(
    "locate_canvas",
    {
      description:
        "Smoothly focus the designer's canvas viewport on a specific element or image asset currently being discussed.",
      inputSchema: {
        sessionRef: session,
        elementId: id.optional(),
        fileId: id.optional(),
      },
    },
    ({ sessionRef, elementId, fileId }) => {
      if (!elementId && !fileId) {
        return Promise.resolve({
          content: [
            {
              type: "text",
              text: JSON.stringify({
                ok: false,
                error: {
                  code: "BAD_REQUEST",
                  message:
                    "locate_canvas requires either `elementId` or `fileId`.",
                },
              }),
            },
          ],
          isError: true,
        });
      }
      return call(
        [
          "edit",
          "locate",
          ...(elementId ? ["--element-id", elementId] : []),
          ...(fileId ? ["--file-id", fileId] : []),
        ],
        { sessionRef },
      );
    },
  );

  server.registerTool(
    "read_preview",
    {
      description: "Preview a diagram by ID or the current selection as a PNG.",
      inputSchema: {
        sessionRef: session,
        diagramId: id.optional(),
        maxDimension: z.number().int().positive().optional(),
      },
    },
    ({ sessionRef, diagramId, maxDimension }) =>
      call(
        [
          "read",
          "preview",
          ...(diagramId ? ["--diagram-id", diagramId] : ["--selection"]),
          ...(maxDimension ? ["--max-dimension", String(maxDimension)] : []),
        ],
        { sessionRef, preview: true },
      ),
  );

  return server;
}

export async function serveStdio() {
  await createAgentMcpServer().connect(new StdioServerTransport());
}
