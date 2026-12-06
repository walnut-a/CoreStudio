import { expect, it } from "vitest";
import { placeGeneratedImages } from "./imagePlacement";

it("stacks another HTML snapshot below the first when the scaled image has an odd height", () => {
  const card = { x: 65, y: 95, width: 640, height: 400 };
  const options = {
    images: [{ width: 1268, height: 708 }],
    anchorBounds: card,
    viewportCenter: { x: 735, y: 438 },
    viewportSize: { width: 1470, height: 877 },
    zoomValue: 1,
  };
  const [first] = placeGeneratedImages({ ...options, occupiedBounds: [card] });
  expect(first).toEqual({ x: 769, y: 117, width: 640, height: 357 });
  const [second] = placeGeneratedImages({
    ...options,
    occupiedBounds: [card, first],
  });
  expect(second.x).toBe(first.x);
  expect(second.y).toBe(first.y + first.height + 32);
});
