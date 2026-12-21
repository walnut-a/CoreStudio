import {
  newElementWith,
  newEmbeddableElement,
  newFrameElement,
} from "@excalidraw/element";
import type { ExcalidrawElement, FileId } from "@excalidraw/element/types";
import { PRESENTATION_LINK_PREFIX } from "../shared/htmlPresentation";
import { documentLink } from "../shared/projectDocumentAsset";
import {
  sourceName,
  sourceLink,
  sourceIdFromLink,
  type CollectedFile,
  type LinkedDirectorySnapshot,
  type LinkedFolder,
  type LinkedFile,
} from "../shared/linkedDirectories";
import { arrangeGalleryFiles, GAP } from "./galleryLayout";
import { appendElementsWithSyncedIndices } from "./sceneOrder";
import { getSceneOccupiedBounds, type SceneBounds } from "./sceneGeometry";
import { findNearestOpenScenePlacement } from "./project/imagePlacement";

export const folderKey = ({ rootId, relative }: LinkedFolder) =>
  rootId + "/" + relative;
export function linkedPlacements(elements: readonly ExcalidrawElement[]) {
  const index = new Map<string, string[]>();
  for (const e of elements) {
    const source =
      e.type === "embeddable" && !e.isDeleted && sourceIdFromLink(e.link);
    if (source) {
      const ids = index.get(source) ?? [];
      ids.push(e.id);
      index.set(source, ids);
    }
  }
  return index;
}

type BatchGroup = {
  name?: string;
  key?: string;
  parent?: string;
  depth: number;
  files: LinkedFile[];
};
export type LinkedBatch = BatchGroup[];
const parentOf = (relative: string) =>
  relative.slice(0, Math.max(0, relative.lastIndexOf("/")));
export function buildLinkedBatch(
  snapshot: LinkedDirectorySnapshot,
  ids: string[],
  folders: LinkedFolder[],
): LinkedBatch {
  const chosen = new Set(ids);
  const available = snapshot.files.filter(
    (f) => f.listed && f.status === "ready",
  );
  const groups = new Map<string, BatchGroup>();
  const roots = new Map(snapshot.roots.map((r) => [r.id, r]));
  const selectedFolders = [...folders].sort(
    (a, b) => a.relative.length - b.relative.length,
  );
  for (const top of selectedFolders) {
    const root = roots.get(top.rootId);
    if (!root?.linked || root.status !== "ready" || groups.has(folderKey(top)))
      continue;
    const prefix = folderKey(top) + (top.relative ? "/" : "");
    const nested = snapshot.folders.filter((f) =>
      folderKey(f).startsWith(prefix),
    );
    const order = [
      top,
      ...nested.sort((a, b) =>
        a.relative.localeCompare(b.relative, undefined, { numeric: true }),
      ),
    ];
    for (const folder of order) {
      const key = folderKey(folder);
      const parent =
        folder === top
          ? undefined
          : folder.rootId + "/" + parentOf(folder.relative);
      const name = folder.relative.split("/").at(-1) || root.name;
      groups.set(key, {
        name,
        key,
        parent,
        depth: parent ? (groups.get(parent)?.depth ?? 0) + 1 : 0,
        files: [],
      });
    }
  }
  const loose: LinkedFile[] = [];
  for (const file of available) {
    const group = groups.get(file.rootId + "/" + parentOf(file.relative));
    if (group) group.files.push(file);
    else if (chosen.has(file.id)) loose.push(file);
  }
  // Only folders with selected contents (or descendants) need a frame.
  const required = new Set<string>();
  for (const group of groups.values())
    if (group.files.length) {
      let key = group.key;
      while (key && !required.has(key)) {
        required.add(key);
        key = groups.get(key)?.parent;
      }
    }
  const result = [...groups.values()].filter((g) => required.has(g.key!));
  if (loose.length) {
    const rank = new Map(ids.map((id, i) => [id, i]));
    loose.sort((a, b) => rank.get(a.id)! - rank.get(b.id)!);
    result.unshift({ depth: 0, files: loose });
  }
  return result;
}
const fitImageDimensions = (width: number, height: number): [number, number] => {
  const maxEdge = 360;
  const scale = Math.min(1, maxEdge / Math.max(width, height));
  return [
    Math.max(48, Math.round(width * scale)),
    Math.max(48, Math.round(height * scale)),
  ];
};
const cardSize = (
  file: LinkedFile,
  collected?: ReadonlyMap<string, CollectedFile>,
): [number, number] => {
  const copied = collected?.get(file.id);
  if (
    copied?.kind === "image" &&
    copied.width &&
    copied.height &&
    copied.width > 0 &&
    copied.height > 0
  ) {
    return fitImageDimensions(copied.width, copied.height);
  }
  switch (file.kind) {
    case "image":
      return [336, 252];
    case "video":
    case "html":
      return [416, 260];
    case "audio":
      return [360, 124];
    case "pdf":
      return [300, 388];
    case "attachment":
      return [340, 112];
    default:
      return [360, 238];
  }
};
function layoutGroup(
  group: BatchGroup,
  collected?: ReadonlyMap<string, CollectedFile>,
) {
  return {
    ...group,
    ...arrangeGalleryFiles(
      group.files,
      (file) => cardSize(file, collected),
      group.name ? 30 : 0,
    ),
  };
}

export function placeLinkedBatch(
  existing: readonly ExcalidrawElement[],
  batch: LinkedBatch,
  point: { x: number; y: number },
  preferredBounds?: SceneBounds,
  atPointer = false,
  collected?: ReadonlyMap<string, CollectedFile>,
) {
  const blocks = batch.map((group) => layoutGroup(group, collected));
  if (!blocks.length) return [...existing];
  // Native frames cannot be nested. Place each generation in its own column,
  // and keep the parent frame id for hierarchy without fighting canvas edits.
  const widths: number[] = [];
  for (const g of blocks)
    widths[g.depth] = Math.max(widths[g.depth] ?? 0, g.width);
  let width = 0,
    height = 0;
  const x = widths.map((w) => {
    const left = width;
    width += w + 84;
    return left;
  });
  const nextY: number[] = [];
  const byKey = new Map<string, typeof blocks[number]>();
  for (const g of blocks) {
    g.x = x[g.depth];
    g.y = Math.max(
      nextY[g.depth] ?? 0,
      g.parent ? byKey.get(g.parent)?.y ?? 0 : 0,
    );
    if (g.key) byKey.set(g.key, g);
    height = Math.max(height, g.y + g.height);
    nextY[g.depth] = g.y + g.height + 80;
  }
  const origin = atPointer
    ? point
    : findNearestOpenScenePlacement({
        startX: point.x,
        startY: point.y,
        totalWidth: width - 84,
        totalHeight: height,
        occupiedBounds: getSceneOccupiedBounds(existing),
        gap: preferredBounds ? GAP : 72,
        preferredBounds,
      });
  const frameIds = new Map<string, string>();
  const appended: ExcalidrawElement[] = [];
  for (const group of blocks) {
    const position = { x: origin.x + group.x, y: origin.y + group.y };
    const frame = group.name
      ? newFrameElement({
          ...position,
          name: group.name,
          width: group.width,
          height: group.height,
          ...(group.parent
            ? {
                customData: { sourceParentFrameId: frameIds.get(group.parent) },
              }
            : {}),
        })
      : undefined;
    if (frame && group.key) frameIds.set(group.key, frame.id);
    for (const { file, x, y, width, height } of group.items) {
      const copied = collected?.get(file.id);
      const base = newEmbeddableElement({
        type: "embeddable",
        x: position.x + x,
        y: position.y + y,
        width,
        height,
        frameId: frame?.id ?? null,
        strokeColor: "transparent",
        roughness: 0,
        link: copied
          ? copied.kind === "image"
            ? null
            : copied.kind === "html"
            ? PRESENTATION_LINK_PREFIX + encodeURIComponent(copied.asset)
            : documentLink(copied.asset)
          : sourceLink(file.id),
        customData: { presentationName: sourceName(file), size: file.size },
      });
      if (copied?.kind === "image") {
        appended.push({
          ...base,
          type: "image",
          fileId: copied.fileId as FileId,
          status: "saved",
          scale: [1, 1],
          crop: null,
        });
      } else {
        appended.push(base);
      }
    }
    if (frame) appended.push(frame);
  }
  return appendElementsWithSyncedIndices(existing, appended);
}
export type SourceReplacement = {
  sourceId: string;
  result: CollectedFile | { kind: "source"; file: LinkedFile };
};
export function replaceLinkedElements(
  elements: readonly ExcalidrawElement[],
  updates: ReadonlyMap<string, SourceReplacement>,
): ExcalidrawElement[] {
  const locked = new Set(
    elements.filter((e) => !e.isDeleted && e.locked).map((e) => e.id),
  );
  return elements.map((el): ExcalidrawElement => {
    const update = updates.get(el.id);
    if (
      !update ||
      el.type !== "embeddable" ||
      el.isDeleted ||
      el.locked ||
      (el.frameId && locked.has(el.frameId)) ||
      sourceIdFromLink(el.link) !== update.sourceId
    )
      return el;
    const { result } = update;
    if (result.kind === "image") {
      const base = newElementWith(el, { link: null });
      return {
        ...base,
        type: "image",
        fileId: result.fileId as FileId,
        status: "saved",
        scale: [1, 1],
        crop: null,
      };
    }
    if (result.kind === "source")
      return newElementWith(el, {
        link: sourceLink(result.file.id),
        customData: {
          ...el.customData,
          presentationName: sourceName(result.file),
          size: result.file.size,
        },
      });
    return newElementWith(el, {
      link:
        result.kind === "html"
          ? PRESENTATION_LINK_PREFIX + encodeURIComponent(result.asset)
          : documentLink(result.asset),
    });
  });
}
