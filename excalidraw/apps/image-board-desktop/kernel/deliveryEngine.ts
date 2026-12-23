import { createHash, randomUUID } from "node:crypto";
import path from "node:path";
import type { AssetPipeline } from "./assetPipeline";
import fs from "node:fs/promises";
import { documentEntry, isDocumentFile } from "../documentEntry";
import { copyDocumentResources, type DocumentResolver } from "./documentBundle";
import { MAX_DOCUMENT_REWRITE, STYLE_MIME_BY_EXT } from "./documentResources";
import {
  ALLOWED_HTML_EXTS,
  ALLOWED_MARKDOWN_EXTS,
  IMAGE_MIME_BY_EXT,
  MAX_MARKDOWN_BYTES,
  isSensitivePath,
  openRegularFileNoFollow,
  readHandleBounded,
  resolveInsideRoot,
} from "./fsSafe";
import type { LinkedDirectoryEngine } from "./linkedDirectoryEngine";
import type { ProjectRoom } from "./roomHub";
import { validElements } from "./scenePatch";
import { kernelError, type DiagramSource, type SceneElement } from "./types";

import { baseElement, cardOf, htmlCard, imageCard, noteCard, textFileKind, PRESENTATION_LINK_PREFIX } from "./cards";

const FRAME_PADDING = 40;
const ITEM_GAP = 32;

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

// Kept only by the originating MCP session. Never infer ownership from a visible artifactId.
export type DeliveryHistory = Map<string, { frameId: string; id: string; content: string }>;

function cardContent(el: SceneElement) {
  const data = el.customData;
  return createHash("sha256").update(JSON.stringify([
    el.type, el.link, el.fileId, el.crop, data?.markdown, data?.documentBundle, data?.textFormat, data?.title, data?.version, data?.presentationName,
  ])).digest("hex");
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
    private readonly convertDiagram?: (source: DiagramSource) => Promise<SceneElement[]>,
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

  /** Explicit resource lists opt out of legacy source linking, including an empty list. */
  public async deliverFiles(
    room: ProjectRoom,
    input: {
      files: string[];
      resourceFiles?: string[];
      task: string;
      artifactId?: string;
      prompt?: string;
      referenceFileIds?: string[];
      onProgress?: (completed: number, total: number, file: string) => void | Promise<void>;
    },
    history?: DeliveryHistory,
  ): Promise<DeliverResult> {
    if (input.files.length === 0 || input.files.length > 32) {
      throw kernelError("BAD_REQUEST", "deliver requires between 1 and 32 files.");
    }

    const allowed = input.resourceFiles && new Set(input.resourceFiles.map(file => {
      if (!path.isAbsolute(file)) throw kernelError("BAD_REQUEST", "文档资源必须使用绝对路径。");
      return path.resolve(file);
    }));
    await room.assertWritable();
    const key = input.files.length === 1 && input.artifactId
      ? `${room.roomId}:${input.artifactId}` : "";
    const previous = key ? history?.get(key) : undefined;
    const frameId = previous?.frameId ?? randomUUID();
    const createdElements: SceneElement[] = [];
    const createdFileIds: string[] = [];
    const linkedDirs = new Set<string>();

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
        el = imageCard(record);
      } else if (allowed && isDocumentFile(filePath)) {
        el = await this.prepareLocalDocument(room, path.dirname(filePath), path.basename(filePath), allowed);
      } else if (ALLOWED_HTML_EXTS.has(ext)) {
        el = htmlCard(await this.assets.ingestHtmlFromFile(room, filePath));
      } else if (ALLOWED_MARKDOWN_EXTS.has(ext)) {
        el = noteCard(await this.readLocalMarkdownFile(filePath), path.basename(filePath), textFileKind(filePath));
      } else {
        throw kernelError("BAD_REQUEST", `Unsupported artifact type: ${ext || "(none)"}`);
      }

      el.frameId = frameId;
      el.customData = {
        ...el.customData,
        corestudio: { task: input.task, artifactId: input.artifactId },
      };
      createdElements.push(el);

      if (!allowed) {
        const linked = await this.linkedDirs
          .linkDirectory(room.projectPath, path.dirname(filePath), { skipIfTempOrProject: true })
          .catch(() => null);
        if (linked?.root.path) linkedDirs.add(linked.root.path);
      }

      if (input.onProgress) {
        await Promise.resolve(input.onProgress(i + 1, input.files.length, filePath)).catch(
          () => {},
        );
      }
    }

    // Re-read immediately before committing. File import above can take long enough
    // for the owner to move, edit or delete the target.
    if (previous || (key && history?.has(key))) {
      const card = room.data.scene.elements.find((el) => el.id === previous?.id);
      const frame = room.data.scene.elements.find((el) => el.id === frameId);
      const next = createdElements[0];
      if (!previous || previous !== history?.get(key) || !card || card.isDeleted || card.locked ||
          !frame || frame.isDeleted || frame.locked || cardContent(card) !== previous.content ||
          card.type !== next.type || cardOf(card)?.kind !== cardOf(next)?.kind) {
        throw kernelError("CONFLICT", "成品已修改、锁定或删除，请保留现有内容或换一个成品标识。", {
          code: "WRITEBACK_CONFLICT", elementId: previous?.id,
        });
      }
      const customData = { ...card.customData, ...next.customData };
      if (!next.customData?.documentBundle) delete customData.documentBundle;
      createdElements[0] = {
        ...card,
        fileId: next.fileId,
        link: next.link,
        customData,
        updated: next.updated,
        version: (card.version ?? 1) + 1,
        versionNonce: next.versionNonce,
      };
      room.appendElements(createdElements, "agent:deliver");
    } else {
      const origin = findPlacementOrigin(room);
      let x = origin.x + FRAME_PADDING;
      for (const el of createdElements) {
        el.x = x;
        el.y = origin.y + FRAME_PADDING;
        x += el.width + ITEM_GAP;
      }
      const width = Math.max(320, x - origin.x - ITEM_GAP + FRAME_PADDING);
      const height = Math.max(240, Math.max(...createdElements.map(el => el.height)) + FRAME_PADDING * 2);
      const frame = baseElement("frame", origin.x, origin.y, width, height, {
        id: frameId, name: input.task, strokeColor: "#b8bec8",
      });
      room.appendElements([frame, ...createdElements], "agent:deliver");
    }
    if (key) {
      const [card] = createdElements;
      history?.set(key, { frameId, id: card.id, content: cardContent(card) });
    }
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
      if (existing.type !== "embeddable" || cardOf(existing)?.kind !== "html" || currentVer !== input.expectedVersion) {
        throw kernelError(
          "CONFLICT",
          `Version mismatch (expected ${input.expectedVersion}, actual ${currentVer}).`,
        );
      }
      const updated: SceneElement = {
        ...existing,
        link: PRESENTATION_LINK_PREFIX + encodeURIComponent(html.assetRef),
        version: (existing.version ?? 1) + 1,
        versionNonce: Math.floor(Math.random() * 2_000_000_000),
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
    const card = { ...htmlCard(html), ...origin };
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
    await room.assertWritable();
    const origin = findPlacementOrigin(room);
    const card = { ...noteCard(text, input.title), ...origin };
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
      elements.push(imageCard(record));
    }
    const origin = findPlacementOrigin(room);
    for (const element of elements) {
      Object.assign(element, origin);
      origin.x += element.width + ITEM_GAP;
    }
    room.appendElements(elements, "agent:write_image");
    await room.flush();
    return { elementIds: elements.map((e) => e.id), fileIds };
  }

  public async writeDiagram(
    room: ProjectRoom,
    input: DiagramSource & { diagramId?: string; replace?: boolean },
  ): Promise<{ diagramId: string; elementIds: string[] }> {
    const diagramId = input.diagramId?.trim() || `diagram-${randomUUID().slice(0, 8)}`;
    if (!!input.elements?.length === !!input.mermaid?.trim()) {
      throw kernelError("BAD_REQUEST", "请提供一组图形或一段 Mermaid 定义。");
    }
    const matches = () => room.data.scene.elements.filter(
      (el) => !el.isDeleted && (el.customData?.corestudio as { diagramId?: string })?.diagramId === diagramId,
    );
    const previous = matches();
    if (!!input.replace !== !!previous.length || previous.some((el) => el.locked)) {
      throw kernelError("CONFLICT", "图表不存在、已锁定或与已有图表重名。");
    }
    let elements: SceneElement[];
    if (this.convertDiagram) {
      elements = await this.convertDiagram({ mermaid: input.mermaid, elements: input.elements });
    } else {
      // Headless mode can place simple geometry without a browser or font metrics.
      if (!input.elements || input.elements.some((el) => el.label || el.start || el.end)) {
        throw kernelError("BAD_REQUEST", "请在 CoreStudio 桌面版运行时连接 MCP 绘制 Mermaid 或带标签的图表。");
      }
      elements = input.elements.map((raw) => baseElement(String(raw.type || "rectangle"),
        Number(raw.x ?? 0), Number(raw.y ?? 0), Number(raw.width ?? 180), Number(raw.height ?? 76),
        { ...raw, id: randomUUID() },
      ));
    }
    if (!elements.length || !validElements(elements) || elements.some(el =>
      el.type === "image" && (!el.fileId || !room.data.imageRecords[el.fileId]))) {
      throw kernelError("BAD_REQUEST", "图表为空、含无效图形或引用了未登记的图片。");
    }
    await room.assertWritable();
    const current = matches();
    if (current.length !== previous.length || current.some((el, i) => el !== previous[i])) {
      throw kernelError("CONFLICT", "图表在转换期间已更改。");
    }
    const topLeft = (items: SceneElement[]) => ({
      x: Math.min(...items.map((el) => el.x)),
      y: Math.min(...items.map((el) => el.y)),
    });
    const origin = previous.length ? topLeft(previous) : findPlacementOrigin(room);
    const start = topLeft(elements);
    const created = elements.map((el) => ({
      ...el,
      x: el.x + origin.x - start.x,
      y: el.y + origin.y - start.y,
      customData: { ...el.customData, corestudio: { diagramId } },
    }));
    room.appendElements(created, "agent:write_diagram", new Set(previous.map((el) => el.id)));
    await room.flush();
    return { diagramId, elementIds: created.map((el) => el.id) };
  }

  private async documentCard(room: ProjectRoom, name: string, text: string, resolve: DocumentResolver) {
    if (ALLOWED_HTML_EXTS.has(path.extname(name).toLowerCase())) {
      const bundle = await copyDocumentResources(room, resolve, text, "html");
      return htmlCard(await this.assets.ingestHtmlFromString(room, text, name, bundle));
    }
    const format = textFileKind(name);
    const element = noteCard(text, name, format);
    if (format === "markdown") {
      const bundle = await copyDocumentResources(room, resolve, text, "markdown");
      if (bundle) element.customData = { ...element.customData, documentBundle: bundle };
    }
    return element;
  }

  // One desktop drop, not a persistent grant. Enumerate only top-level names;
  // open just the entry and the static dependencies found by the bundle parser.
  public async prepareDocumentFolder(room: ProjectRoom, folder: string) {
    await room.assertWritable();
    if (!path.isAbsolute(folder) || !(await fs.lstat(folder).catch(() => null))?.isDirectory()) {
      throw kernelError("BAD_REQUEST", "请选择真实的文档目录，不能使用符号链接。");
    }
    const root = await fs.realpath(folder);
    if (root === path.parse(root).root || await isSensitivePath(root) || root === room.projectPath ||
        root.startsWith(room.projectPath + path.sep) || room.projectPath.startsWith(root + path.sep)) {
      throw kernelError("FORBIDDEN", "请选择独立的设计提案目录。");
    }
    await this.linkedDirs.assertUnlinkedFolder(room.projectPath, root);
    const docs = [];
    let count = 0;
    for await (const file of await fs.opendir(root)) {
      if (++count > 2000) throw kernelError("PAYLOAD_TOO_LARGE", "目录条目过多，请拖入单独的设计提案目录。");
      if (file.isFile() && !file.name.startsWith(".") && isDocumentFile(file.name)) docs.push(file);
    }
    let entry;
    try { entry = documentEntry(docs); }
    catch (error) { throw kernelError("BAD_REQUEST", (error as Error).message); }
    if (!entry) throw kernelError("BAD_REQUEST", "目录顶层没有 HTML、Markdown 或 TXT 文档。");
    return this.prepareLocalDocument(room, root, entry.name);
  }

  private async prepareLocalDocument(room: ProjectRoom, directory: string, entryName: string, allowed?: Set<string>) {
    if (entryName.includes("\\")) throw kernelError("BAD_REQUEST", "文档文件名包含不支持的路径分隔符。");
    // Folder imports already resolved and validated their root before enumeration.
    const root = allowed ? await fs.realpath(directory) : directory;
    const checkedPath = async (name: string) => {
      const full = resolveInsideRoot(root, name);
      if (await fs.realpath(full).catch(() => null) !== full || await isSensitivePath(full)) {
        throw kernelError("FORBIDDEN", "文件缺失或路径不安全。");
      }
      return full;
    };
    const source = await checkedPath(entryName);
    let text: string;
    if (ALLOWED_HTML_EXTS.has(path.extname(source).toLowerCase())) {
      const { handle } = await openRegularFileNoFollow(source);
      try {
        const bytes = await readHandleBounded(handle, MAX_DOCUMENT_REWRITE, "HTML");
        text = bytes.toString("utf8");
        if (!text.trim() || !Buffer.from(text).equals(bytes)) throw kernelError("BAD_REQUEST", "请选择非空的 UTF-8 HTML 文档。");
      } finally { await handle.close(); }
    } else text = await this.readLocalMarkdownFile(source);
    const card = await this.documentCard(room, entryName, text, async name => {
      // Check the declared path before probing the filesystem for a dependency.
      if (allowed && !allowed.has(resolveInsideRoot(directory, name))) {
        throw kernelError("FORBIDDEN", "未授权的文档资源。");
      }
      const ext = path.extname(name).toLowerCase();
      const mimeType = IMAGE_MIME_BY_EXT[ext] ?? STYLE_MIME_BY_EXT[ext];
      if (!mimeType) throw kernelError("FORBIDDEN", "不支持的文档资源。");
      return { fullPath: await checkedPath(name), entry: { mimeType } };
    });
    await room.assertWritable();
    return card;
  }

  // Interactive views commit these through their own undo stack. Headless clients
  // can use the same preparation and let the room choose a free position.
  public async prepareLinkedFile(room: ProjectRoom, fileId: string) {
    const { entry, fullPath } = await this.linkedDirs.resolveLinkedFile(room.projectPath, fileId);
    const resolve: DocumentResolver = name => this.linkedDirs.resolveDocumentResource(room.projectPath, fileId, name);
    let element: SceneElement;
    if (entry.kind === "image") {
      element = imageCard(await this.assets.ingestImageFromFile(room, fullPath, {
        sourceType: "linked-copy",
      }), 480);
    } else if (entry.kind === "html") {
      if (entry.size <= MAX_DOCUMENT_REWRITE) {
        const { handle } = await openRegularFileNoFollow(fullPath);
        let bytes: Buffer;
        try { bytes = await readHandleBounded(handle, MAX_DOCUMENT_REWRITE, "HTML"); }
        finally { await handle.close(); }
        const source = bytes.toString("utf8");
        if (source.trim() && Buffer.from(source).equals(bytes)) {
          element = await this.documentCard(room, entry.name, source, resolve);
        } else {
          // Preserve the legacy byte-for-byte path for non-UTF-8 presentations.
          element = htmlCard(await this.assets.ingestHtmlFromFile(room, fullPath, entry.name));
        }
      } else {
        element = htmlCard(await this.assets.ingestHtmlFromFile(room, fullPath, entry.name));
      }
    } else {
      const { text } = await this.linkedDirs.readLinkedText(room.projectPath, fileId);
      element = await this.documentCard(room, entry.name, text, resolve);
    }
    element.customData = { ...element.customData, linkedFileId: fileId };
    return { element, name: entry.name, record: element.fileId ? room.data.imageRecords[element.fileId] : undefined };
  }

  public async placeLinkedFileOnCanvas(room: ProjectRoom, fileId: string) {
    const { element, name } = await this.prepareLinkedFile(room, fileId);
    await room.assertWritable();
    Object.assign(element, findPlacementOrigin(room));
    room.appendElements([element], "ui:place_linked");
    await room.flush();
    return { elementId: element.id, fileId: element.fileId, name };
  }
}
