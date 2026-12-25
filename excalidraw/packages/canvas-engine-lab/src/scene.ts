import {
  fit,
  layout,
  zoomAt,
  type Box,
  type Camera,
} from "../../../apps/image-board-desktop/src/html-lab/model";

export type Point = { x: number; y: number };

export class Scene {
  boxes: Box[];
  camera: Camera = { x: 0, y: 0, z: 1 };
  private previous?: { boxes: Box[]; camera: Camera; ids: number[] };

  constructor(count: number, width: number) {
    this.boxes = layout(count, width, Math.round((width * 740) / 1200));
  }
  point(x: number, y: number) {
    const v = this.camera;
    return { x: (x - v.x) / v.z, y: (y - v.y) / v.z };
  }
  zoom(factor: number, x: number, y: number) {
    this.camera = zoomAt(this.camera, this.camera.z * factor, x, y);
  }
  fit(w: number, h: number) {
    this.camera = fit(this.boxes, w, h);
  }
  resize(w: number, h: number) {
    if (!this.previous) return this.fit(w, h);
    this.previous.camera = fit(this.previous.boxes, w, h);
    this.camera = fit(
      this.previous.ids.map((i) => this.boxes[i]),
      w,
      h
    );
  }
  hits(a: Point, b: Point) {
    const ids: number[] = [];
    this.boxes.forEach((box, i) => {
      if (
        box.x < Math.max(a.x, b.x) &&
        box.y < Math.max(a.y, b.y) &&
        box.x + box.width > Math.min(a.x, b.x) &&
        box.y + box.height > Math.min(a.y, b.y)
      )
        ids.push(i);
    });
    return ids;
  }
  visible(w: number, h: number) {
    return this.hits(this.point(0, 0), this.point(w, h));
  }
  mover(ids: number[]) {
    const start = ids.map((i) => this.boxes[i]);
    const { z } = this.camera;
    return (dx: number, dy: number) => {
      ids.forEach((i, j) => {
        const b = start[j];
        this.boxes[i] = { ...b, x: b.x + dx / z, y: b.y + dy / z };
      });
    };
  }
  get comparing() {
    return !!this.previous;
  }
  compare(ids: number[], w: number, h: number) {
    if (ids.length !== 2 || this.previous) return;
    this.previous = { boxes: this.boxes, camera: this.camera, ids: [...ids] };
    const { width, height } = this.boxes[0];
    const bottom = Math.max(...this.boxes.map((b) => b.y + b.height));
    const pair = layout(2, width, height).map((b) => ({ ...b, y: b.y + bottom + width }));
    this.boxes = this.boxes.slice();
    ids.forEach((i, j) => (this.boxes[i] = pair[j]));
    this.camera = fit(pair, w, h);
  }
  restore() {
    if (!this.previous) return;
    this.boxes = this.previous.boxes;
    this.camera = this.previous.camera;
    this.previous = undefined;
  }
}
