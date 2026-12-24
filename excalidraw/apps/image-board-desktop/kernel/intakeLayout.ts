import type { SceneElement } from "./types";

const INTAKE_IMAGE_GAP = 60;
const INTAKE_LAYOUT_MAX_WIDTH = 10 * 640 + 9 * INTAKE_IMAGE_GAP;
const INTAKE_BATCH_GAP = 120;

interface IntakeSceneBounds {
  x: number;
  y: number;
  width: number;
  height: number;
}

const getSceneElementBounds = (
  element: SceneElement,
): IntakeSceneBounds | null => {
  if (element.isDeleted) return null;
  const x = Number(element.x ?? 0),
    y = Number(element.y ?? 0),
    width = Number(element.width ?? 0),
    height = Number(element.height ?? 0),
    angle = Number(element.angle ?? 0);
  if (![x, y, width, height, angle].every(Number.isFinite)) return null;
  if (angle === 0) return { x, y, width, height };
  const rotatedWidth =
    Math.abs(width * Math.cos(angle)) + Math.abs(height * Math.sin(angle));
  const rotatedHeight =
    Math.abs(width * Math.sin(angle)) + Math.abs(height * Math.cos(angle));
  return {
    x: x + width / 2 - rotatedWidth / 2,
    y: y + height / 2 - rotatedHeight / 2,
    width: rotatedWidth,
    height: rotatedHeight,
  };
};

const boundsOverlap = (first: IntakeSceneBounds, second: IntakeSceneBounds) =>
  first.x < second.x + second.width + INTAKE_IMAGE_GAP &&
  first.x + first.width + INTAKE_IMAGE_GAP > second.x &&
  first.y < second.y + second.height + INTAKE_IMAGE_GAP &&
  first.y + first.height + INTAKE_IMAGE_GAP > second.y;

const getIntakeAnchor = (elements: readonly SceneElement[]) => {
  let right = -Infinity,
    top = Infinity;
  for (const element of elements) {
    const bounds = getSceneElementBounds(element);
    if (!bounds) continue;
    right = Math.max(right, bounds.x + bounds.width);
    top = Math.min(top, bounds.y);
  }
  return {
    x: Number.isFinite(right) ? right + INTAKE_BATCH_GAP : 0,
    y: Number.isFinite(top) ? top : 0,
  };
};

// Live geometry defines the intake area; deleted slots cannot extend its bounds.
export const placeIntakeImages = (
  entries: SceneElement[],
  sceneElements: readonly SceneElement[],
) => {
  const imported = sceneElements.filter((el) =>
    el.fileId?.startsWith("intake-"),
  );
  const previous = imported
    .map(getSceneElementBounds)
    .filter((bounds): bounds is IntakeSceneBounds => !!bounds);
  const anchor = getIntakeAnchor(sceneElements);
  const left = previous.length
    ? Math.min(...previous.map((bounds) => bounds.x))
    : anchor.x;
  let y = previous.length
    ? Math.max(...previous.map((bounds) => bounds.y))
    : anchor.y;
  const lastRow = previous.filter((bounds) => bounds.y === y);
  let rowBottom = lastRow.length
    ? Math.max(...lastRow.map((bounds) => bounds.y + bounds.height))
    : y;
  // Keep holes in the current row, but discard stale slots left behind by
  // compacting/moving the live images. A deleted-only row is not an anchor.
  const deletedSlots = imported
    .filter((element) => element.isDeleted)
    .map((element) => getSceneElementBounds({ ...element, isDeleted: false }))
    .filter(
      (bounds): bounds is IntakeSceneBounds =>
        !!bounds &&
        lastRow.length > 0 &&
        bounds.y === y &&
        bounds.x >= left &&
        bounds.x + bounds.width <= left + INTAKE_LAYOUT_MAX_WIDTH &&
        bounds.y + bounds.height <= rowBottom,
    );
  let x = lastRow.length
    ? Math.max(
        ...lastRow.map((bounds) => bounds.x + bounds.width),
        ...deletedSlots.map((bounds) => bounds.x + bounds.width),
      ) + INTAKE_IMAGE_GAP
    : left;
  const occupied = sceneElements
    .map(getSceneElementBounds)
    .filter((bounds): bounds is IntakeSceneBounds => !!bounds);
  const nextRow = () => {
    x = left;
    y = rowBottom + INTAKE_IMAGE_GAP;
    rowBottom = y;
  };
  for (const entry of entries) {
    const width = Number(entry.width),
      height = Number(entry.height);
    if (x + width > left + INTAKE_LAYOUT_MAX_WIDTH) nextRow();
    // Move only forward in reading order. Never fill holes in earlier rows.
    while (true) {
      const blockers = occupied.filter((bounds) =>
        boundsOverlap({ x, y, width, height }, bounds),
      );
      if (!blockers.length) break;
      const nextX =
        Math.max(...blockers.map((bounds) => bounds.x + bounds.width)) +
        INTAKE_IMAGE_GAP;
      if (nextX + width <= left + INTAKE_LAYOUT_MAX_WIDTH) x = nextX;
      else {
        rowBottom = Math.max(
          rowBottom,
          ...blockers.map((bounds) => bounds.y + bounds.height),
        );
        nextRow();
      }
    }
    Object.assign(entry, { x, y });
    occupied.push({ x, y, width, height });
    x += width + INTAKE_IMAGE_GAP;
    rowBottom = Math.max(rowBottom, y + height);
  }
};
