import { readFile } from "node:fs/promises";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import type { CallToolResult } from "@modelcontextprotocol/sdk/types.js";
import { z } from "zod";
import {
  KernelClient,
  type KernelClientOptions,
} from "../kernel/kernelClient";
import { AGENT_INTEGRATION_VERSION } from "../../src/shared/agentIntegrationContract";
import type { AgentEnvelope } from "../../src/shared/agentBridgeTypes";
import {
  MAX_HTML_ARTIFACT_BYTES,
  MAX_MARKDOWN_ARTIFACT_BYTES,
} from "./agentWriteRequest";

const session = z
  .string()
  .min(1)
  .optional()
  .describe(
    "Session returned by agent_connect for this task. Optional once connected in this MCP session.",
  );
const id = z.string().min(1);

const toToolResult = (envelope: AgentEnvelope<unknown>): CallToolResult => ({
  content: [{ type: "text", text: JSON.stringify(envelope) }],
  isError: !envelope.ok,
});

export function createAgentMcpServer(options: KernelClientOptions = {}) {
  const client = new KernelClient(options);
  let activeSessionRef: string | undefined;

  const resolveSession = (explicit?: string) => explicit ?? activeSessionRef;

  const server = new McpServer(
    {
      name: "corestudio",
      version: AGENT_INTEGRATION_VERSION,
    },
    {
      instructions:
        "CoreStudio MCP (first-class SyncKernel interface). Workflow: 1) Call bind_project() (zero args when 1 project is open, or pass project=<name/path/id> for any open or closed project; call list_projects() first if multiple projects exist). Auto-connects automatically—no browser tab or copy-paste required! Only use board_claim(stableBoardId, pageNonce) when pairing with an embedded browser Board page. 2) Call read_workspace() once for status, project context, selection, and selected images. 3) Deliver finished user-facing artifacts via deliver_artifact (single) or deliver_artifacts (batch, up to 32 files) using local file paths for zero-copy transfer (HTML up to 128 MiB, Markdown 16 MiB, Images 64 MiB) and automatic source-directory linking. 4) Use locate_canvas to focus the designer's canvas on an element and read_preview to visually inspect diagrams.",
    },
  );

  server.registerTool(
    "list_projects",
    {
      description:
        "List all available CoreStudio projects (both currently open rooms and closed recent projects) directly from SyncKernel. Use this before bind_project when multiple projects exist.",
      inputSchema: { sessionRef: session },
    },
    async ({ sessionRef }) =>
      toToolResult(await client.listProjects(resolveSession(sessionRef))),
  );

  server.registerTool(
    "bind_project",
    {
      description:
        "Bind this conversation directly to a CoreStudio project without opening a browser page or copying tokens (auto-connects if needed). Works for both open and closed projects (SyncKernel opens closed projects lazily). Omit `project` when only one project is open; otherwise pass a project name, absolute directory path, projectId, or stableBoardId.",
      inputSchema: {
        sessionRef: session,
        project: z
          .string()
          .trim()
          .min(1)
          .optional()
          .describe(
            "Optional project name, absolute local folder path, projectId, or stableBoardId. Omit to bind the sole open/available project.",
          ),
        projectPath: id.optional(),
        projectId: id.optional(),
        stableBoardId: id.optional(),
        label: z.string().trim().min(1).optional(),
      },
    },
    async ({
      sessionRef,
      project,
      projectPath,
      projectId,
      stableBoardId,
      label,
    }) => {
      let resolvedSession = resolveSession(sessionRef);
      if (!resolvedSession) {
        const connected = await client.connect(label);
        if (!connected.ok) return toToolResult(connected);
        activeSessionRef = connected.data.sessionRef;
        resolvedSession = activeSessionRef;
      }
      const bound = await client.bindProject({
        project,
        projectPath,
        projectId,
        stableBoardId,
        sessionRef: resolvedSession,
      });
      if (bound.ok) {
        return toToolResult({
          ok: true,
          data: {
            ...bound.data,
            sessionRef: resolvedSession,
          },
        });
      }
      return toToolResult(bound);
    },
  );

  server.registerTool(
    "agent_connect",
    {
      description:
        "Start a session for this conversation. Stored automatically for subsequent MCP calls in this session.",
      inputSchema: { label: z.string().trim().min(1).optional() },
    },
    async ({ label }) => {
      const res = await client.connect(label);
      if (res.ok && res.data.sessionRef) {
        activeSessionRef = res.data.sessionRef;
      }
      return toToolResult(res);
    },
  );

  server.registerTool(
    "read_board_url",
    {
      description:
        "Get the local Board URL. Open it to select a project and obtain the stable Board ID and page nonce.",
      inputSchema: {
        sessionRef: session,
        project: z.string().optional(),
      },
    },
    async ({ sessionRef, project }) =>
      toToolResult(
        await client.readBoardUrl(project, resolveSession(sessionRef)),
      ),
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
      let resolvedSession = resolveSession(sessionRef);
      if (!resolvedSession) {
        const connected = await client.connect(label);
        if (!connected.ok) return toToolResult(connected);
        activeSessionRef = connected.data.sessionRef;
        resolvedSession = activeSessionRef;
      }
      const claimed = await client.claimBoard({
        stableBoardId,
        pageNonce,
        sessionRef: resolvedSession,
      });
      if (claimed.ok) {
        return toToolResult({
          ok: true,
          data: {
            ...claimed.data,
            sessionRef: resolvedSession,
          },
        });
      }
      return toToolResult(claimed);
    },
  );

  server.registerTool(
    "read_workspace",
    {
      description:
        "One-shot workspace briefing: fetches status, project context, current selection, and selected image paths in a single call.",
      inputSchema: { sessionRef: session },
    },
    async ({ sessionRef }) =>
      toToolResult(await client.readWorkspace(resolveSession(sessionRef))),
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
    async ({ sessionRef, view }) =>
      toToolResult(await client.readView(view, resolveSession(sessionRef))),
  );

  server.registerTool(
    "read_image_paths",
    {
      description:
        "Get image paths and file IDs for the current selection or specified elements. Pass visible=true to export cropped/transformed visible renditions.",
      inputSchema: {
        sessionRef: session,
        visible: z.boolean().optional(),
        elementIds: z.array(id).optional(),
      },
    },
    async ({ sessionRef, visible, elementIds }) =>
      toToolResult(
        await client.readImagePaths({
          sessionRef: resolveSession(sessionRef),
          selection: !elementIds?.length,
          visible,
          elementIds,
        }),
      ),
  );

  server.registerTool(
    "deliver_artifact",
    {
      description:
        "Deliver one finished user-facing image, Markdown or HTML file via zero-copy local transfer (HTML up to 128 MiB) and automatically link its source directory to the project. Keep the task title constant for the group; reuse the path or artifactId for revisions.",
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
    async (input) =>
      toToolResult(
        await client.deliverArtifact({
          ...input,
          sessionRef: resolveSession(input.sessionRef),
        }),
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
    async (input) =>
      toToolResult(
        await client.deliverArtifacts({
          ...input,
          sessionRef: resolveSession(input.sessionRef),
        }),
      ),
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
    async (input) =>
      toToolResult(
        await client.writeHtml({
          ...input,
          sessionRef: resolveSession(input.sessionRef),
        }),
      ),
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
    async (input) =>
      toToolResult(
        await client.writeMarkdown({
          ...input,
          sessionRef: resolveSession(input.sessionRef),
        }),
      ),
  );

  server.registerTool(
    "write_image",
    {
      description:
        "Place 1–16 local image files directly onto the bound project's canvas (for imported reference images or standalone generated batches outside a delivery task frame). `requestId` is auto-generated if omitted.",
      inputSchema: {
        sessionRef: session,
        files: z
          .array(id)
          .min(1)
          .max(16)
          .describe("Absolute local paths to image files."),
        sourceType: z.enum(["imported", "generated"]).default("imported"),
        prompt: id.optional(),
        referenceFileIds: z.array(id).optional(),
        referenceElementIds: z.array(id).optional(),
        requestId: id.optional(),
        dryRun: z.boolean().optional(),
      },
    },
    async (input) =>
      toToolResult(
        await client.writeImage({
          ...input,
          sessionRef: resolveSession(input.sessionRef),
        }),
      ),
  );

  server.registerTool(
    "write_diagram",
    {
      description:
        "Write native diagram elements (via `elements` skeleton array or `mermaid` source string) or replace an existing diagram by ID. `requestId` is auto-generated if omitted.",
      inputSchema: {
        sessionRef: session,
        elements: z
          .array(z.record(z.string(), z.unknown()))
          .min(1)
          .max(500)
          .optional(),
        mermaid: z.string().trim().min(1).optional(),
        replaceDiagramId: id.optional(),
        requestId: id.optional(),
        anchor: z.enum(["auto", "viewport", "selection"]).optional(),
        dryRun: z.boolean().optional(),
      },
    },
    async (input) => {
      if (!input.elements?.length && !input.mermaid) {
        return toToolResult({
          ok: false,
          error: {
            code: "BAD_REQUEST",
            message: "write_diagram requires either `elements` or `mermaid`.",
          },
        });
      }
      return toToolResult(
        await client.writeDiagram({
          ...input,
          sessionRef: resolveSession(input.sessionRef),
        }),
      );
    },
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
    async (input) =>
      toToolResult(
        await client.locateCanvas({
          ...input,
          sessionRef: resolveSession(input.sessionRef),
        }),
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
    async ({ sessionRef, diagramId, maxDimension }) => {
      const res = await client.readPreview({
        diagramId,
        maxDimension,
        sessionRef: resolveSession(sessionRef),
      });
      const result = toToolResult(res);
      if (res.ok && res.data.path) {
        const bytes = await readFile(res.data.path);
        result.content.push({
          type: "image",
          mimeType: "image/png",
          data: bytes.toString("base64"),
        });
      }
      return result;
    },
  );

  return server;
}

export async function serveStdio() {
  await createAgentMcpServer().connect(new StdioServerTransport());
}
