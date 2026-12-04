import type { DragEvent as ReactDragEvent } from "react";
import { isHtmlFile } from "../shared/htmlPresentation";
import { documentKindForDrop } from "../shared/projectDocumentAsset";

// A mixed drop is split once, leaving native drawing and image imports to Excalidraw.
const forwarded = new WeakSet<Event>();
export function routeProjectFileDrop(
  event: ReactDragEvent<HTMLDivElement>,
  importCards: (
    files: File[],
    point: { clientX: number; clientY: number },
  ) => Promise<void>,
  report: (error: unknown) => void,
) {
  if (forwarded.has(event.nativeEvent)) return;
  const files = Array.from(event.dataTransfer.files);
  const custom = (file: File) =>
    isHtmlFile(file.name) || documentKindForDrop(file.name) !== null;
  if (!files.some(custom)) return;
  event.preventDefault();
  event.stopPropagation();
  const win = event.currentTarget.ownerDocument.defaultView!,
    target = event.target;
  const point = { clientX: event.clientX, clientY: event.clientY },
    shiftKey = event.shiftKey;
  void (async () => {
    const cards: File[] = [],
      native: File[] = [];
    for (const file of files) {
      // Native scene/library JSON exports carry the type in their header.
      const scene =
        /\.json$/i.test(file.name) &&
        /"type"\s*:\s*"excalidraw(?:lib)?"\s*[,}]/.test(
          await file.slice(0, 65536).text(),
        );
      (custom(file) && !scene ? cards : native).push(file);
    }
    // Finish inserting cards before Excalidraw starts replacing its image placeholders.
    if (cards.length) await importCards(cards, point);
    if (native.length && target instanceof win.Node && target.isConnected) {
      const transfer = new win.DataTransfer();
      native.forEach((file) => transfer.items.add(file));
      const drop = new win.DragEvent("drop", {
        bubbles: true,
        cancelable: true,
        dataTransfer: transfer,
        ...point,
        shiftKey,
      });
      forwarded.add(drop);
      target.dispatchEvent(drop);
    }
  })().catch(report);
}
