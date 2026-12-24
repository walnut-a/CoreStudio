import React from "react";
import { act, render, renderHook } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { useProjectLoading } from "../client/useProjectLoading";
import { WelcomePane } from "./WelcomePane";
import { ProjectNavigation } from "./ProjectNavigation";

const advance = (ms: number) => act(() => { vi.advanceTimersByTime(ms); });

describe("project navigation feedback", () => {
  afterEach(() => { vi.useRealTimers(); });

  it("blocks immediately without flashing on fast opens", () => {
    vi.useFakeTimers();
    const { result } = renderHook(useProjectLoading);
    act(() => result.current.setPending({ source: "open" }));
    expect(result.current.loadingProject).toBe(true);
    advance(199);
    expect(result.current.projectFeedback).toBeNull();
    act(() => result.current.setPending(null));
    advance(400);
    expect(result.current.projectFeedback).toBeNull();
    expect(result.current.loadingProject).toBe(false);
  });

  it("restarts the delay when the source changes, even for the same path", () => {
    vi.useFakeTimers();
    const { result } = renderHook(useProjectLoading);
    act(() => result.current.setPending({ source: "recent", path: "/a" }));
    advance(200);
    expect(result.current.projectFeedback?.source).toBe("recent");
    act(() => result.current.setPending({ source: "sidebar", path: "/a" }));
    expect(result.current.projectFeedback).toBeNull();
    advance(200);
    expect(result.current.projectFeedback?.source).toBe("sidebar");
    act(() => result.current.setPending(null));
    expect(result.current.projectFeedback).toBeNull();
  });

  it("首页只保留打开项目和新建项目", () => {
    const { container } = render(
      <WelcomePane loading={false} onCreateProject={vi.fn()} onOpenProject={vi.fn()} />,
    );
    const actions = container.querySelectorAll(".welcome-quick-actions button");
    expect(Array.from(actions, button => button.textContent)).toEqual(["打开项目", "新建项目"]);
  });

  it("marks only the target control busy", () => {
    const projects = ["a", "b"].map(name => ({ name, projectPath: `/${name}`, lastOpenedAt: "" }));
    const home = { loading: true, recentProjects: projects, onCreateProject: vi.fn(), onOpenProject: vi.fn() };
    const view = render(<WelcomePane {...home} loadingPath="/b" />);
    const busy = () => view.container.querySelectorAll('[aria-busy="true"]');
    expect(busy()).toHaveLength(1);
    expect(busy()[0]?.querySelector('.welcome-pane__recent-name')?.textContent).toBe('b');
    view.rerender(<WelcomePane {...home} creating />);
    expect(busy()).toHaveLength(1);
    expect(busy()[0]?.querySelector('.project-spinner')).toBeTruthy();
    view.rerender(<ProjectNavigation tabs={projects} activeProjectPath="/a" loadingPath="/b"
      onActivateProject={vi.fn()} onCollapse={vi.fn()} onShowHome={vi.fn()} onCloseProject={vi.fn()} />);
    expect(busy()).toHaveLength(1);
    expect(busy()[0]?.getAttribute('aria-selected')).toBe('false');
    expect(busy()[0]?.querySelector('.project-spinner')).toBeTruthy();
  });
});
