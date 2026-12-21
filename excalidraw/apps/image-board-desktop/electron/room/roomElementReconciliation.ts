import { randomInt } from "node:crypto";

import {
  generateNKeysBetween,
  validateOrderKey,
} from "@excalidraw/fractional-indexing";

import type { ProjectRoomSceneElement } from "../../src/shared/projectRoomProtocol";

export type RoomSceneElement = ProjectRoomSceneElement;

export const chooseAuthoritativeRoomElement = <T extends RoomSceneElement>(
  current: T | undefined,
  incoming: T,
): T => {
  if (!current) {
    return incoming;
  }
  if (current.version > incoming.version) {
    return current;
  }
  if (current.version < incoming.version) {
    return incoming;
  }
  return current.versionNonce <= incoming.versionNonce ? current : incoming;
};

export const isValidRoomOrderKey = (index: unknown): index is string => {
  if (typeof index !== "string" || index.length === 0) {
    return false;
  }
  try {
    validateOrderKey(index);
    return true;
  } catch {
    return false;
  }
};

export const orderRoomSceneElements = <T extends RoomSceneElement>(
  elements: readonly T[],
  options: { cloneElements?: boolean } = {},
): T[] => {
  const cloneAll = options.cloneElements !== false;
  const entries = elements.map((element) => ({
    element: cloneAll ? structuredClone(element) : element,
    validIndex: isValidRoomOrderKey(element.index),
  }));

  entries.sort((left, right) => {
    const leftIndex = left.element.index;
    const rightIndex = right.element.index;
    if (left.validIndex && right.validIndex) {
      if (leftIndex! < rightIndex!) {
        return -1;
      }
      if (leftIndex! > rightIndex!) {
        return 1;
      }
      return left.element.id.localeCompare(right.element.id);
    }
    if (left.validIndex) {
      return -1;
    }
    if (right.validIndex) {
      return 1;
    }
    return left.element.id.localeCompare(right.element.id);
  });

  const ordered = entries.map((entry) => entry.element);
  const validFlags = entries.map((entry) => entry.validIndex);

  let lowerBound: string | null = null;
  let position = 0;
  while (position < ordered.length) {
    const currentIndex = ordered[position].index;
    if (
      validFlags[position] &&
      (lowerBound === null || lowerBound < (currentIndex as string))
    ) {
      lowerBound = currentIndex as string;
      position += 1;
      continue;
    }

    let upperBoundPosition = position + 1;
    while (upperBoundPosition < ordered.length) {
      const candidate = ordered[upperBoundPosition].index;
      if (
        validFlags[upperBoundPosition] &&
        (lowerBound === null || lowerBound < (candidate as string))
      ) {
        break;
      }
      upperBoundPosition += 1;
    }
    const upperBound =
      upperBoundPosition < ordered.length
        ? (ordered[upperBoundPosition].index as string)
        : null;
    const replacementIndices = generateNKeysBetween(
      lowerBound,
      upperBound,
      upperBoundPosition - position,
    );
    for (let offset = 0; offset < replacementIndices.length; offset += 1) {
      const element = cloneAll
        ? ordered[position + offset]
        : structuredClone(ordered[position + offset]);
      element.index = replacementIndices[offset];
      element.version += 1;
      element.versionNonce = randomInt(0, 2 ** 31);
      (element as ProjectRoomSceneElement).updated = Date.now();
      ordered[position + offset] = element;
    }
    lowerBound = replacementIndices.at(-1) ?? lowerBound;
    position = upperBoundPosition;
  }

  return ordered;
};
