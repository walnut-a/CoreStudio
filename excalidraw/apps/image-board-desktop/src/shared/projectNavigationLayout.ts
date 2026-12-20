export const PROJECT_NAVIGATION_WIDTH = 216;
export const navigationWidth = (width: number) =>
  width <= 1020 ? 176 : PROJECT_NAVIGATION_WIDTH;

export function projectNavigationBounds(
  width: number,
  height: number,
  collapsed: boolean,
  presenting: boolean,
) {
  const x =
    collapsed || presenting ? 0 : Math.min(width, navigationWidth(width));
  return { x, y: 0, width: width - x, height };
}

// Settings use the window, including the navigation area, without changing
// the user's preference or the next bounds requested by the shell.
export function projectLayerBounds(
  bounds: ReturnType<typeof projectNavigationBounds>,
  settingsOpen: boolean,
) {
  return settingsOpen && bounds.x > 0
    ? { ...bounds, x: 0, width: bounds.width + bounds.x }
    : bounds;
}
