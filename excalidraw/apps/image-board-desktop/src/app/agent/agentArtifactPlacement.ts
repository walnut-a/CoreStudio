import { newElementWith, newFrameElement } from "@excalidraw/element";
import type {
  ExcalidrawElement,
  ExcalidrawFrameElement,
  FractionalIndex,
} from "@excalidraw/element/types";
import { generateNKeysBetween } from "@excalidraw/fractional-indexing";
import { assignRoomIndices } from "./agentCommandWriteRuntime";
import type { AgentCommandPlacementViewport } from "./agentCommandRuntimeTypes";
import { findNearestOpenScenePlacement } from "../project/imagePlacement";
import { getSceneOccupiedBounds, type SceneBounds } from "../sceneGeometry";
import type { ProjectRoomScene } from "../../shared/projectRoomProtocol";

const PAD = 24;
const GAP = 36;

// Leave room for the Board toolbar and for the next few results. Only size
// incoming cards. A later delivery must never reflow work already on screen.
const deliveryLayout = (viewport: AgentCommandPlacementViewport | null) => {
  if (!viewport) return null;
  const { viewportCenter, viewportSize, zoomValue } = viewport;
  const availableWidth = (viewportSize.width - 48) / zoomValue - 2 * PAD;
  const availableHeight = (viewportSize.height - 176) / zoomValue - 2 * PAD;
  const columns = availableWidth >= 720 ? 2 : 1;
  const rows = availableHeight >= 520 ? 2 : 1;
  const width = Math.max(
    240,
    Math.min(448, (availableWidth - (columns - 1) * GAP) / columns),
  );
  const height = Math.max(
    180,
    Math.min(280, (availableHeight - (rows - 1) * GAP) / rows),
  );
  const rowWidth = width * columns + (columns - 1) * GAP;
  return {
    width,
    height,
    rowWidth,
    x: viewportCenter.x - rowWidth / 2 - PAD,
    y:
      viewportCenter.y +
      32 / zoomValue -
      (height * rows + (rows - 1) * GAP) / 2 -
      PAD,
  };
};
const overlaps = (a: SceneBounds, b: SceneBounds) =>
  a.x < b.x + b.width &&
  a.x + a.width > b.x &&
  a.y < b.y + b.height &&
  a.y + a.height > b.y;

export const placeArtifact = (
  scene: ProjectRoomScene,
  existing: readonly ExcalidrawElement[],
  incoming: ExcalidrawElement,
  frame: ExcalidrawFrameElement | undefined,
  delivery: { task: string; viewport: AgentCommandPlacementViewport | null },
): { card: ExcalidrawElement; elements: ProjectRoomScene["elements"] } => {
  const layout = deliveryLayout(delivery.viewport);
  if (layout) {
    const scale = Math.min(
      1,
      layout.width / incoming.width,
      layout.height / incoming.height,
    );
    incoming = newElementWith(incoming, {
      width: Math.max(1, Math.round(incoming.width * scale)),
      height: Math.max(1, Math.round(incoming.height * scale)),
    });
  }
  if (!frame) {
    const width = incoming.width + 2 * PAD;
    const height = incoming.height + 2 * PAD;
    const origin = findNearestOpenScenePlacement({
      startX: layout?.x ?? -width / 2,
      startY: layout?.y ?? -height / 2,
      totalWidth: width,
      totalHeight: height,
      occupiedBounds: getSceneOccupiedBounds(existing),
      gap: 72,
    });
    const created = newFrameElement({
      ...origin,
      name: delivery.task,
      width,
      height,
    });
    const card = newElementWith(incoming, {
      x: origin.x + PAD,
      y: origin.y + PAD,
      frameId: created.id,
    });
    return {
      card,
      elements: assignRoomIndices(scene.elements, [card, created]),
    };
  }
  const children = getSceneOccupiedBounds(
    existing.filter((el) => el.frameId === frame.id),
  );
  const left = frame.x + PAD;
  const top = frame.y + PAD;
  const lastRow = children.reduce((bottom, el) => Math.max(bottom, el.y), top);
  const right = children.reduce(
    (edge, el) =>
      el.y + el.height + GAP > lastRow
        ? Math.max(edge, el.x + el.width + GAP)
        : edge,
    left,
  );
  const bottom = children.reduce(
    (edge, el) => Math.max(edge, el.y + el.height + GAP),
    top,
  );
  const obstacles = getSceneOccupiedBounds(
    existing.filter((el) => el.id !== frame.id && el.frameId !== frame.id),
  );
  const candidates = [
    ...(right + incoming.width <=
    left + Math.max(layout?.rowWidth ?? 1360, frame.width - 2 * PAD)
      ? [{ x: right, y: lastRow }]
      : []),
    { x: left, y: bottom },
    { x: frame.x - GAP - incoming.width, y: top },
    { x: left, y: frame.y - GAP - incoming.height },
  ];
  const placement = candidates
    .map(({ x, y }) => {
      const frameX = Math.min(frame.x, x - PAD);
      const frameY = Math.min(frame.y, y - PAD);
      return {
        x,
        y,
        bounds: {
          x: frameX,
          y: frameY,
          width:
            Math.max(frame.x + frame.width, x + incoming.width + PAD) - frameX,
          height:
            Math.max(frame.y + frame.height, y + incoming.height + PAD) -
            frameY,
        },
      };
    })
    .find(({ x, y, bounds }) => {
      const card = { x, y, width: incoming.width, height: incoming.height };
      return (
        !children.some((el) => overlaps(card, el)) &&
        !obstacles.some(
          (el) =>
            overlaps(card, el) ||
            (!overlaps(frame, el) && overlaps(bounds, el)),
        )
      );
    });
  // A boxed-in frame cannot grow without covering the user's other work.
  if (!placement)
    return placeArtifact(scene, existing, incoming, undefined, delivery);
  const { x, y, bounds } = placement;
  const resized = newElementWith(frame, bounds);
  // Native frame children are immediately below their frame in the z-order.
  const previous = existing[existing.indexOf(frame) - 1];
  const [index] = generateNKeysBetween(previous?.index ?? null, frame.index, 1);
  const card = newElementWith(incoming, {
    x,
    y,
    frameId: frame.id,
    index: index as FractionalIndex,
  });
  return { card, elements: resized === frame ? [card] : [card, resized] };
};
