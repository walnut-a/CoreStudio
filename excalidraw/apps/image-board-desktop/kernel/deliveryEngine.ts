import { randomUUID } from "node:crypto";
import path from "node:path";
import type { AssetPipeline } from "./assetPipeline";
import {
  ALLOWED_HTML_EXTS,
  ALLOWED_MARKDOWN_EXTS,
  IMAGE_MIME_BY_EXT,
  MAX_MARKDOWN_BYTES,
  isSensitivePath,
  openRegularFileNoFollow,
  readHandleBounded,
} from "./fsSafe";
import type { LinkedDirectoryEngine } from "./linkedDirectoryEngine";
import type { ProjectRoom } from "./roomHub";
import { kernelError, type SceneElement } from "./types";

export const PRESENTATION_LINK_PREFIX = "corestudio-presentation://";
export const NOTE_LINK = "corestudio-note://markdown";

const FRAME_PADDING = 40;
const ITEM_GAP = 32;

function baseElement(
  type: string,
  x: number,
  y: number,
  width: number,
  height: number,
  extra: Record<string, unknown> = {},
): SceneElement {
  return {
    id: randomUUID(),
    type,
    x: Math.round(x),
    y: Math.round(y),
    width: Math.round(width),
    height: Math.round(height),
    angle: 0,
    strokeColor: "#1e1e1e",
    backgroundColor: "transparent",
    fillStyle: "solid",
    strokeWidth: 1,
    strokeStyle: "solid",
    roughness: 0,
    opacity: 100,
    groupIds: [],
    frameId: null,
    roundness: null,
    seed: Math.floor(Math.random() * 2_000_000_000),
    version: 1,
    versionNonce: Math.floor(Math.random() * 2_000_000_000),
    isDeleted: false,
    boundElements: null,
    updated: Date.now(),
    link: null,
    locked: false,
    ...extra,
  };
}

function findPlacementOrigin(room: ProjectRoom): { x: number; y: number } {
  const live = room.data.scene.elements.filter((el) => !el.isDeleted);
  if (live.length === 0) {
    const vp = room.getPrimaryViewport();
    if (vp) {
      const z = vp.zoom || 1;
      return {
        x: Math.round(-vp.scrollX + vp.width / (2 * z) - 240),
        y: Math.round(-vp.scrollY + vp.height / (2 * z) - 180),
      };
    }
    return { x: 100, y: 100 };
  }
  let maxRight = -Infinity;
  let minTop = Infinity;
  for (const el of live) {
    const r = (el.x ?? 0) + (el.width ?? 0);
    if (r > maxRight) maxRight = r;
    if ((el.y ?? 0) < minTop) minTop = el.y ?? 0;
  }
  return { x: Math.round(maxRight + 120), y: Math.round(minTop) };
}

function fitCardSize(rawW: number, rawH: number, maxEdge = 560) {
  const w = Math.max(1, rawW || 400);
  const h = Math.max(1, rawH || 300);
  const scale = Math.min(1, maxEdge / Math.max(w, h));
  return {
    width: Math.max(120, Math.round(w * scale)),
    height: Math.max(120, Math.round(h * scale)),
  };
}

export interface DeliverResult {
  frameId: string;
  elementIds: string[];
  fileIds: string[];
  linkedDirectories: string[];
  delivered: number;
}

export class DeliveryEngine {
  constructor(
    private readonly assets: AssetPipeline,
    private readonly linkedDirs: LinkedDirectoryEngine,
  ) {}

  /** Reads a local UTF-8 Markdown file with O_NOFOLLOW, realpath sensitive-path check, and 16 MiB cap. */
  public async readLocalMarkdownFile(sourcePath: string): Promise<string> {
    if (!path.isAbsolute(sourcePath)) {
      throw kernelError("BAD_REQUEST", `Markdown file path must be absolute: ${sourcePath}`);
    }
    const resolved = path.resolve(sourcePath);
    if (await isSensitivePath(resolved)) {
      throw kernelError("FORBIDDEN", "Cannot read Markdown from sensitive directories.");
    }
    const ext = path.extname(resolved).toLowerCase();
    if (!ALLOWED_MARKDOWN_EXTS.has(ext)) {
      throw kernelError(
        "BAD_REQUEST",
        `Markdown file must end with .md, .markdown, or .txt (got ${ext || "none"}).`,
      );
    }
    const { handle } = await openRegularFileNoFollow(resolved);
    try {
      const buf = await readHandleBounded(handle, MAX_MARKDOWN_BYTES, "Markdown");
      const text = new TextDecoder("utf-8", { fatal: true }).decode(buf);
      if (!text.trim()) {
        throw kernelError("BAD_REQUEST", "Markdown file must not be empty.");
      }
      return text;
    } finally {
      await handle.close().catch(() => {});
    }
  }

  /** Delivers 1–32 completed local artifacts into one shared task frame and auto-links source dirs. */
  public async deliverFiles(
    room: ProjectRoom,
    input: {
      files: string[];
      task: string;
      artifactId?: string;
      prompt?: string;
      referenceFileIds?: string[];
      onProgress?: (completed: number, total: number, file: string) => void | Promise<void>;
    },
  ): Promise<DeliverResult> {
    if (input.files.length === 0 || input.files.length > 32) {
      throw kernelError("BAD_REQUEST", "deliver requires between 1 and 32 files.");
    }

    const origin = findPlacementOrigin(room);
    const frameId = randomUUID();
    const createdElements: SceneElement[] = [];
    const createdFileIds: string[] = [];
    const linkedDirs = new Set<string>();
    const replaceIds = new Set<string>();

    // In-place update for single artifactId if existing live element is unlocked
    if (input.files.length === 1 && input.artifactId) {
      const existing = room.data.scene.elements.find(
        (el) =>
          !el.isDeleted &&
          (el.customData?.corestudio as Record<string, unknown> | undefined)
            ?.artifactId === input.artifactId,
      );
      if (existing) {
        if (existing.locked) {
          throw kernelError(
            "CONFLICT",
            `Existing artifact "${input.artifactId}" was locked by the designer.`,
            { code: "WRITEBACK_CONFLICT", elementId: existing.id },
          );
        }
        replaceIds.add(existing.id);
      }
    }

    let cursorX = origin.x + FRAME_PADDING;
    const cursorY = origin.y + FRAME_PADDING;
    let maxRowHeight = 0;

    for (let i = 0; i < input.files.length; i += 1) {
      const filePath = input.files[i];
      if (!path.isAbsolute(filePath)) {
        throw kernelError("BAD_REQUEST", `Delivery file path must be absolute: ${filePath}`);
      }
      const ext = path.extname(filePath).toLowerCase();
      let el: SceneElement;

      if (IMAGE_MIME_BY_EXT[ext]) {
        const record = await this.assets.ingestImageFromFile(room, filePath, {
          sourceType: "agent-delivery",
          ...(input.prompt ? { prompt: input.prompt } : {}),
          ...(input.referenceFileIds?.length
            ? { referenceFileIds: input.referenceFileIds }
            : {}),
        });
        createdFileIds.push(record.fileId);
        const { width, height } = fitCardSize(record.width, record.height, 560);
        el = baseElement("image", cursorX, cursorY, width, height, {
          fileId: record.fileId,
          status: "saved",
          scale: [1, 1],
          frameId,
          customData: {
            corestudio: {
              task: input.task,
              ...(input.artifactId ? { artifactId: input.artifactId } : {}),
            },
          },
        });
      } else if (ALLOWED_HTML_EXTS.has(ext)) {
        const html = await this.assets.ingestHtmlFromFile(room, filePath);
        el = baseElement("embeddable", cursorX, cursorY, 720, 480, {
          strokeColor: "transparent",
          link: PRESENTATION_LINK_PREFIX + encodeURIComponent(html.assetRef),
          frameId,
          customData: {
            presentationName: html.name,
            size: html.size,
            version: html.sha256.slice(0, 12),
            corestudio: {
              task: input.task,
              ...(input.artifactId ? { artifactId: input.artifactId } : {}),
            },
          },
        });
      } else if (ALLOWED_MARKDOWN_EXTS.has(ext)) {
        const text = await this.readLocalMarkdownFile(filePath);
        el = baseElement("embeddable", cursorX, cursorY, 440, 340, {
          strokeColor: "transparent",
          link: NOTE_LINK,
          frameId,
          customData: {
            markdown: text,
            title: path.basename(filePath),
            corestudio: {
              task: input.task,
              ...(input.artifactId ? { artifactId: input.artifactId } : {}),
            },
          },
        });
      } else {
        throw kernelError("BAD_REQUEST", `Unsupported artifact type: ${ext || "(none)"}`);
      }

      createdElements.push(el);
      cursorX += el.width + ITEM_GAP;
      if (el.height > maxRowHeight) maxRowHeight = el.height;

      // Auto-link source directory (skips system temp & project internal dirs)
      const linked = await this.linkedDirs
        .linkDirectory(room.projectPath, path.dirname(filePath), {
          skipIfTempOrProject: true,
        })
        .catch(() => null);
      if (linked?.root.path) {
        linkedDirs.add(linked.root.path);
      }

      if (input.onProgress) {
        await Promise.resolve(input.onProgress(i + 1, input.files.length, filePath)).catch(
          () => {},
        );
      }
    }

    const totalWidth = Math.max(320, cursorX - origin.x - ITEM_GAP + FRAME_PADDING);
    const totalHeight = Math.max(240, maxRowHeight + FRAME_PADDING * 2);
    const frame = baseElement("frame", origin.x, origin.y, totalWidth, totalHeight, {
      id: frameId,
      name: input.task,
      strokeColor: "#b8bec8",
      backgroundColor: "transparent",
    });

    const allNew = [frame, ...createdElements];
    room.appendElements(allNew, "agent:deliver", replaceIds);
    await room.flush();

    if (linkedDirs.size > 0) {
      room.emit({ type: "linked.updated", projectId: room.projectId });
    }
    const elementIds = createdElements.map((e) => e.id);
    room.emit({
      type: "delivery.notice",
      projectId: room.projectId,
      elementIds,
      task: input.task,
      ...(linkedDirs.size > 0 ? { linkedDirectory: [...linkedDirs][0] } : {}),
    });

    return {
      frameId,
      elementIds,
      fileIds: createdFileIds,
      linkedDirectories: [...linkedDirs],
      delivered: createdElements.length,
    };
  }

  public async writeHtmlCard(
    room: ProjectRoom,
    input: {
      file?: string;
      source?: string;
      name?: string;
      elementId?: string;
      expectedVersion?: string;
    },
  ): Promise<{ elementId: string; assetRef: string; version: string }> {
    if (!input.file && !input.source) {
      throw kernelError("BAD_REQUEST", "write_html requires either `file` or `source`.");
    }
    if (Boolean(input.elementId) !== Boolean(input.expectedVersion)) {
      throw kernelError(
        "BAD_REQUEST",
        "Updating an HTML card requires both `elementId` and `expectedVersion`.",
      );
    }

    const html = input.file
      ? await this.assets.ingestHtmlFromFile(room, input.file, input.name)
      : await this.assets.ingestHtmlFromString(room, input.source!, input.name);
    const version = html.sha256.slice(0, 12);

    if (input.elementId) {
      const existing = room.data.scene.elements.find(
        (el) => !el.isDeleted && el.id === input.elementId,
      );
      if (!existing) {
        throw kernelError("NOT_FOUND", `HTML card not found: ${input.elementId}`);
      }
      if (existing.locked) {
        throw kernelError("CONFLICT", "HTML card is locked by the designer.");
      }
      const currentVer = existing.customData?.version;
      if (currentVer && currentVer !== input.expectedVersion) {
        throw kernelError(
          "CONFLICT",
          `Version mismatch (expected ${input.expectedVersion}, actual ${currentVer}).`,
        );
      }
      const updated: SceneElement = {
        ...existing,
        link: PRESENTATION_LINK_PREFIX + encodeURIComponent(html.assetRef),
        version: (existing.version ?? 1) + 1,
        updated: Date.now(),
        customData: {
          ...(existing.customData ?? {}),
          presentationName: html.name,
          size: html.size,
          version,
        },
      };
      room.appendElements([updated], "agent:write_html", new Set([existing.id]));
      await room.flush();
      return { elementId: updated.id, assetRef: html.assetRef, version };
    }

    const origin = findPlacementOrigin(room);
    const card = baseElement("embeddable", origin.x, origin.y, 720, 480, {
      strokeColor: "transparent",
      link: PRESENTATION_LINK_PREFIX + encodeURIComponent(html.assetRef),
      customData: {
        presentationName: html.name,
        size: html.size,
        version,
      },
    });
    room.appendElements([card], "agent:write_html");
    await room.flush();
    return { elementId: card.id, assetRef: html.assetRef, version };
  }

  public async writeMarkdownCard(
    room: ProjectRoom,
    input: { file?: string; source?: string; title?: string },
  ): Promise<{ elementId: string }> {
    if (!input.file && !input.source) {
      throw kernelError("BAD_REQUEST", "write_markdown requires either `file` or `source`.");
    }
    const text = input.file
      ? await this.readLocalMarkdownFile(input.file)
      : input.source!.trim();
    if (!text) {
      throw kernelError("BAD_REQUEST", "Markdown content must not be empty.");
    }
    const origin = findPlacementOrigin(room);
    const card = baseElement("embeddable", origin.x, origin.y, 440, 340, {
      strokeColor: "transparent",
      link: NOTE_LINK,
      customData: {
        markdown: text,
        ...(input.title ? { title: input.title } : {}),
      },
    });
    room.appendElements([card], "agent:write_markdown");
    await room.flush();
    return { elementId: card.id };
  }

  public async writeImages(
    room: ProjectRoom,
    input: { files: string[]; prompt?: string; referenceFileIds?: string[] },
  ): Promise<{ elementIds: string[]; fileIds: string[] }> {
    if (!input.files.length || input.files.length > 32) {
      throw kernelError("BAD_REQUEST", "write_image requires 1–32 image paths.");
    }
    const origin = findPlacementOrigin(room);
    let x = origin.x;
    const elements: SceneElement[] = [];
    const fileIds: string[] = [];
    for (const filePath of input.files) {
      const record = await this.assets.ingestImageFromFile(room, filePath, {
        sourceType: "agent-write",
        ...(input.prompt ? { prompt: input.prompt } : {}),
        ...(input.referenceFileIds?.length
          ? { referenceFileIds: input.referenceFileIds }
          : {}),
      });
      fileIds.push(record.fileId);
      const { width, height } = fitCardSize(record.width, record.height, 560);
      elements.push(
        baseElement("image", x, origin.y, width, height, {
          fileId: record.fileId,
          status: "saved",
          scale: [1, 1],
        }),
      );
      x += width + ITEM_GAP;
    }
    room.appendElements(elements, "agent:write_image");
    await room.flush();
    return { elementIds: elements.map((e) => e.id), fileIds };
  }

  public async writeDiagram(
    room: ProjectRoom,
    input: {
      elements?: Record<string, unknown>[];
      mermaid?: string;
      diagramId?: string;
      replace?: boolean;
    },
  ): Promise<{ diagramId: string; elementIds: string[] }> {
    const diagramId = input.diagramId?.trim() || `diagram-${randomUUID().slice(0, 8)}`;
    const origin = findPlacementOrigin(room);
    const replaceIds = new Set<string>();
    if (input.replace && input.diagramId) {
      for (const el of room.data.scene.elements) {
        if (
          !el.isDeleted &&
          (el.customData?.corestudio as Record<string, unknown> | undefined)
            ?.diagramId === input.diagramId
        ) {
          replaceIds.add(el.id);
        }
      }
    }

    const created: SceneElement[] = [];
    if (Array.isArray(input.elements) && input.elements.length > 0) {
      for (const raw of input.elements) {
        const type = typeof raw.type === "string" ? raw.type : "rectangle";
        const x = origin.x + (typeof raw.x === "number" ? raw.x : 0);
        const y = origin.y + (typeof raw.y === "number" ? raw.y : 0);
        const w = typeof raw.width === "number" ? raw.width : 180;
        const h = typeof raw.height === "number" ? raw.height : 76;
        created.push(
          baseElement(type, x, y, w, h, {
            ...raw,
            id: typeof raw.id === "string" ? `${diagramId}:${raw.id}` : randomUUID(),
            x,
            y,
            width: w,
            height: h,
            customData: {
              ...((raw.customData as Record<string, unknown> | undefined) ?? {}),
              corestudio: { diagramId },
            },
          }),
        );
      }
    } else if (typeof input.mermaid === "string" && input.mermaid.trim()) {
      created.push(
        baseElement("embeddable", origin.x, origin.y, 640, 420, {
          strokeColor: "transparent",
          link: NOTE_LINK,
          customData: {
            markdown: "```mermaid\n" + input.mermaid.trim() + "\n```",
            corestudio: { diagramId, format: "mermaid" },
          },
        }),
      );
    } else {
      throw kernelError(
        "BAD_REQUEST",
        "write_diagram requires either non-empty `elements` or `mermaid`.",
      );
    }

    room.appendElements(created, "agent:write_diagram", replaceIds);
    await room.flush();
    return { diagramId, elementIds: created.map((e) => e.id) };
  }

  /** Places a file from a Linked Directory onto the canvas as an independent copy (1:1 live element). */
  public async placeLinkedFileOnCanvas(
    room: ProjectRoom,
    fileId: string,
  ): Promise<{ elementId: string; fileId?: string; name: string }> {
    const { entry, fullPath } = await this.linkedDirs.resolveLinkedFile(
      room.projectPath,
      fileId,
    );
    const origin = findPlacementOrigin(room);
    let element: SceneElement;
    let newFileId: string | undefined;

    if (entry.kind === "image") {
      const record = await this.assets.ingestImageFromFile(room, fullPath, {
        sourceType: "linked-copy",
      });
      newFileId = record.fileId;
      const { width, height } = fitCardSize(record.width, record.height, 480);
      element = baseElement("image", origin.x, origin.y, width, height, {
        fileId: record.fileId,
        status: "saved",
        scale: [1, 1],
      });
    } else if (entry.kind === "html") {
      const html = await this.assets.ingestHtmlFromFile(room, fullPath, entry.name);
      element = baseElement("embeddable", origin.x, origin.y, 720, 480, {
        strokeColor: "transparent",
        link: PRESENTATION_LINK_PREFIX + encodeURIComponent(html.assetRef),
        customData: {
          presentationName: html.name,
          size: html.size,
          version: html.sha256.slice(0, 12),
        },
      });
    } else {
      const { text } = await this.linkedDirs.readLinkedText(room.projectPath, fileId);
      element = baseElement("embeddable", origin.x, origin.y, 440, 340, {
        strokeColor: "transparent",
        link: NOTE_LINK,
        customData: {
          markdown: text,
          title: entry.name,
        },
      });
    }

    room.appendElements([element], "ui:place_linked");
    await room.flush();
    return { elementId: element.id, ...(newFileId ? { fileId: newFileId } : {}), name: entry.name };
  }
}
