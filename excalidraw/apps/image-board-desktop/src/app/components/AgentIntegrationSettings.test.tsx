import { expect, it, vi } from "vitest";
import { fireEvent, render, waitFor } from "@testing-library/react";
import {
  AgentIntegrationSettings,
  type AgentIntegrationSettingsProps,
} from "./AgentIntegrationSettings";

const settings = (): AgentIntegrationSettingsProps => ({
  open: true,
  install: vi.fn(),
  copyText: vi.fn(async () => true),
  inspect: async () => ({
    state: "ready",
    canRemove: true,
    skillPath: "/test/SKILL.md",
    integrationVersion: "1",
    appVersion: "1",
    guideUrl: "",
    detectedAt: "",
    checks: [
      { id: "cli", status: "ready", executablePath: "/test/corestudio" },
    ],
  }),
});

it("separates local setup, project presence and live task status, hiding technical controls until expanded", async () => {
  const props = settings();
  const getBoardInstruction = vi.fn(async () => "连接画布\nboard-url");
  const view = render(<AgentIntegrationSettings {...props} />);
  await view.findByText("已安装");
  expect(view.getByText("请先打开项目")).toBeTruthy();
  expect(view.queryByRole("button", { name: "复制给 Agent" })).toBeNull();
  const details = view.getByText("高级设置").closest("details")!;
  expect(details.open).toBe(false);
  expect(details).toContainElement(view.getByText("环境检测"));
  expect(details).toContainElement(view.getByText("复制 MCP 配置"));
  expect(details).toContainElement(view.getByText("复制 Skill 路径"));
  expect(details).toContainElement(view.getByText("重新安装"));
  expect(details).not.toContainElement(view.getByText("Agent 权限"));
  view.rerender(
    <AgentIntegrationSettings
      {...props}
      getBoardInstruction={getBoardInstruction}
    />,
  );
  expect(view.getByText("当前项目暂无 Agent 连接")).toBeTruthy();
  expect(getBoardInstruction).not.toHaveBeenCalled();
  fireEvent.click(view.getByRole("button", { name: "复制给 Agent" }));
  await waitFor(() =>
    expect(props.copyText).toHaveBeenCalledWith("连接画布\nboard-url"),
  );
  view.rerender(
    <AgentIntegrationSettings
      {...props}
      getBoardInstruction={getBoardInstruction}
      connected
    />,
  );
  expect(view.getByText("已有 Agent 连接当前项目")).toBeTruthy();
});
it.each([
  ["install", "尚未安装", "安装 Agent 集成"],
  ["repair", "安装不完整", "修复 Agent 集成"],
  ["update", "有可用更新", "更新 Agent 集成"],
] as const)(
  "describes the %s state separately from its action",
  async (state, title, action) => {
    const props = settings();
    const view = render(
      <AgentIntegrationSettings
        {...props}
        inspect={async () => ({
          ...(await props.inspect()),
          state,
        })}
      />,
    );
    expect(await view.findByText(title)).toBeTruthy();
    expect(view.getByRole("button", { name: action })).toBeTruthy();
  },
);

it("never copies an unbound address or reports success if the project link is unavailable", async () => {
  const props = settings();
  const view = render(
    <AgentIntegrationSettings
      {...props}
      getBoardInstruction={async () => {
        throw new Error("当前画布不可用");
      }}
    />,
  );
  fireEvent.click(await view.findByRole("button", { name: "复制给 Agent" }));
  expect(await view.findByText("当前画布不可用")).toBeTruthy();
  expect(props.copyText).not.toHaveBeenCalled();
});
