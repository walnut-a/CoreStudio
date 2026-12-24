import { expect, it } from "vitest";
import { getImageSourceRect } from "@excalidraw/element/renderElement";

it("scales a thumbnail crop to the decoded pixels without changing the live element", () => {
  const crop = {
    x: 160,
    y: 0,
    width: 160,
    height: 200,
    naturalWidth: 320,
    naturalHeight: 200,
  };
  expect(getImageSourceRect(crop, 3200, 2000)).toEqual({
    x: 1600,
    y: 0,
    width: 1600,
    height: 2000,
  });
  expect(getImageSourceRect(crop, 320, 200)).toMatchObject({
    x: 160,
    width: 160,
  });
  expect(getImageSourceRect(null, 321, 211)).toEqual({
    x: 0,
    y: 0,
    width: 321,
    height: 211,
  });
});
