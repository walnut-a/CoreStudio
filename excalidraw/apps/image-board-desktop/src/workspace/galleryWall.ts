import type { GallerySection, GalleryImage } from "../../kernel/gallery";
import { buildBrowseLayout, getBrowseWindow, type BrowseLayout } from "./browseLayout";

export const wallZoom = { min: 30, max: 200, step: 5, initial: 75 };

export type GalleryPosition = { key?: string; offset?: number; fraction?: number };

// One coordinate system lets the wall move focus and preserve an anchor across board boundaries.
export function layoutGallery(
  boards: GallerySection[],
  width: number,
  grouped: boolean,
  zoom = wallZoom.initial,
) {
  const tiles: BrowseLayout["tiles"] = [];
  const rows: BrowseLayout["rows"] = [];
  const headings: { board: GallerySection; top: number }[] = [];
  const images: GalleryImage[] = [];
  const byKey = new Map<string, number>();
  let top = grouped ? 0 : 20;
  for (const board of boards) {
    if (grouped) {
      if (headings.length) top += 24;
      headings.push({ board, top });
      top += 52;
    }
    const layout = buildBrowseLayout(
      board.images.map((image) => image.ratio),
      width,
      zoom / 100,
      true,
    );
    const start = images.length;
    for (const row of layout.rows)
      rows.push({ ...row, top: top + row.top, start: start + row.start, end: start + row.end });
    board.images.forEach((image, i) => {
      byKey.set(image.key, images.length);
      images.push(image);
      const tile = layout.tiles[i];
      tiles.push({ ...tile, top: tile.top + top });
    });
    top += layout.totalHeight;
  }
  return { tiles, rows, images, headings, byKey, totalHeight: top };
}

type Wall = ReturnType<typeof layoutGallery>;

export function galleryAnchor(layout: Wall, top: number, preferred?: string): GalleryPosition {
  const index = preferred && layout.byKey.get(preferred);
  const row = layout.rows.find((r) => r.top + r.height > top);
  const i = typeof index === "number" ? index : row?.start;
  return i == null ? {} : { key: layout.images[i].key, offset: layout.tiles[i].top - top };
}

export function restoreGalleryTop(layout: Wall, position: GalleryPosition) {
  const i = position.key ? layout.byKey.get(position.key) : undefined;
  if (i == null) return 0;
  const tile = layout.tiles[i];
  const offset = (position.offset ?? 0) - (position.fraction ?? 0) * tile.height;
  return Math.max(0, tile.top - Math.max(offset, 1 - tile.height));
}

export function visibleTiles(layout: Wall, top: number, height: number, pin: number) {
  const { start, end } = getBrowseWindow(layout, height, top);
  const result = Array.from({ length: end - start }, (_, i) => start + i);
  if (pin >= 0 && (pin < start || pin >= end)) result.push(pin);
  return result;
}
