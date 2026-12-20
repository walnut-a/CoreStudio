import { expect, it } from "vitest";
import {
  projectNavigationBounds,
  projectLayerBounds,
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

it("reserves the same navigation width as the shell at both breakpoints", () => {
  expect(projectNavigationBounds(1438, 900, false, false).x).toBe(216);
  expect(projectNavigationBounds(1020, 800, false, false).x).toBe(176);
  expect(projectNavigationBounds(1021, 800, false, false).x).toBe(216);
});

it("covers navigation only while settings are open, including during a resize", () => {
  for (const width of [1438, 990]) {
    const pane = projectNavigationBounds(width, 864, false, false);
    const full = { x: 0, y: 0, width, height: 864 };
    expect(projectLayerBounds(pane, true)).toEqual(full);
    expect(projectLayerBounds(full, true)).toEqual(full);
    expect(projectLayerBounds(pane, false)).toEqual(pane);
    expect(pane.x).toBe(width === 1438 ? 216 : 176);
  }
});
