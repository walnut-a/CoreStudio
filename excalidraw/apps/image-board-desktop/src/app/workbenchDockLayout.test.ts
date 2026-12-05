import { describe, expect, it } from "vitest";

import {
  DUAL_DOCK_AUTO_COLLAPSE_PROJECT_VIEW_MAX_WIDTH,
  shouldAutoCollapseNavigationForDualDocks,
  shouldRestoreAutoCollapsedNavigation,
} from "./workbenchDockLayout";

describe("workbenchDockLayout", () => {
  it("auto-collapses project navigation when opening both docks on narrower screens", () => {
    expect(
      shouldAutoCollapseNavigationForDualDocks({
        isDesktopProjectRenderer: true,
        browsing: false,
        prevDualDocksOpen: false,
        dualDocksOpen: true,
        navigationCollapsed: false,
        viewportWidth: 1220,
      }),
    ).toBe(true);
  });

  it("keeps project navigation open on wide monitors with plenty of canvas width", () => {
    expect(
      shouldAutoCollapseNavigationForDualDocks({
        isDesktopProjectRenderer: true,
        browsing: false,
        prevDualDocksOpen: false,
        dualDocksOpen: true,
        navigationCollapsed: false,
        viewportWidth: DUAL_DOCK_AUTO_COLLAPSE_PROJECT_VIEW_MAX_WIDTH,
      }),
    ).toBe(false);
  });

  it("does not re-collapse if dual docks were already open or nav was already collapsed", () => {
    expect(
      shouldAutoCollapseNavigationForDualDocks({
        isDesktopProjectRenderer: true,
        browsing: false,
        prevDualDocksOpen: true,
        dualDocksOpen: true,
        navigationCollapsed: false,
        viewportWidth: 1220,
      }),
    ).toBe(false);

    expect(
      shouldAutoCollapseNavigationForDualDocks({
        isDesktopProjectRenderer: true,
        browsing: false,
        prevDualDocksOpen: false,
        dualDocksOpen: true,
        navigationCollapsed: true,
        viewportWidth: 1220,
      }),
    ).toBe(false);
  });

  it("does not auto-collapse outside desktop project canvas mode", () => {
    expect(
      shouldAutoCollapseNavigationForDualDocks({
        isDesktopProjectRenderer: false,
        browsing: false,
        prevDualDocksOpen: false,
        dualDocksOpen: true,
        navigationCollapsed: false,
        viewportWidth: 1220,
      }),
    ).toBe(false);

    expect(
      shouldAutoCollapseNavigationForDualDocks({
        isDesktopProjectRenderer: true,
        browsing: true,
        prevDualDocksOpen: false,
        dualDocksOpen: true,
        navigationCollapsed: false,
        viewportWidth: 1220,
      }),
    ).toBe(false);
  });

  it("restores navigation when closing one dock only if it was auto-collapsed", () => {
    expect(
      shouldRestoreAutoCollapsedNavigation({
        isDesktopProjectRenderer: true,
        autoCollapsedByDualDocks: true,
        prevDualDocksOpen: true,
        dualDocksOpen: false,
        navigationCollapsed: true,
      }),
    ).toBe(true);

    expect(
      shouldRestoreAutoCollapsedNavigation({
        isDesktopProjectRenderer: true,
        autoCollapsedByDualDocks: false,
        prevDualDocksOpen: true,
        dualDocksOpen: false,
        navigationCollapsed: true,
      }),
    ).toBe(false);

    expect(
      shouldRestoreAutoCollapsedNavigation({
        isDesktopProjectRenderer: true,
        autoCollapsedByDualDocks: true,
        prevDualDocksOpen: true,
        dualDocksOpen: false,
        navigationCollapsed: false,
      }),
    ).toBe(false);
  });
});
