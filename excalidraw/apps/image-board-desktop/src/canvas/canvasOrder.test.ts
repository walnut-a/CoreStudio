import { expect, it } from "vitest";
import { validateFractionalIndices } from "@excalidraw/element";
import type { ExcalidrawElement } from "@excalidraw/element/types";
import { baseElement, htmlCard } from "../../kernel/cards";
import { canvasOrder } from "./canvasOrder";

it("orders raw deliveries before the editor validates them, without changing the source revisions", () => {
  const el = htmlCard({ name: "A", assetRef: "a.html", sha256: "a", size: 10 });
  const input = [{ ...el, index: "a0" }, baseElement("frame", 0, 0, 100, 100),
    { ...el, id: "B" }, { ...el, id: "C", index: "a1" }] as unknown as ExcalidrawElement[];
  const original = JSON.stringify(input);
  const ordered = canvasOrder(input);
  validateFractionalIndices(ordered, { shouldThrow: true, includeBoundTextValidation: true });
  expect(ordered.map(el => el.id)).toEqual(input.map(el => el.id));
  expect(ordered[0]).toBe(input[0]);
  expect(JSON.stringify(input)).toEqual(original);
});
