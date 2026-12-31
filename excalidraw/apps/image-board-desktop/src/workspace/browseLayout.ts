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

/** Justify rows in source order; narrow panes need space for side-by-side references. */
export function buildBrowseLayout(
  aspectRatios: readonly number[],
  availableWidth: number,
  density = 1,
  immersive = false,
): BrowseLayout {
  const width = Math.max(1, availableWidth);
  const targetHeight = immersive
    ? Math.min(460, Math.max(208, width * 0.3)) * density
    : Math.min(208, Math.max(126, width * 0.38)) * Math.max(0.55, Math.min(2, density));
  const maxHeight = targetHeight * 1.25;
  const gap = immersive ? 24 : width < 560 ? 8 : 12;
  const ratios = aspectRatios.map((r) =>
    Number.isFinite(r) && r > 0 ? immersive ? r : Math.max(0.35, Math.min(3.5, r)) : 1,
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
      const nextHeight = (width - gap * (count - 1)) / nextSum;
      if (end > start && nextHeight <= 0) break;
      if (end > start && nextHeight < targetHeight) {
        const previousHeight = (width - gap * (count - 2)) / sum;
        if (
          (immersive || previousHeight <= maxHeight) &&
          Math.abs(previousHeight - targetHeight) <
          Math.abs(nextHeight - targetHeight)
        ) {
          break;
        }
      }
      sum = nextSum;
      end += 1;
      if (nextHeight <= targetHeight || count >= 12) break;
    }
    const fittedHeight = (width - gap * (end - start - 1)) / sum;
    // Only cap a lone trailing image. A complete final row should align
    // with the right edge of the rows above it.
    const loneTail = end === ratios.length && end - start === 1;
    const height = Math.min(fittedHeight, loneTail || (immersive && end === ratios.length) ? targetHeight : maxHeight);
    let left = 0;
    for (let index = start; index < end; index += 1) {
      const tileWidth = ratios[index]! * height;
      tiles.push({ left, top, width: tileWidth, height });
      left += tileWidth + gap;
    }
    rows.push({ start, end, top, height });
    top += height + gap;
    start = end;
  }
  return { tiles, rows, totalHeight: Math.max(0, top - gap) };
}

// Shared by the virtualized wall, material grid and list. Bound requests on large displays.
export const browseOverscan = (height: number) => Math.min(960, Math.max(480, height * 0.8));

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
  // Give both scroll directions most of a viewport of lead time for fetching and decoding.
  const ahead = browseOverscan(height);
  let low = 0;
  let high = rows.length;
  while (low < high) {
    const middle = Math.floor((low + high) / 2);
    if (rows[middle]!.top + rows[middle]!.height < top - ahead) low = middle + 1;
    else high = middle;
  }
  const first = Math.min(low, rows.length - 1);
  let last = Math.min(low, rows.length - 1);
  while (last < rows.length - 1 && rows[last]!.top + rows[last]!.height < top + height + ahead) last += 1;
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
