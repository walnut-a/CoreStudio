import { readFile } from "node:fs/promises";
import path from "node:path";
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
    "Session handle from bind_project or board_claim. Optional once bound in this MCP session.",
  );
const id = z.string().min(1);

const READ_ONLY_ANNOTATIONS = {
  readOnlyHint: true,
  destructiveHint: false,
  idempotentHint: true,
  openWorldHint: false,
} as const;

const LOCAL_WRITE_ANNOTATIONS = {
  readOnlyHint: false,
  destructiveHint: false,
  idempotentHint: true,
  openWorldHint: false,
} as const;

const NON_IDEMPOTENT_WRITE_ANNOTATIONS = {
  readOnlyHint: false,
  destructiveHint: false,
  idempotentHint: false,
  openWorldHint: false,
} as const;

const toStructured = (
  envelope: AgentEnvelope<unknown>,
): Record<string, unknown> =>
  envelope.ok
    ? { ok: true, data: envelope.data }
    : { ok: false, error: envelope.error };

const toToolResult = (envelope: AgentEnvelope<unknown>): CallToolResult => ({
  content: [{ type: "text", text: JSON.stringify(envelope) }],
  structuredContent: toStructured(envelope),
  isError: !envelope.ok,
});

export function createAgentMcpServer(options: KernelClientOptions = {}) {
  const client = new KernelClient(options);
  let activeSessionRef: string | undefined;

  const resolveSession = (explicit?: string) => explicit ?? activeSessionRef;

  const ensureSession = async (explicit?: string, label?: string) => {
    const existing = resolveSession(explicit);
    if (existing) {
      return { ok: true as const, sessionRef: existing };
    }
    const connected = await client.connect(label);
    if (!connected.ok) {
      return { ok: false as const, error: connected };
    }
    activeSessionRef = connected.data.sessionRef;
    return { ok: true as const, sessionRef: activeSessionRef };
  };

  const trackSessionError = <T>(
    envelope: AgentEnvelope<T>,
    usedSessionRef?: string,
  ): AgentEnvelope<T> => {
    if (
      !envelope.ok &&
      envelope.error.code === "AUTH_REQUIRED" &&
      usedSessionRef &&
      usedSessionRef === activeSessionRef
    ) {
      activeSessionRef = undefined;
    }
    return envelope;
  };

  const toTrackedToolResult = (
    envelope: AgentEnvelope<unknown>,
    usedSessionRef?: string,
  ) => toToolResult(trackSessionError(envelope, usedSessionRef));

  const runWithSessionRecovery = async <T extends Record<string, unknown>>(
    explicitSessionRef: string | undefined,
    label: string | undefined,
    action: (sessionRef: string) => Promise<AgentEnvelope<T>>,
  ): Promise<CallToolResult> => {
    const resolved = await ensureSession(explicitSessionRef, label);
    if (!resolved.ok) return toToolResult(resolved.error);
    const first = trackSessionError(
      await action(resolved.sessionRef),
      resolved.sessionRef,
    );
    if (first.ok) {
      return toToolResult({
        ok: true,
        data: { ...first.data, sessionRef: resolved.sessionRef },
      });
    }
    if (!explicitSessionRef && first.error.code === "AUTH_REQUIRED") {
      activeSessionRef = undefined;
      const reconnected = await ensureSession(undefined, label);
      if (!reconnected.ok) return toToolResult(reconnected.error);
      const second = trackSessionError(
        await action(reconnected.sessionRef),
        reconnected.sessionRef,
      );
      if (second.ok) {
        return toToolResult({
          ok: true,
          data: { ...second.data, sessionRef: reconnected.sessionRef },
        });
      }
      return toToolResult(second);
    }
    return toToolResult(first);
  };

  const server = new McpServer(
    {
      name: "corestudio",
      version: AGENT_INTEGRATION_VERSION,
    },
    {
      instructions:
        "CoreStudio MCP (SyncKernel direct interface). Workflow: 1) Call bind_project() (zero args when 1 project is open, or pass project=<name/path/id> for any open or closed project; call list_projects() first if multiple projects exist). Only use board_claim(stableBoardId, pageNonce) when pairing with an embedded browser Board page. 2) Call read_workspace() once for status, project context, selection, selected images, and linked directories. 3) Deliver finished user-facing artifacts via deliver(task=..., file=... or files=[...]) using absolute local paths for zero-copy transfer (HTML up to 128 MiB, Markdown 16 MiB, Images 64 MiB) and automatic source-directory linking. 4) Use write_diagram / write_html / write_markdown / write_image for direct canvas authoring, read_preview to visually inspect rendered PNGs inline, and locate_canvas to focus the designer's viewport.",
    },
  );

  // ── Read-only MCP Resources ───────────────────────────────────────────────

  server.registerResource(
    "projects",
    "corestudio://projects",
    {
      title: "Available CoreStudio Projects",
      description:
        "All open and recent CoreStudio projects currently discoverable via SyncKernel.",
      mimeType: "application/json",
    },
    async (uri) => {
      const res = await client.listProjects(resolveSession());
      return {
        contents: [
          {
            uri: uri.href,
            mimeType: "application/json",
            text: JSON.stringify(res, null, 2),
          },
        ],
      };
    },
  );

  server.registerResource(
    "workspace",
    "corestudio://workspace",
    {
      title: "Current Bound CoreStudio Workspace",
      description:
        "Live status, project context, selection, selected image paths, and linked directories for the bound CoreStudio project.",
      mimeType: "application/json",
    },
    async (uri) => {
      const res = await client.readWorkspace(resolveSession());
      return {
        contents: [
          {
            uri: uri.href,
            mimeType: "application/json",
            text: JSON.stringify(res, null, 2),
          },
        ],
      };
    },
  );

  // ── 1. Project Discovery & Binding ────────────────────────────────────────

  server.registerTool(
    "list_projects",
    {
      title: "List CoreStudio Projects",
      description:
        "List all available CoreStudio projects (both currently open rooms and closed recent projects) directly from SyncKernel. Use this before bind_project when multiple projects exist.",
      inputSchema: { sessionRef: session },
      annotations: READ_ONLY_ANNOTATIONS,
    },
    async ({ sessionRef }) =>
      toToolResult(await client.listProjects(resolveSession(sessionRef))),
  );

  server.registerTool(
    "bind_project",
    {
      title: "Bind CoreStudio Project",
      description:
        "Bind this conversation directly to a CoreStudio project without opening a browser page or copying tokens. Works for both open and closed projects (SyncKernel opens closed projects lazily). Omit `project` when only one project is open; otherwise pass a project name, absolute directory path, projectId, or stableBoardId.",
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
      annotations: LOCAL_WRITE_ANNOTATIONS,
    },
    async ({
      sessionRef,
      project,
      projectPath,
      projectId,
      stableBoardId,
      label,
    }) =>
      runWithSessionRecovery(sessionRef, label, (resolvedSessionRef) =>
        client.bindProject({
          project,
          projectPath,
          projectId,
          stableBoardId,
          sessionRef: resolvedSessionRef,
        }),
      ),
  );

  server.registerTool(
    "board_claim",
    {
      title: "Claim Embedded Agent Board",
      description:
        "Pair this conversation with an embedded browser Agent Board page using its stableBoardId and pageNonce. Not needed when using bind_project directly.",
      inputSchema: {
        sessionRef: session,
        stableBoardId: id,
        pageNonce: id,
        label: z.string().trim().min(1).optional(),
      },
      annotations: LOCAL_WRITE_ANNOTATIONS,
    },
    async ({ sessionRef, stableBoardId, pageNonce, label }) =>
      runWithSessionRecovery(sessionRef, label, (resolvedSessionRef) =>
        client.claimBoard({
          stableBoardId,
          pageNonce,
          sessionRef: resolvedSessionRef,
        }),
      ),
  );

  // ── 2. Workspace Inspection & Visual Preview ──────────────────────────────

  server.registerTool(
    "read_workspace",
    {
      title: "Read CoreStudio Workspace",
      description:
        "Read live status, project context, canvas selection, selected image local paths, and linked directories for the bound project in a single call.",
      inputSchema: { sessionRef: session },
      annotations: READ_ONLY_ANNOTATIONS,
    },
    async ({ sessionRef }) => {
      const used = resolveSession(sessionRef);
      return toTrackedToolResult(await client.readWorkspace(used), used);
    },
  );

  server.registerTool(
    "read_preview",
    {
      title: "Read Visual Canvas Preview",
      description:
        "Render a PNG preview of a diagram (by `diagramId`) or the designer's current selection and return the PNG image directly inline alongside its saved path.",
      inputSchema: {
        sessionRef: session,
        diagramId: id
          .optional()
          .describe(
            "Diagram ID to preview; omit to preview the current canvas selection.",
          ),
        maxDimension: z.number().int().min(128).max(2048).optional(),
      },
      annotations: READ_ONLY_ANNOTATIONS,
    },
    async (input) => {
      const resolvedSession = resolveSession(input.sessionRef);
      const res = await client.readPreview({
        ...input,
        sessionRef: resolvedSession,
      });
      if (!res.ok) {
        return toTrackedToolResult(res, resolvedSession);
      }
      const content: CallToolResult["content"] = [
        { type: "text", text: JSON.stringify(res) },
      ];
      if (typeof res.data.path === "string" && res.data.path) {
        try {
          const bytes = await readFile(res.data.path);
          content.push({
            type: "image",
            data: bytes.toString("base64"),
            mimeType: "image/png",
          });
        } catch {
          // If the preview file cannot be read back, still return the structured metadata cleanly.
        }
      }
      return {
        content,
        structuredContent: toStructured(res),
        isError: false,
      };
    },
  );

  // ── 3. Unified Artifact Delivery ──────────────────────────────────────────

  server.registerTool(
    "deliver",
    {
      title: "Deliver Artifacts to Canvas",
      description:
        "Deliver 1–32 finished user-facing artifacts (images up to 64 MiB, Markdown up to 16 MiB, HTML up to 128 MiB) into a task frame on the bound canvas using zero-copy local transfer and automatic source-directory linking. Pass `file` for a single artifact (supports in-place update via `artifactId`) or `files` for a batch.",
      inputSchema: {
        sessionRef: session,
        file: id
          .optional()
          .describe("Absolute local path of a single completed artifact."),
        files: z
          .array(id)
          .min(1)
          .max(32)
          .optional()
          .describe(
            "Absolute local paths of 1–32 completed artifacts to deliver into one shared task frame.",
          ),
        task: z
          .string()
          .trim()
          .min(1)
          .max(80)
          .describe("Short task title shown on the frame."),
        artifactId: id
          .optional()
          .describe(
            "Stable artifact ID for in-place updates (single-file mode).",
          ),
        requestId: id.optional(),
        prompt: id.optional(),
        referenceFileIds: z.array(id).optional(),
        referenceElementIds: z.array(id).optional(),
      },
      annotations: LOCAL_WRITE_ANNOTATIONS,
    },
    async (input, extra) => {
      const resolvedSession = resolveSession(input.sessionRef);
      if (!input.file && !input.files?.length) {
        return toToolResult({
          ok: false,
          error: {
            code: "BAD_REQUEST",
            message: "deliver requires either `file` or `files`.",
          },
        });
      }
      if (input.file && input.files?.length) {
        return toToolResult({
          ok: false,
          error: {
            code: "BAD_REQUEST",
            message: "Pass either `file` (single) or `files` (batch), not both.",
          },
        });
      }
      if (input.file) {
        return toTrackedToolResult(
          await client.deliverArtifact({
            file: input.file,
            task: input.task,
            artifactId: input.artifactId,
            requestId: input.requestId,
            prompt: input.prompt,
            referenceFileIds: input.referenceFileIds,
            referenceElementIds: input.referenceElementIds,
            sessionRef: resolvedSession,
          }),
          resolvedSession,
        );
      }
      const progressToken = extra._meta?.progressToken;
      return toTrackedToolResult(
        await client.deliverArtifacts({
          files: input.files!,
          task: input.task,
          prompt: input.prompt,
          referenceFileIds: input.referenceFileIds,
          referenceElementIds: input.referenceElementIds,
          sessionRef: resolvedSession,
          onProgress:
            progressToken !== undefined
              ? async (completed, total, file) => {
                  await extra
                    .sendNotification({
                      method: "notifications/progress",
                      params: {
                        progressToken,
                        progress: completed,
                        total,
                        message: `Delivered ${completed}/${total}: ${path.basename(file)}`,
                      },
                    })
                    .catch(() => {});
                }
              : undefined,
        }),
        resolvedSession,
      );
    },
  );

  // ── 4. Direct Canvas Authoring ────────────────────────────────────────────

  server.registerTool(
    "write_diagram",
    {
      title: "Write Native Canvas Diagram",
      description:
        "Write native diagram elements (via `elements` skeleton array or `mermaid` source string) or replace an existing diagram by `replaceDiagramId`.",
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
      annotations: NON_IDEMPOTENT_WRITE_ANNOTATIONS,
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
      const used = resolveSession(input.sessionRef);
      return toTrackedToolResult(
        await client.writeDiagram({
          ...input,
          sessionRef: used,
        }),
        used,
      );
    },
  );

  server.registerTool(
    "write_html",
    {
      title: "Write HTML Presentation Card",
      description:
        "Create or update a standalone HTML presentation card. Prefer passing `file` (absolute local path) for zero-token, zero-copy transfer up to 128 MiB; inline `source` is also supported.",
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
      annotations: NON_IDEMPOTENT_WRITE_ANNOTATIONS,
    },
    async (input) => {
      const used = resolveSession(input.sessionRef);
      return toTrackedToolResult(
        await client.writeHtml({
          ...input,
          sessionRef: used,
        }),
        used,
      );
    },
  );

  server.registerTool(
    "write_markdown",
    {
      title: "Write Markdown Note Card",
      description:
        "Add an editable Markdown note card to the bound project. Accepts either `file` (absolute local path) or inline `source`.",
      inputSchema: {
        sessionRef: session,
        file: id.optional().describe("Absolute local path to a Markdown file."),
        source: z.string().min(1).max(MAX_MARKDOWN_ARTIFACT_BYTES).optional(),
        requestId: id.optional(),
        dryRun: z.boolean().optional(),
      },
      annotations: NON_IDEMPOTENT_WRITE_ANNOTATIONS,
    },
    async (input) => {
      const used = resolveSession(input.sessionRef);
      return toTrackedToolResult(
        await client.writeMarkdown({
          ...input,
          sessionRef: used,
        }),
        used,
      );
    },
  );

  server.registerTool(
    "write_image",
    {
      title: "Write Images to Canvas",
      description:
        "Place 1–16 local image files directly onto the bound project's canvas via zero-copy local transfer (for reference images or standalone batches outside a task frame).",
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
      annotations: NON_IDEMPOTENT_WRITE_ANNOTATIONS,
    },
    async (input) => {
      const used = resolveSession(input.sessionRef);
      return toTrackedToolResult(
        await client.writeImage({
          ...input,
          sessionRef: used,
        }),
        used,
      );
    },
  );

  // ── 5. Viewport Navigation ────────────────────────────────────────────────

  server.registerTool(
    "locate_canvas",
    {
      title: "Focus Canvas on Element",
      description:
        "Focus the designer's canvas viewport on a specific element (`elementId`) or image asset (`fileId`).",
      inputSchema: {
        sessionRef: session,
        elementId: id.optional(),
        fileId: id.optional(),
      },
      annotations: LOCAL_WRITE_ANNOTATIONS,
    },
    async (input) => {
      const resolvedSession = resolveSession(input.sessionRef);
      return toTrackedToolResult(
        await client.locateCanvas({
          ...input,
          sessionRef: resolvedSession,
        }),
        resolvedSession,
      );
    },
  );

  return server;
}

export async function runAgentMcpServer(options: KernelClientOptions = {}) {
  const server = createAgentMcpServer(options);
  await server.connect(new StdioServerTransport());
}

if (require.main === module) {
  void runAgentMcpServer().catch((error) => {
    process.stderr.write(
      `${error instanceof Error ? error.message : String(error)}\n`,
    );
    process.exit(1);
  });
}
