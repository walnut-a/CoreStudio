/**
 * When the desktop shell's left project navigation (220px) is expanded, opening
 * both the left Inspector dock and the right Assets/Generate dock simultaneously
 * leaves too little canvas width on laptops (< ~1600px window width, i.e.
 * < 1380px project view width). Auto-collapsing the project navigation reclaims
 * 220px immediately; closing either dock restores it if it was auto-collapsed.
 */
export const DUAL_DOCK_AUTO_COLLAPSE_PROJECT_VIEW_MAX_WIDTH = 1380;

export interface DualDockAutoCollapseInput {
  isDesktopProjectRenderer: boolean;
  browsing: boolean;
  prevDualDocksOpen: boolean;
  dualDocksOpen: boolean;
  navigationCollapsed: boolean;
  viewportWidth: number;
}

export const shouldAutoCollapseNavigationForDualDocks = ({
  isDesktopProjectRenderer,
  browsing,
  prevDualDocksOpen,
  dualDocksOpen,
  navigationCollapsed,
  viewportWidth,
}: DualDockAutoCollapseInput): boolean =>
  isDesktopProjectRenderer &&
  !browsing &&
  !prevDualDocksOpen &&
  dualDocksOpen &&
  !navigationCollapsed &&
  viewportWidth < DUAL_DOCK_AUTO_COLLAPSE_PROJECT_VIEW_MAX_WIDTH;

export interface DualDockRestoreNavigationInput {
  isDesktopProjectRenderer: boolean;
  autoCollapsedByDualDocks: boolean;
  prevDualDocksOpen: boolean;
  dualDocksOpen: boolean;
  navigationCollapsed: boolean;
}

export const shouldRestoreAutoCollapsedNavigation = ({
  isDesktopProjectRenderer,
  autoCollapsedByDualDocks,
  prevDualDocksOpen,
  dualDocksOpen,
  navigationCollapsed,
}: DualDockRestoreNavigationInput): boolean =>
  isDesktopProjectRenderer &&
  autoCollapsedByDualDocks &&
  prevDualDocksOpen &&
  !dualDocksOpen &&
  navigationCollapsed;
