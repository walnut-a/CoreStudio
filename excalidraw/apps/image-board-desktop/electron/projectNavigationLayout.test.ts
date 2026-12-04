import { expect, it } from "vitest";
import {
  projectNavigationBounds,
  PROJECT_NAVIGATION_WIDTH,
} from "../src/shared/projectNavigationLayout";

it("uses the full window height and reserves only the expanded sidebar", () => {
  expect(projectNavigationBounds(1360, 800, false, false)).toEqual({
    x: PROJECT_NAVIGATION_WIDTH,
    y: 0,
    width: 1360 - PROJECT_NAVIGATION_WIDTH,
    height: 800,
  });
  for (const [collapsed, presenting] of [
    [true, false],
    [false, true],
    [true, true],
  ]) {
    expect(projectNavigationBounds(1360, 800, collapsed, presenting)).toEqual({
      x: 0,
      y: 0,
      width: 1360,
      height: 800,
    });
  }
});
