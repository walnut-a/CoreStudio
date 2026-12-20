import { fireEvent, render } from "@testing-library/react";
import { expect, it, vi } from "vitest";
import { ProjectNavigation } from "./ProjectNavigation";

it("keeps home, project selection, closing and vertical reordering accessible", () => {
  const activate = vi.fn(),
    close = vi.fn(),
    reorder = vi.fn(),
    home = vi.fn(),
    collapse = vi.fn(),
    openSettings = vi.fn();
  const view = render(
    <ProjectNavigation
      tabs={[
        { projectPath: "/first", name: "项目一" },
        { projectPath: "/second", name: "项目二" },
      ]}
      activeProjectPath="/first"
      onCollapse={collapse}
      onShowHome={home}
      onActivateProject={activate}
      onCloseProject={close}
      onReorderProjects={reorder}
      onOpenSettings={openSettings}
    />,
  );
  expect(view.getByRole("tablist")).toHaveAttribute(
    "aria-orientation",
    "vertical",
  );
  expect(view.queryByRole("heading", { name: "打开的项目" })).toBeNull();
  expect(
    view.container.querySelector(".project-nav__cap"),
  ).not.toHaveTextContent("CoreStudio");
  expect(
    view.container.querySelector(".project-nav__actions"),
  ).toHaveTextContent("CoreStudio");
  const first = view.getByRole("tab", { name: "项目一" });
  expect(first).toHaveAttribute("aria-selected", "true");
  fireEvent.keyDown(first, { key: "ArrowDown", altKey: true });
  expect(reorder).toHaveBeenCalledWith(["/second", "/first"]);
  fireEvent.click(view.getByRole("tab", { name: "项目二" }));
  expect(activate).toHaveBeenCalledWith("/second");
  fireEvent.click(view.getByRole("button", { name: "关闭项目 项目二" }));
  expect(close).toHaveBeenCalledWith("/second");
  expect(view.queryByRole("button", { name: "新建项目" })).toBeNull();
  expect(view.queryByRole("button", { name: "打开项目" })).toBeNull();
  fireEvent.click(view.getByRole("button", { name: "项目首页" }));
  fireEvent.click(view.getByRole("button", { name: "收起项目导航" }));
  fireEvent.click(view.getByRole("button", { name: "设置" }));
  expect(home).toHaveBeenCalledOnce();
  expect(collapse).toHaveBeenCalledOnce();
  expect(openSettings).toHaveBeenCalledOnce();
});
