export const PROJECT_NAVIGATION_WIDTH = 224;

export function projectNavigationBounds(
  width: number,
  height: number,
  collapsed: boolean,
  presenting: boolean,
) {
  const x =
    collapsed || presenting ? 0 : Math.min(width, PROJECT_NAVIGATION_WIDTH);
  return { x, y: 0, width: width - x, height };
}
