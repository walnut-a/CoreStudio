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
    "Session returned by agent_connect for this task. Optional if agent_connect was already called in this MCP session.",
  );
const id = z.string().min(1);
export function createAgentMcpServer(runtime: Runtime = {}) {
  let activeSessionRef: string | undefined;
  const server = new McpServer(
    {
      name: "corestudio",
      version: AGENT_INTEGRATION_VERSION,
    },
    {
      instructions:
        "Only in a conversation that opened and claimed a CoreStudio Board, check read_context(view=status) for autoDelivery.active. When true, use deliver_artifact immediately for each finished, user-facing artifact unless the user opts out. Do not collect earlier outputs, scan directories, duplicate existing Board writes or send intermediate files. Stop automatic delivery when the page disconnects. Never switch to a different target to continue delivery.",
    },
  );
  async function call(
    args: string[],
    options: {
      sessionRef?: string;
      markdownSource?: string;
      diagramSource?: string;
      preview?: boolean;
    } = {},
  ): Promise<CallToolResult> {
    let output = "";
    const resolvedSessionRef = options.sessionRef ?? activeSessionRef;
    if (resolvedSessionRef) args.push("--agent-session", resolvedSessionRef);
    await runCli([...args, "--json"], {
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
    const result = JSON.parse(output);
    if (
      result.ok &&
      args[0] === "agent" &&
      args[1] === "connect" &&
      typeof result.data?.sessionRef === "string" &&
      result.data.sessionRef
    ) {
      activeSessionRef = result.data.sessionRef;
    }
    const response: CallToolResult = {
      content: [{ type: "text", text: JSON.stringify(result) }],
      isError: !result.ok,
    };
    if (result.ok && options.preview) {
      const bytes = await readFile(result.data.path);
      response.content.push({
        type: "image",
        mimeType: "image/png",
        data: bytes.toString("base64"),
      });
    }
    return response;
  }
  server.registerTool(
    "agent_connect",
    {
      description:
        "Start a session for this conversation. Reuse its sessionRef for the claimed Board and subsequent tasks in this conversation.",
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
        "Bind this conversation to the selected Board. Once connected, use deliver_artifact as each user-facing artifact is finished while the page is live.",
      inputSchema: { sessionRef: session, stableBoardId: id, pageNonce: id },
    },
    ({ sessionRef, stableBoardId, pageNonce }) =>
      call(
        [
          "board",
          "claim",
          "--stable-board-id",
          stableBoardId,
          "--page-nonce",
          pageNonce,
        ],
        { sessionRef },
      ),
  );
  server.registerTool(
    "read_context",
    {
      description:
        "Read the bound project's context, current selection or capabilities.",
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
        "When this conversation's claimed Board page is live, deliver each finished user-facing image, Markdown or HTML file immediately, unless the user opts out. Never send drafts, logs, dependencies or unrelated files. Keep the task title constant for the group. Reuse the path or artifactId for revisions. Stop when the page closes.",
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
    "write_html",
    {
      description:
        "Create a local HTML presentation or update its card using the version returned by the previous write.",
      inputSchema: {
        sessionRef: session,
        source: z.string().min(1).max(MAX_HTML_ARTIFACT_BYTES),
        name: z.string().optional(),
        requestId: id,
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
      source,
      name,
      requestId,
      elementId,
      expectedVersion,
      dryRun,
    }) =>
      call(
        [
          "write",
          "html",
          "--file",
          "<mcp>",
          "--request-id",
          requestId,
          ...(name ? ["--name", name] : []),
          ...(elementId ? ["--element-id", elementId] : []),
          ...(expectedVersion ? ["--expected-version", expectedVersion] : []),
          ...(dryRun ? ["--dry-run"] : []),
        ],
        { sessionRef, markdownSource: source },
      ),
  );
  server.registerTool(
    "write_markdown",
    {
      description:
        "Add an editable Markdown note to the claimed project. Reuse requestId for retries.",
      inputSchema: {
        sessionRef: session,
        source: z.string().min(1).max(MAX_MARKDOWN_ARTIFACT_BYTES),
        requestId: id,
        dryRun: z.boolean().optional(),
      },
    },
    ({ sessionRef, source, requestId, dryRun }) =>
      call(
        [
          "write",
          "markdown",
          "--file",
          "<mcp>",
          "--request-id",
          requestId,
          ...(dryRun ? ["--dry-run"] : []),
        ],
        { sessionRef, markdownSource: source },
      ),
  );
  server.registerTool(
    "write_diagram",
    {
      description:
        "Write native diagram elements or replace a diagram by ID. Reuse requestId when retrying an identical write.",
      inputSchema: {
        sessionRef: session,
        elements: z.array(z.record(z.string(), z.unknown())).min(1).max(500),
        replaceDiagramId: id.optional(),
        requestId: id,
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
          requestId,
          ...(replaceDiagramId ? ["--replace", replaceDiagramId] : []),
          ...(anchor ? ["--anchor", anchor] : []),
          ...(dryRun ? ["--dry-run"] : []),
        ],
        { sessionRef, diagramSource: JSON.stringify(elements) },
      ),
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
