type Camera = { scrollX: number; scrollY: number; zoom: { value: number } };
type View = Camera & { width: number; height: number };
type Box = { id: string; x: number; y: number; width: number; height: number };
type Entry = {
  before: Camera;
  after?: Camera;
  original: Box[];
  placed: Box[];
  cx: number;
  cy: number;
};

const camera = ({ scrollX, scrollY, zoom }: Camera) => ({ scrollX, scrollY, zoom });
const bounds = ({ id, x, y, width, height }: Box) => ({ id, x, y, width, height });
const centered = (entry: Entry, view: View) =>
  Math.abs((entry.cx + view.scrollX) * view.zoom.value - view.width / 2) <= 1 &&
  Math.abs((entry.cy + view.scrollY) * view.zoom.value - view.height / 2) <= 1;
const sameView = (a: Camera, b: Camera) =>
  a.zoom.value === b.zoom.value && Math.abs(a.scrollX - b.scrollX) < 1 && Math.abs(a.scrollY - b.scrollY) < 1;

// Keep only geometry for automatic jumps. The native editor owns all edits and history.
export class PlacementViews {
  private trail: Entry[] = [];
  private cursor = 0;

  remember(items: readonly Box[], view: Camera, original: readonly Box[] = []) {
    this.trail.length = this.cursor;
    this.trail.push({
      before: camera(view),
      original: original.map(bounds),
      placed: items.map(bounds),
      cx: (Math.min(...items.map((i) => i.x)) + Math.max(...items.map((i) => i.x + i.width))) / 2,
      cy: (Math.min(...items.map((i) => i.y)) + Math.max(...items.map((i) => i.y + i.height))) / 2,
    });
    if (this.trail.length > 64) this.trail.shift();
    this.cursor = this.trail.length;
  }

  observe(view: View) {
    const last = this.trail[this.cursor - 1];
    if (last && !last.after && centered(last, view)) last.after = camera(view);
  }

  restore(elements: readonly (Box & { isDeleted?: boolean })[], view: View) {
    if (!this.trail.length) return;
    const live = new Map(elements.filter((el) => !el.isDeleted).map((el) => [el.id, el]));
    const matches = (item: Box) => {
      const el = live.get(item.id);
      return el && el.x === item.x && el.y === item.y && el.width === item.width && el.height === item.height;
    };
    const last = this.trail[this.cursor - 1];
    if (
      last &&
      (last.original.length ? last.original.every(matches) : last.placed.every((el) => !live.has(el.id)))
    ) {
      this.cursor--;
      if (last.after ? sameView(last.after, view) : centered(last, view)) {
        last.after = camera(view);
        return last.before;
      }
      return;
    }
    const next = this.trail[this.cursor];
    if (next && next.placed.every(matches)) {
      this.cursor++;
      if (sameView(next.before, view)) return next.after;
    }
  }
}
