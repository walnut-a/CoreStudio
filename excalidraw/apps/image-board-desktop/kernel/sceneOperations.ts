// Native scene operations shared by offline writers. No renderer, session, or I/O.
import { createHash, randomUUID } from "node:crypto";
import { baseElement, cardOf, htmlCard } from "./cards";
import { revise } from "./sceneModel";
import { kernelError, type ImageRecordMap, type SceneElement } from "./types";

export function matchesRevision(el: SceneElement, ref: { version: number; versionNonce: number }) {
  return (el.version ?? 0) === ref.version && (el.versionNonce ?? 0) === ref.versionNonce;
}

export function cardContent(el: SceneElement) {
  const data = el.customData;
  return createHash("sha256")
    .update(
      JSON.stringify([
        el.type,
        el.link,
        el.fileId,
        el.crop,
        data?.markdown,
        data?.documentBundle,
        data?.textFormat,
        data?.title,
        data?.version,
        data?.presentationName,
      ]),
    )
    .digest("hex");
}

export function deliveryReceipt(elements: SceneElement[], key: string) {
  const previous = elements.filter(
    (el) => (el.customData?.corestudio as { deliveryKey?: string })?.deliveryKey === key,
  );
  const positions = previous
    .filter((el) => el.type !== "frame" && !el.isDeleted)
    .map(({ id, x, y }) => ({ id, x, y }));
  return {
    found: previous.length > 0,
    frameId: previous.find((el) => el.type === "frame" && !el.isDeleted)?.id,
    elementIds: positions.map((item) => item.id),
    positions,
  };
}

export function inDeliveryFrame(
  el: SceneElement,
  frameId: string,
  corestudio: {
    task: string;
    artifactId?: string;
    deliveryKey?: string;
  },
): SceneElement {
  return { ...el, frameId, customData: { ...el.customData, corestudio } };
}

export function frameForDelivery(
  id: string,
  name: string,
  origin: { x: number; y: number },
  width: number,
  height: number,
  deliveryKey?: string,
) {
  return baseElement("frame", origin.x, origin.y, width, height, {
    id,
    name,
    strokeColor: "#b8bec8",
    ...(deliveryKey && { customData: { corestudio: { deliveryKey } } }),
  });
}

export function sameCardType(card: SceneElement, next: SceneElement) {
  return card.type === next.type && cardOf(card)?.kind === cardOf(next)?.kind;
}

export function replaceContent(card: SceneElement, next: SceneElement) {
  const customData = { ...card.customData, ...next.customData };
  if (!next.customData?.documentBundle) delete customData.documentBundle;
  return revise(card, { fileId: next.fileId, link: next.link, customData });
}

export function htmlVersion(el: SceneElement) {
  return el.type === "embeddable" && cardOf(el)?.kind === "html" ? el.customData?.version : undefined;
}

export function replacePage(el: SceneElement, html: Parameters<typeof htmlCard>[0]) {
  const { link, customData } = htmlCard(html);
  return revise(el, { link, customData: { ...el.customData, ...customData } });
}

export function makePlaceholderElement(
  jobId: string,
  x: number,
  y: number,
  width: number,
  height: number,
  prompt: string,
  status: "running" | "error",
) {
  return baseElement("rectangle", x, y, width, height, {
    id: `gen-placeholder-${jobId}`,
    strokeColor: status === "error" ? "#dc2626" : "#6d5efc",
    backgroundColor: status === "error" ? "#fef2f2" : "#f4f2ff",
    strokeWidth: 2,
    strokeStyle: "dashed",
    opacity: 90,
    roundness: { type: 3 },
    customData: { corestudioGeneration: { jobId, status, prompt: prompt.slice(0, 200) } },
  });
}

export function makeGeneratedImageElement(
  fileId: string,
  x: number,
  y: number,
  rawWidth: number,
  rawHeight: number,
) {
  const scale = Math.min(1, 512 / Math.max(rawWidth || 512, rawHeight || 512));
  const width = Math.max(1, Math.round((rawWidth || 512) * scale));
  const height = Math.max(1, Math.round((rawHeight || 512) * scale));
  return baseElement("image", x, y, width, height, {
    strokeColor: "transparent",
    fileId,
    status: "saved",
    scale: [1, 1],
  });
}

export function copySelection(
  source: SceneElement[],
  target: SceneElement[],
  ids: string[],
  records: ImageRecordMap,
) {
  const selection = new Set(ids);
  const live = source.filter((el) => !el.isDeleted);
  const children = new Map<string, string[]>();
  for (const e of live)
    for (const parent of [e.frameId, e.containerId]) {
      if (typeof parent !== "string") continue;
      const list = children.get(parent) ?? [];
      list.push(e.id);
      children.set(parent, list);
    }
  for (const id of selection) for (const child of children.get(id) ?? []) selection.add(child);
  const items = live.filter((el) => selection.has(el.id));
  if (items.length !== selection.size) throw kernelError("CONFLICT", "选区已变化。");
  const mapped = new Map(items.map((e) => [e.id, randomUUID()]));
  const groups = new Map<string, string>();
  const remap = (id: unknown) => (typeof id === "string" ? mapped.get(id) ?? null : null);
  const images: ImageRecordMap = {};
  const x =
    Math.max(0, ...target.filter((e) => !e.isDeleted).map((e) => e.x + e.width + 48)) -
    Math.min(...items.map((e) => e.x));
  const copies = items.map((item) => {
    const el = structuredClone(item);
    el.id = mapped.get(item.id)!;
    el.x += x;
    delete el.index;
    if (el.customData?.corestudio) delete el.customData.corestudio;
    el.frameId = remap(el.frameId);
    el.containerId = remap(el.containerId);
    if (Array.isArray(el.groupIds))
      el.groupIds = el.groupIds.map((id) => {
        if (!groups.has(id)) groups.set(id, randomUUID());
        return groups.get(id);
      });
    if (Array.isArray(el.boundElements))
      el.boundElements = el.boundElements
        .filter((link) => mapped.has(link.id))
        .map((link) => ({ ...link, id: remap(link.id) }));
    for (const key of ["startBinding", "endBinding"]) {
      const binding = el[key] as { elementId: string } | null;
      if (binding)
        el[key] = mapped.has(binding.elementId) ? { ...binding, elementId: remap(binding.elementId) } : null;
    }
    if (el.fileId) images[el.fileId] = records[el.fileId];
    return el;
  });
  return { items, selection, copies, images };
}
