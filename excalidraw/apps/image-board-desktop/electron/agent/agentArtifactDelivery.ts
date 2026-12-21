import { createHash } from "node:crypto";
import { newElementWith } from "@excalidraw/element";
import type { ExcalidrawElement } from "@excalidraw/element/types";
import { placeArtifact } from "../../src/app/agent/agentArtifactPlacement";
import type { AgentCommandPlacementViewport } from "../../src/app/agent/agentCommandRuntimeTypes";
import type { PreparedAgentWriterCommand } from "../../src/shared/agentBridgeTypes";
import { presentationAssetFromLink } from "../../src/shared/htmlPresentation";
import { noteLink } from "../../src/shared/projectDocumentAsset";
import type { ProjectRoom, ProjectRoomScene } from "../room/projectRoom";

export interface ArtifactDelivery {
  task: string;
  artifactId: string;
  fingerprint: string;
  viewport: AgentCommandPlacementViewport | null;
  assertActive: () => void;
}

interface DeliveryState {
  tail: Promise<void>;
  frames: Map<string, string>;
  artifacts: Map<string, { id: string; revision: string; fingerprint: string }>;
}

// Session identity and source keys belong to the runtime, never to a portable scene.
const deliveries = new WeakMap<ProjectRoom, DeliveryState>();
const stateFor = (room: ProjectRoom) => {
  let state = deliveries.get(room);
  if (!state) {
    state = {
      tail: Promise.resolve(),
      frames: new Map(),
      artifacts: new Map(),
    };
    deliveries.set(room, state);
  }
  return state;
};

// Take the next scene snapshot only after the preceding placement has committed.
export function enqueueArtifactDelivery<T>(
  room: ProjectRoom,
  run: () => Promise<T>,
) {
  const state = stateFor(room);
  const next = state.tail.then(run);
  state.tail = next.then(
    () => undefined,
    () => undefined,
  );
  return next;
}

const conflict = (message: string): never => {
  throw Object.assign(new Error(message), { code: "WRITEBACK_CONFLICT" });
};

const revisionOf = (element: ExcalidrawElement) => {
  if (element.type === "image") return "image:" + element.fileId;
  if (
    element.link === noteLink &&
    typeof element.customData?.markdown === "string"
  )
    return (
      "markdown:" +
      createHash("sha256").update(element.customData.markdown).digest("hex")
    );
  return element.link + ":" + element.customData?.htmlVersion;
};

const updateArtifact = (
  existing: ExcalidrawElement,
  incoming: ExcalidrawElement,
  prepared: PreparedAgentWriterCommand,
) => {
  if (existing.type === "image" && incoming.type === "image") {
    return newElementWith(existing, { fileId: incoming.fileId });
  }
  if (existing.type === "embeddable" && incoming.type === "embeddable") {
    if (existing.link === noteLink && incoming.link === noteLink) {
      return newElementWith(existing, {
        customData: {
          ...existing.customData,
          markdown: incoming.customData?.markdown,
        },
      });
    }
    const asset = presentationAssetFromLink(existing.link);
    const version = existing.customData?.htmlVersion;
    if (asset && typeof version === "string" && prepared.htmlWrite) {
      // Reuse the normal HTML transaction, including its on-disk version check.
      prepared.htmlWrite = {
        ...prepared.htmlWrite,
        asset,
        expectedVersion: version,
      };
      prepared.result = { ...prepared.result, asset };
      return newElementWith(existing, {
        customData: {
          ...existing.customData,
          htmlVersion: incoming.customData?.htmlVersion,
          size: incoming.customData?.size,
        },
      });
    }
  }
  return conflict("产物类型已改变，请使用新的产物标识。");
};

export function prepareArtifactDelivery(
  room: ProjectRoom,
  actorId: string,
  scene: ProjectRoomScene,
  delivery: ArtifactDelivery,
  prepared: PreparedAgentWriterCommand,
) {
  const state = stateFor(room);
  const taskKey = JSON.stringify([actorId, delivery.task]);
  const artifactKey = JSON.stringify([actorId, delivery.artifactId]);
  const previous = state.artifacts.get(artifactKey);
  const frameId = state.frames.get(taskKey);
  const existing = scene.elements as unknown as readonly ExcalidrawElement[];
  const incoming = prepared.elements[0] as unknown as ExcalidrawElement;
  if (prepared.elements.length !== 1) return conflict("一次只能投递一个产物。");

  let card: ExcalidrawElement;
  if (previous) {
    const target = existing.find(
      (el) => el.id === previous.id && !el.isDeleted,
    );
    if (
      !target ||
      revisionOf(target) !== previous.revision ||
      target.locked ||
      (target.frameId &&
        existing.some(
          (el) => el.id === target.frameId && el.locked && !el.isDeleted,
        ))
    )
      return conflict("已投递的产物被移除、锁定或编辑，已保留画布上的改动。");
    if (previous.fingerprint === delivery.fingerprint) {
      if (target.type === "image" && incoming.type === "image") {
        prepared.elements = [];
        delete prepared.files;
        prepared.result = {
          elementId: target.id,
          frameId: target.frameId,
          fileIds: [target.fileId],
          unchanged: true,
          updated: false,
        };
        return;
      }
      if (target.type === "embeddable" && incoming.type === "embeddable") {
        const asset = presentationAssetFromLink(target.link);
        prepared.elements = [];
        delete prepared.htmlWrite;
        prepared.result = {
          ...prepared.result,
          ...(asset ? { asset } : {}),
          elementId: target.id,
          frameId: target.frameId,
          unchanged: true,
          updated: false,
        };
        return;
      }
    }
    card = updateArtifact(target, incoming, prepared);
    prepared.elements = [card];
    // Leave the superseded asset in the same soft-deleted state as an image
    // removed by hand. Project repair must not restore it as a missing card.
    if (
      target.type === "image" &&
      incoming.type === "image" &&
      incoming.fileId !== target.fileId &&
      !existing.some(
        (el) =>
          el.id !== target.id &&
          el.type === "image" &&
          el.fileId === target.fileId,
      )
    ) {
      prepared.elements.push(
        newElementWith(incoming, { fileId: target.fileId, isDeleted: true }),
      );
    }
  } else {
    const frame = existing.find((el) => el.id === frameId && !el.isDeleted);
    if (frameId && (frame?.type !== "frame" || frame.locked))
      return conflict("任务框已移除或锁定，已停止向这里添加产物。");
    const placed = placeArtifact(
      scene,
      existing,
      incoming,
      frame?.type === "frame" ? frame : undefined,
      delivery,
    );
    card = placed.card;
    prepared.elements = placed.elements;
  }
  prepared.result = {
    ...prepared.result,
    elementId: card.id,
    frameId: card.frameId,
    updated: !!previous,
  };
  // The room can accept a write even when persistence fails. Remember its
  // identity at acceptance so that a retry never inserts another card.
  return () => {
    if (!previous && card.frameId) state.frames.set(taskKey, card.frameId);
    state.artifacts.set(artifactKey, {
      id: card.id,
      revision: revisionOf(card),
      fingerprint: delivery.fingerprint,
    });
  };
}
