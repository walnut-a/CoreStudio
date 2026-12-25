import { describe, expect, it } from "vitest";
import { Scene } from "./scene";

describe("canvas in world coordinates", () => {
  it("keeps the point under the cursor stable when zooming", () => {
    const scene = new Scene(4, 1200);
    scene.fit(1440, 792);
    const point = scene.point(640, 360);
    scene.zoom(2, 640, 360);
    expect(scene.point(640, 360).x).toBeCloseTo(point.x);
    expect(scene.point(640, 360).y).toBeCloseTo(point.y);
  });
  it("selects intersecting frames in either direction and ignores gaps", () => {
    const scene = new Scene(4, 1200);
    const second = scene.boxes[1].x;
    expect(scene.hits({ x: second + 30, y: 150 }, { x: 1100, y: -10 })).toEqual([0, 1]);
    expect(scene.hits({ x: 1200, y: 0 }, { x: second, y: 40 })).toEqual([]);
  });
  it("moves a selection relative to the drag start, without accumulating errors", () => {
    const scene = new Scene(4, 1200);
    scene.fit(1100, 710);
    const initial = scene.boxes.map((b) => ({ ...b }));
    const move = scene.mover([0, 2]);
    move(1, 2);
    move(84, -30);
    for (const i of [0, 2]) {
      expect(scene.boxes[i].x).toBeCloseTo(initial[i].x + 84 / scene.camera.z);
      expect(scene.boxes[i].y).toBeCloseTo(initial[i].y - 30 / scene.camera.z);
    }
    expect(scene.boxes[1]).toEqual(initial[1]);
    move(0, 0);
    expect(scene.boxes).toEqual(initial);
  });
  it("compares in selection order without losing manual positions", () => {
    const scene = new Scene(12, 1200);
    scene.mover([5])(0, 55);
    const original = scene.boxes.map((b) => ({ ...b }));
    scene.fit(1440, 792);
    const before = scene.camera;
    scene.compare([5, 1], 1440, 792);
    expect(scene.boxes[5].x).toBeLessThan(scene.boxes[1].x);
    expect(scene.boxes[5].y).toBe(scene.boxes[1].y);
    expect(scene.visible(1440, 792)).toEqual([1, 5]);
    scene.restore();
    expect(scene.boxes).toEqual(original);
    expect(scene.camera).toEqual(before);
  });
});

it("keeps the compared pair framed on window resize and fits the restored scene", () => {
  const scene = new Scene(12, 1200);
  scene.fit(1440, 792);
  scene.compare([7, 3], 1440, 792);
  scene.resize(880, 620);
  expect(scene.visible(880, 620)).toEqual([3, 7]);
  scene.restore();
  expect(scene.visible(880, 620)).toHaveLength(12);
});
