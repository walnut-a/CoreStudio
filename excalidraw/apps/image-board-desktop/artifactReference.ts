import { cardOf } from "./kernel/cards";
import type { SceneElement } from "./kernel/types";

export interface ArtifactReference {
  projectId: string;
  items: { id: string; version: number; versionNonce: number }[];
}

export function describeSelection(elements: readonly SceneElement[]) {
  const ordered = [...elements].sort((a, b) => a.x - b.x || a.y - b.y);
  const pages = ordered.filter(el => cardOf(el)?.kind === "html");
  return ordered.map(el => {
    const card = cardOf(el);
    const text = card?.markdown ?? (el.type === "text" && typeof el.text === "string" ? el.text : undefined);
    const side = pages.length === 2 && pages[0].x !== pages[1].x
      ? el === pages[0] ? "左" : el === pages[1] ? "右" : undefined : undefined;
    return {
      id: el.id, version: el.version ?? 0, versionNonce: el.versionNonce ?? 0,
      kind: card?.kind ?? el.type, title: card?.title, side,
      x: el.x, y: el.y, width: el.width, height: el.height,
      ...(text !== undefined ? { text: text.slice(0, 4096), truncated: text.length > 4096 } : {}),
    };
  });
}
