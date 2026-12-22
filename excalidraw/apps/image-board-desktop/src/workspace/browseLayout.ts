export interface BrowseTile {
  left: number;
  top: number;
  width: number;
  height: number;
}

export interface BrowseRow {
  start: number;
  end: number;
  top: number;
  height: number;
}

export interface BrowseLayout {
  tiles: BrowseTile[];
  rows: BrowseRow[];
  totalHeight: number;
}

const ROW_TARGET_HEIGHT = 208;
const ROW_MAX_HEIGHT = 260;
const ROW_GAP = 24;

/**
 * Authentic v1 justified horizontal photo wall layout:
 * preserves source order and exact aspect ratios, packing rows cleanly to
 * the container width around ROW_TARGET_HEIGHT (208px, capped at 260px).
 */
export function buildBrowseLayout(
  aspectRatios: readonly number[],
  availableWidth: number,
): BrowseLayout {
  const width = Math.max(1, availableWidth);
  const ratios = aspectRatios.map((r) =>
    Number.isFinite(r) && r > 0 ? Math.max(0.35, Math.min(3.5, r)) : 1,
  );
  const tiles: BrowseTile[] = [];
  const rows: BrowseRow[] = [];
  let top = 0;
  let start = 0;
  while (start < ratios.length) {
    let end = start;
    let sum = 0;
    while (end < ratios.length) {
      const nextSum = sum + ratios[end]!;
      const count = end - start + 1;
      const nextHeight = (width - ROW_GAP * (count - 1)) / nextSum;
      if (end > start && nextHeight <= 0) break;
      if (end > start && nextHeight < ROW_TARGET_HEIGHT) {
        const previousHeight = Math.min(
          ROW_MAX_HEIGHT,
          (width - ROW_GAP * (count - 2)) / sum,
        );
        if (
          Math.abs(previousHeight - ROW_TARGET_HEIGHT) <
          Math.abs(nextHeight - ROW_TARGET_HEIGHT)
        ) {
          break;
        }
      }
      sum = nextSum;
      end += 1;
      if (nextHeight <= ROW_TARGET_HEIGHT || count >= 12) break;
    }
    const fittedHeight = (width - ROW_GAP * (end - start - 1)) / sum;
    const height = Math.min(
      fittedHeight,
      end === ratios.length ? ROW_TARGET_HEIGHT : ROW_MAX_HEIGHT,
    );
    let left = 0;
    for (let index = start; index < end; index += 1) {
      const tileWidth = ratios[index]! * height;
      tiles.push({ left, top, width: tileWidth, height });
      left += tileWidth + ROW_GAP;
    }
    rows.push({ start, end, top, height });
    top += height + ROW_GAP;
    start = end;
  }
  return { tiles, rows, totalHeight: Math.max(0, top - ROW_GAP) };
}

export function getBrowseWindow(
  layout: BrowseLayout,
  height: number,
  scrollTop: number,
): { start: number; end: number } {
  const { rows } = layout;
  if (!rows.length) return { start: 0, end: 0 };
  const top = Math.min(
    Math.max(0, scrollTop),
    Math.max(0, layout.totalHeight - height),
  );
  let low = 0;
  let high = rows.length;
  while (low < high) {
    const middle = Math.floor((low + high) / 2);
    if (rows[middle]!.top + rows[middle]!.height < top) low = middle + 1;
    else high = middle;
  }
  const first = Math.max(0, low - 1);
  let last = Math.min(low, rows.length - 1);
  while (last < rows.length - 1 && rows[last]!.top < top + height) last += 1;
  return { start: rows[first]!.start, end: rows[last]!.end };
}

export function adjacentTile(
  layout: BrowseLayout,
  index: number,
  key: string,
): number {
  const { tiles, rows } = layout;
  if (!tiles.length) return -1;
  if (index < 0 || key === "Home") return 0;
  if (key === "End") return tiles.length - 1;
  if (key === "ArrowLeft") return Math.max(0, index - 1);
  if (key === "ArrowRight") return Math.min(tiles.length - 1, index + 1);
  const position = rows.findIndex(
    (row) => index >= row.start && index < row.end,
  );
  const next = rows[position + (key === "ArrowUp" ? -1 : 1)];
  if (!next) return index;
  const center = (i: number) => tiles[i]!.left + tiles[i]!.width / 2;
  const x = center(index);
  let target = next.start;
  for (let i = target + 1; i < next.end; i += 1) {
    if (Math.abs(center(i) - x) < Math.abs(center(target) - x)) target = i;
  }
  return target;
}
