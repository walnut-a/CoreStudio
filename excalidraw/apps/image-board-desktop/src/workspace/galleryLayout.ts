export const GAP = 42;

export function arrangeGalleryFiles<T>(
  files: readonly T[],
  measure: (file: T) => number[],
  pad = 0,
) {
  const columns = Math.max(1, Math.ceil(Math.sqrt(files.length)));
  let x = pad,
    y = pad,
    h = 0,
    maxX = 0;
  const items = files.map((file, i) => {
    if (i && i % columns === 0) {
      y += h + GAP;
      x = pad;
      h = 0;
    }
    const [width, height] = measure(file);
    const item = { file, x, y, width, height };
    maxX = Math.max(maxX, x + width);
    x += width + GAP;
    h = Math.max(h, height);
    return item;
  });
  return {
    items,
    width: items.length ? maxX + pad : 240,
    height: items.length ? y + h + pad : 120,
    x: 0,
    y: 0,
  };
}
