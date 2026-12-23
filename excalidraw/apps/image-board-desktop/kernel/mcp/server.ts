import path from "node:path";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import type { CallToolResult } from "@modelcontextprotocol/sdk/types.js";
import { z } from "zod";
import type { DeliveryHistory } from "../deliveryEngine";
import type { CoreStudioKernel } from "../kernel";
import { kernelError } from "../types";
import type { ProjectRoom } from "../roomHub";
import { resolveInsideRoot } from "../fsSafe";

const READ_ONLY = {
  readOnlyHint: true,
  destructiveHint: false,
  idempotentHint: true,
  openWorldHint: false,
} as const;

const IDEMPOTENT_LOCAL = {
  readOnlyHint: false,
  destructiveHint: false,
  idempotentHint: true,
  openWorldHint: false,
} as const;

const NON_IDEMPOTENT_LOCAL = {
  readOnlyHint: false,
  destructiveHint: false,
  idempotentHint: false,
  openWorldHint: false,
} as const;

function okResult(data: Record<string, unknown>, extraContent: CallToolResult["content"] = []): CallToolResult {
  const payload = { ok: true, data };
  return {
    content: [{ type: "text", text: JSON.stringify(payload) }, ...extraContent],
    structuredContent: payload,
    isError: false,
  };
}

function errResult(error: unknown): CallToolResult {
  const code =
    typeof (error as { code?: unknown })?.code === "string"
      ? (error as { code: string }).code
      : "INTERNAL_ERROR";
  const message = error instanceof Error ? error.message : String(error);
  const details = (error as { details?: Record<string, unknown> })?.details;
  const payload = {
    ok: false,
    error: { code, message, ...(details ? { details } : {}) },
  };
  return {
    content: [{ type: "text", text: JSON.stringify(payload) }],
    structuredContent: payload,
    isError: true,
  };
}

/**
 * Registers the 11 orthogonal CoreStudio v2 MCP tools and 2 read-only Resources
 * directly on top of CoreStudioKernel (zero CLI or legacy HTTP translation).
 */
export function createCoreStudioMcpServer(
  kernel: CoreStudioKernel,
  options: { getBoardUrl?: (projectId: string) => string } = {},
): McpServer {
  const server = new McpServer({
    name: "corestudio",
    version: "2.0.0",
  });

  // Per-MCP-session bound project (remembered after `bind_project` / `board_claim`).
  // Retain identity across close, not the room's scene or its delivery history.
  let bound: Pick<ProjectRoom, "projectId" | "roomId"> | null = null;
  const history = new WeakMap<ProjectRoom, { deliveries: DeliveryHistory; diagrams: Set<string> }>();
  const historyFor = (room: ProjectRoom) => {
    let entry = history.get(room);
    if (!entry) {
      entry = { deliveries: new Map(), diagrams: new Set() };
      history.set(room, entry);
    }
    return entry;
  };
  const resolveBoundRoom = async (explicitProject?: string): Promise<ProjectRoom> => {
    if (!explicitProject?.trim() && bound) {
      const room = kernel.rooms.get(bound.projectId);
      if (!room || room.closed || room.roomId !== bound.roomId) {
        throw kernelError("CONFLICT", "绑定的项目已关闭，请用 bind_project 重新指定项目。");
      }
      return room;
    }
    const projectPath = await kernel.rooms.resolveProjectPath(explicitProject);
    const room = await kernel.rooms.open(projectPath);
    bound = { projectId: room.projectId, roomId: room.roomId };
    return room;
  };

  const buildWorkspacePayload = async (room: ProjectRoom) => {
    const vp = room.getPrimaryViewport();
    const selectedSet = new Set(vp?.selectedElementIds ?? []);
    const liveElements = room.data.scene.elements.filter((el) => !el.isDeleted);
    const selectedElements = liveElements.filter((el) => selectedSet.has(el.id));
    const selectedImages = selectedElements
      .filter((el) => el.type === "image" && typeof el.fileId === "string")
      .map((el) => {
        const rec = room.data.imageRecords[el.fileId as string];
        return {
          elementId: el.id,
          fileId: el.fileId,
          path: rec ? resolveInsideRoot(room.projectPath, rec.assetPath) : null,
          width: rec?.width ?? el.width,
          height: rec?.height ?? el.height,
          mimeType: rec?.mimeType ?? null,
        };
      });
    const linked = await kernel.linkedDirs.getSnapshot(room.projectPath, {
      includeHostPaths: true,
    });
    return {
      project: {
        projectId: room.projectId,
        name: room.data.meta.name,
        projectPath: room.projectPath,
        stableBoardId: room.data.meta.stableBoardId,
        ...(options.getBoardUrl ? { boardUrl: options.getBoardUrl(room.projectId) } : {}),
      },
      scene: {
        seq: room.seq,
        elementCount: liveElements.length,
        imageCount: Object.keys(room.data.imageRecords).length,
      },
      selection: {
        elementIds: [...selectedSet],
        selectedImages,
      },
      linkedDirectories: linked.roots,
    };
  };

  // ── MCP Resources ──────────────────────────────────────────────────────────

  server.registerResource(
    "projects",
    "corestudio://projects",
    {
      title: "Available CoreStudio Projects",
      description: "Read-only list of open and recent local CoreStudio projects.",
      mimeType: "application/json",
    },
    async (uri) => ({
      contents: [
        {
          uri: uri.href,
          mimeType: "application/json",
          text: JSON.stringify(
            { projects: await kernel.rooms.listAvailableProjects() },
            null,
            2,
          ),
        },
      ],
    }),
  );

  server.registerResource(
    "workspace",
    "corestudio://workspace",
    {
      title: "Active CoreStudio Workspace",
      description: "Read-only snapshot of the currently bound project, selection, and linked directories.",
      mimeType: "application/json",
    },
    async (uri) => {
      try {
        const room = await resolveBoundRoom();
        return {
          contents: [
            {
              uri: uri.href,
              mimeType: "application/json",
              text: JSON.stringify(await buildWorkspacePayload(room), null, 2),
            },
          ],
        };
      } catch (error) {
        return {
          contents: [
            {
              uri: uri.href,
              mimeType: "application/json",
              text: JSON.stringify({
                bound: false,
                error: error instanceof Error ? error.message : String(error),
              }),
            },
          ],
        };
      }
    },
  );

  const projectSelector = z
    .string()
    .trim()
    .optional()
    .describe("Project name, projectId, stableBoardId, or absolute folder path.");
  const nonEmpty = z.string().trim().min(1);

  // ── 1. Project Discovery & Binding ────────────────────────────────────────

  server.registerTool(
    "list_projects",
    {
      title: "List CoreStudio Projects",
      description:
        "List all open and recently used local CoreStudio projects so you can bind any of them directly.",
      inputSchema: {},
      annotations: READ_ONLY,
    },
    async () => {
      try {
        const projects = await kernel.rooms.listAvailableProjects();
        return okResult({ projects, boundProjectId: bound?.projectId ?? null });
      } catch (error) {
        return errResult(error);
      }
    },
  );

  server.registerTool(
    "bind_project",
    {
      title: "Bind CoreStudio Project",
      description:
        "Bind this MCP session directly to an open or closed local CoreStudio project (zero-argument if one project is active).",
      inputSchema: { project: projectSelector },
      annotations: IDEMPOTENT_LOCAL,
    },
    async ({ project }) => {
      try {
        const room = await resolveBoundRoom(project);
        return okResult({
          bound: true,
          project: {
            projectId: room.projectId,
            name: room.data.meta.name,
            projectPath: room.projectPath,
            stableBoardId: room.data.meta.stableBoardId,
            ...(options.getBoardUrl ? { boardUrl: options.getBoardUrl(room.projectId) } : {}),
          },
        });
      } catch (error) {
        return errResult(error);
      }
    },
  );

  server.registerTool(
    "board_claim",
    {
      title: "Bind Embedded Board by ID",
      description:
        "Bind to a specific project using its `stableBoardId` (or `projectId`) shown in an embedded Agent Board page.",
      inputSchema: { stableBoardId: nonEmpty },
      annotations: IDEMPOTENT_LOCAL,
    },
    async ({ stableBoardId }) => {
      try {
        const room = await resolveBoundRoom(stableBoardId);
        return okResult({
          bound: true,
          project: {
            projectId: room.projectId,
            name: room.data.meta.name,
            projectPath: room.projectPath,
            stableBoardId: room.data.meta.stableBoardId,
            ...(options.getBoardUrl ? { boardUrl: options.getBoardUrl(room.projectId) } : {}),
          },
        });
      } catch (error) {
        return errResult(error);
      }
    },
  );

  // ── 2. Workspace Context & Visual Inspection ──────────────────────────────

  server.registerTool(
    "read_workspace",
    {
      title: "Read Workspace Context",
      description:
        "Read the bound project metadata, element counts, current designer selection (including absolute paths of selected images), and linked directories in one call.",
      inputSchema: { project: projectSelector },
      annotations: READ_ONLY,
    },
    async ({ project }) => {
      try {
        const room = await resolveBoundRoom(project);
        return okResult(await buildWorkspacePayload(room));
      } catch (error) {
        return errResult(error);
      }
    },
  );

  server.registerTool(
    "read_preview",
    {
      title: "Read Visual Canvas Preview",
      description:
        "Render a PNG preview of a diagram (`diagramId`) or current canvas selection and return it inline as MCP ImageContent.",
      inputSchema: {
        project: projectSelector,
        diagramId: nonEmpty.optional(),
        maxDimension: z.number().int().min(128).max(2048).optional(),
      },
      annotations: READ_ONLY,
    },
    async ({ project, diagramId, maxDimension }) => {
      try {
        const room = await resolveBoundRoom(project);
        if (!kernel.renderPreviewPng) {
          return okResult({
            available: false,
            projectId: room.projectId,
            reason: "Visual preview renderer is attached only in Desktop host mode.",
          });
        }
        const selected = new Set(room.getPrimaryViewport()?.selectedElementIds ?? []);
        const elements = room.data.scene.elements.filter((el) => !el.isDeleted && (
          diagramId
            ? (el.customData?.corestudio as { diagramId?: string })?.diagramId === diagramId
            : selected.has(el.id) || selected.has(String(el.containerId)) || selected.has(el.frameId ?? "")
        ));
        if (!elements.length) {
          return okResult({ available: false, projectId: room.projectId, reason: "请选择元素或指定已有的 diagramId。" });
        }
        const rendered = await kernel.renderPreviewPng({
          projectId: room.projectId,
          elements,
          maxDimension: Math.min(2048, Math.max(128, maxDimension ?? 1280)),
        });
        if (!rendered) {
          return okResult({ available: false, projectId: room.projectId });
        }
        return okResult(
          {
            available: true,
            projectId: room.projectId,
            width: rendered.width,
            height: rendered.height,
          },
          [
            {
              type: "image",
              data: rendered.png.toString("base64"),
              mimeType: "image/png",
            },
          ],
        );
      } catch (error) {
        return errResult(error);
      }
    },
  );

  // ── 3. Unified Artifact Delivery ──────────────────────────────────────────

  server.registerTool(
    "deliver",
    {
      title: "Deliver Artifacts to Canvas",
      description:
        "Deliver 1–32 local artifacts in a shared frame. For standalone delivery pass resourceFiles (even []): no source-directory linking; bundle explicitly authorized local dependencies of Markdown and UTF-8 HTML (illustrated documents and HTML up to 1 MiB). Omitting resourceFiles uses legacy single-file copies with automatic source-directory linking.",
      inputSchema: {
        project: projectSelector,
        file: nonEmpty.optional().describe("Absolute path of a single artifact."),
        files: z
          .array(nonEmpty)
          .min(1)
          .max(32)
          .optional()
          .describe("Absolute paths of 1–32 artifacts."),
        resourceFiles: z.array(nonEmpty).max(256).optional().describe(
          "Standalone delivery: absolute paths of permitted images, CSS and fonts under each document's parent, including CSS dependencies. Only referenced resources are copied. They are not canvas cards. Use [] for no dependencies."
        ),
        task: z.string().trim().min(1).max(80),
        artifactId: nonEmpty.optional(),
        prompt: nonEmpty.optional(),
        referenceFileIds: z.array(nonEmpty).optional(),
      },
      annotations: NON_IDEMPOTENT_LOCAL,
    },
    async (input, extra) => {
      try {
        if (!input.file && !input.files?.length) {
          return errResult({ code: "BAD_REQUEST", message: "Pass either `file` or `files`." });
        }
        if (input.file && input.files?.length) {
          return errResult({
            code: "BAD_REQUEST",
            message: "Pass either `file` or `files`, not both.",
          });
        }
        const room = await resolveBoundRoom(input.project);
        const progressToken = extra._meta?.progressToken;
        const result = await kernel.delivery.deliverFiles(room, {
          files: input.file ? [input.file] : input.files!,
          resourceFiles: input.resourceFiles,
          task: input.task,
          artifactId: input.artifactId,
          prompt: input.prompt,
          referenceFileIds: input.referenceFileIds,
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
                        message: `Prepared ${completed}/${total}: ${path.basename(file)}`,
                      },
                    })
                    .catch(() => {});
                }
              : undefined,
        }, historyFor(room).deliveries);
        return okResult(result as unknown as Record<string, unknown>);
      } catch (error) {
        return errResult(error);
      }
    },
  );

  // ── 4. Direct Canvas Authoring ────────────────────────────────────────────

  server.registerTool(
    "write_diagram",
    {
      title: "Write Native Diagram",
      description: "Draw or replace a native diagram from an element skeleton array or Mermaid definition.",
      inputSchema: {
        project: projectSelector,
        elements: z.array(z.record(z.string(), z.unknown())).optional(),
        mermaid: nonEmpty.optional(),
        diagramId: nonEmpty.optional(),
        replace: z.boolean().optional(),
      },
      annotations: NON_IDEMPOTENT_LOCAL,
    },
    async (input) => {
      try {
        const room = await resolveBoundRoom(input.project);
        const { diagrams } = historyFor(room);
        if (input.replace && !diagrams.has(`${room.roomId}:${input.diagramId}`)) {
          throw kernelError("CONFLICT", "只能替换当前会话在本项目创建的图表。");
        }
        const result = await kernel.delivery.writeDiagram(room, input);
        diagrams.add(`${room.roomId}:${result.diagramId}`);
        return okResult(result);
      } catch (error) {
        return errResult(error);
      }
    },
  );

  server.registerTool(
    "write_html",
    {
      title: "Write HTML Presentation Card",
      description: "Create or version-update a sandboxed HTML presentation card from a local `.html` file or inline source.",
      inputSchema: {
        project: projectSelector,
        file: nonEmpty.optional(),
        source: nonEmpty.optional(),
        name: nonEmpty.optional(),
        elementId: nonEmpty.optional(),
        expectedVersion: nonEmpty.optional(),
      },
      annotations: NON_IDEMPOTENT_LOCAL,
    },
    async (input) => {
      try {
        const room = await resolveBoundRoom(input.project);
        return okResult(await kernel.delivery.writeHtmlCard(room, input));
      } catch (error) {
        return errResult(error);
      }
    },
  );

  server.registerTool(
    "write_markdown",
    {
      title: "Write Markdown Note Card",
      description: "Create an editable Markdown note card from a local `.md`/`.txt` file or inline text.",
      inputSchema: {
        project: projectSelector,
        file: nonEmpty.optional(),
        source: nonEmpty.optional(),
        title: nonEmpty.optional(),
      },
      annotations: NON_IDEMPOTENT_LOCAL,
    },
    async (input) => {
      try {
        const room = await resolveBoundRoom(input.project);
        return okResult(await kernel.delivery.writeMarkdownCard(room, input));
      } catch (error) {
        return errResult(error);
      }
    },
  );

  server.registerTool(
    "write_image",
    {
      title: "Write Image to Canvas",
      description: "Place 1–32 local images onto the canvas via zero-copy transfer.",
      inputSchema: {
        project: projectSelector,
        file: nonEmpty.optional(),
        files: z.array(nonEmpty).min(1).max(32).optional(),
        prompt: nonEmpty.optional(),
        referenceFileIds: z.array(nonEmpty).optional(),
      },
      annotations: NON_IDEMPOTENT_LOCAL,
    },
    async (input) => {
      try {
        const list = input.file ? [input.file] : input.files ?? [];
        const room = await resolveBoundRoom(input.project);
        return okResult(
          await kernel.delivery.writeImages(room, {
            files: list,
            prompt: input.prompt,
            referenceFileIds: input.referenceFileIds,
          }),
        );
      } catch (error) {
        return errResult(error);
      }
    },
  );

  // ── 5. Viewport Navigation ────────────────────────────────────────────────

  server.registerTool(
    "locate_canvas",
    {
      title: "Focus Canvas on Element",
      description: "Focus the designer's canvas viewport on a specific `elementId` or `fileId`.",
      inputSchema: {
        project: projectSelector,
        elementId: nonEmpty.optional(),
        fileId: nonEmpty.optional(),
      },
      annotations: IDEMPOTENT_LOCAL,
    },
    async ({ project, elementId, fileId }) => {
      try {
        if (!elementId && !fileId) {
          return errResult({
            code: "BAD_REQUEST",
            message: "locate_canvas requires `elementId` or `fileId`.",
          });
        }
        const room = await resolveBoundRoom(project);
        room.emit({
          type: "viewport.locate",
          projectId: room.projectId,
          ...(elementId ? { elementId } : {}),
          ...(fileId ? { fileId } : {}),
        });
        return okResult({
          located: true,
          projectId: room.projectId,
          ...(elementId ? { elementId } : {}),
          ...(fileId ? { fileId } : {}),
        });
      } catch (error) {
        return errResult(error);
      }
    },
  );

  return server;
}
