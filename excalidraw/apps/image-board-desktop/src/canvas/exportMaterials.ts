import { FONT_FAMILY, getFontString } from "@excalidraw/common";
import { newTextElement, wrapText, type RenderEnvironment } from "@excalidraw/element";
import type { NonDeletedExcalidrawElement } from "@excalidraw/element/types";
import { cardOf } from "../../kernel/cards";

// Use real drawing primitives in the export copy. Native embeddables would
// draw their private address as text and turn it into a link in SVG.
export function exportMaterials(
  elements: readonly NonDeletedExcalidrawElement[],
  renderEnvironment?: RenderEnvironment,
  target: "export" | "cover" = "export",
) {
  const result: NonDeletedExcalidrawElement[] = [];
  for (const el of elements) {
    const card = el.type === "embeddable" ? cardOf(el) : null;
    if (!card || el.type !== "embeddable") {
      result.push(el);
      continue;
    }
    const kind = card.kind === "html" ? "HTML" : card.kind === "text" ? "TXT" : "Markdown";
    const name = card.title === card.assetRef ? "" : card.title.trim().replace(/\s+/g, " ");
    const caption = name ? `${kind}  ·  ${name}` : kind;
    const fontFamily = FONT_FAMILY.Helvetica;
    const fontSize = Math.max(1, target === "cover"
      ? Math.min(el.width / 12, el.height / 5)
      : Math.min(el.width / 21, el.height / 6, 36));
    const font = getFontString({ fontFamily, fontSize });
    const lines = wrapText(caption, font, el.width * 0.88, renderEnvironment).split("\n");
    const text = lines.length > 3 ? [...lines.slice(0, 2), lines[2].slice(0, -1) + "…"] : lines;
    const label = newTextElement({
      x: el.x + el.width / 2,
      y: el.y + el.height / 2,
      angle: el.angle,
      fontFamily,
      fontSize,
      text: text.join("\n"),
      textAlign: "center",
      verticalAlign: "middle",
      opacity: el.opacity,
      strokeColor: "#414656",
      containerId: el.id,
      frameId: el.frameId,
      groupIds: el.groupIds,
      renderEnvironment,
    });
    result.push(
      {
        ...el,
        type: "rectangle",
        link: null,
        customData: undefined,
        roughness: 0,
        strokeColor: "#d7dae1",
        backgroundColor: "#f4f5f7",
        fillStyle: "solid",
        boundElements: [...(el.boundElements ?? []), { type: "text", id: label.id }],
      },
      label,
    );
  }
  return result.length === elements.length ? elements : result;
}
