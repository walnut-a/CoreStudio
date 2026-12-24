import React from "react";
import { act, fireEvent, render, renderHook } from "@testing-library/react";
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

it("侧栏区分投递、任务和两类未读，失败优先，悬停显示完整摘要", () => {
  const props = {
    activeProjectPath: "/b",
    onActivateProject: vi.fn(),
    onCollapse: vi.fn(),
    onShowHome: vi.fn(),
    onCloseProject: vi.fn(),
  };
  const tab = {
    projectPath: "/a",
    name: "方案",
    activity: { agent: 0, generating: 0, delivered: 3, completed: 0, failed: 0 },
  };
  const renderTab = (change = {}) => (
    <ProjectNavigation {...props} tabs={[{ ...tab, activity: { ...tab.activity, ...change } }]} />
  );
  const ui = render(renderTab());
  const mark = () => ui.container.querySelector(".project-nav__activity")?.getAttribute("data-state");
  const button = ui.getByRole("tab", { name: "方案" });
  expect(mark()).toBe("delivered");
  expect(button.getAttribute("aria-description")).toContain("收到 3 个新产物");
  ui.rerender(renderTab({ completed: 2 }));
  expect(mark()).toBe("delivered");
  ui.rerender(renderTab({ delivered: 0, completed: 2 }));
  expect(mark()).toBe("completed");
  ui.rerender(renderTab({ generating: 1 }));
  expect(mark()).toBe("generating");
  ui.rerender(renderTab({ agent: 1, generating: 1 }));
  expect(mark()).toBe("agent");
  expect(button.getAttribute("aria-description")).toContain("Agent");
  fireEvent.mouseEnter(button);
  expect(ui.getByRole("tooltip").textContent).toContain("Agent");
  ui.rerender(renderTab({ failed: 1, agent: 1, generating: 2, completed: 2 }));
  expect(mark()).toBe("failed");
  const summary = ui.getByRole("tooltip").textContent;
  for (const part of ["失败", "Agent", "2 个任务进行中", "收到 3 个新产物", "2 个任务已完成"]) {
    expect(summary).toContain(part);
  }
  fireEvent.keyDown(button, { key: "Escape" });
  expect(ui.queryByRole("tooltip")).toBeNull();
  fireEvent.focus(button);
  expect(ui.getByRole("tooltip")).toBeTruthy();
  fireEvent.blur(button);
  expect(ui.queryByRole("tooltip")).toBeNull();
  ui.rerender(renderTab({ delivered: 0 }));
  expect(mark()).toBeUndefined();
  ui.getByRole("button", { name: "关闭项目 方案" }).click();
  expect(props.onCloseProject).toHaveBeenCalledWith("/a");
  ui.unmount();
});
