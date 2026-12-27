import React from "react";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { expect, it, vi } from "vitest";
import { ApplicationSettingsDialog, type ApplicationSettingsDialogProps } from "./ApplicationSettingsDialog";
import { DESKTOP_LANG_CODE, setActiveDesktopLocale } from "./copy";

function settings(props: Partial<ApplicationSettingsDialogProps> = {}) {
  return <ApplicationSettingsDialog
    themePreference="system" onThemePreferenceChange={vi.fn()}
    trackpadZoomSpeed="standard" onTrackpadZoomSpeedChange={vi.fn()}
    onInputDeviceModeChange={vi.fn()} providerConfig={null}
    onSaveProvider={vi.fn()} onDeleteProvider={vi.fn()}
    kernelBaseUrl="http://localhost" linked={{ roots: [], files: [] }}
    onLinkDirectory={vi.fn()} onUnlinkDirectory={vi.fn()} onRefreshLinked={vi.fn()}
    onCopyText={vi.fn()} appVersion="1" buildId="test" onClose={vi.fn()} {...props} />;
}

it("设置打开后 Tab 双向循环，关闭后回到入口，输入法不触发关闭", () => {
  const close = vi.fn();
  const view = render(<button>入口</button>);
  const trigger = screen.getByText("入口");
  trigger.focus();
  view.rerender(<><button>入口</button>{settings({ onClose: close })}</>);
  const dialog = screen.getByRole("dialog");
  const first = within(dialog).getByRole("button", { name: "关闭" });
  const last = within(dialog).getAllByRole("combobox").at(-1)!;
  expect(dialog.contains(document.activeElement)).toBe(true);
  first.focus();
  fireEvent.keyDown(first, { key: "Tab", shiftKey: true });
  expect(document.activeElement).toBe(last);
  fireEvent.keyDown(last, { key: "Tab" });
  expect(document.activeElement).toBe(first);
  fireEvent.keyDown(first, { key: "Escape", isComposing: true });
  expect(close).not.toHaveBeenCalled();
  fireEvent.keyDown(first, { key: "Escape" });
  expect(close).toHaveBeenCalledTimes(1);
  view.rerender(<button>入口</button>);
  expect(document.activeElement).toBe(trigger);
});

it("设置里输入目录路径时 Escape 先取消输入", () => {
  const close = vi.fn();
  render(settings({ activeProjectName: "例子", initialTab: "linked", onClose: close }));
  fireEvent.click(screen.getByRole("button", { name: "通过路径添加" }));
  fireEvent.keyDown(screen.getByRole("textbox", { name: "文件夹路径" }), { key: "Escape" });
  expect(close).not.toHaveBeenCalled();
  expect(screen.queryByRole("textbox", { name: "文件夹路径" })).toBeNull();
});

it("展开选择器时 Escape 只关闭选项，不关闭设置", () => {
  const onClose = vi.fn();
  render(settings({ onClose }));
  fireEvent.keyDown(screen.getByRole("option", { name: "English" }), { key: "Escape" });
  expect(onClose).not.toHaveBeenCalled();
  fireEvent.keyDown(screen.getByRole("combobox", { name: "语言" }), { key: "Escape" });
  expect(onClose).toHaveBeenCalledOnce();
});

it("设置中 Tab 可到达配置摘要，工作台快捷键不透传", () => {
  const shortcut = vi.fn();
  const view = render(<div onKeyDown={shortcut}>{settings({ initialTab: "agent" })}</div>);
  const first = screen.getByRole("button", { name: "关闭" });
  const summary = screen.getByText("查看 JSON 配置");
  first.focus();
  fireEvent.keyDown(first, { key: "Tab", shiftKey: true });
  expect(document.activeElement).toBe(summary);
  fireEvent.keyDown(summary, { key: "Tab" });
  expect(document.activeElement).toBe(first);
  shortcut.mockClear();
  fireEvent.keyDown(first, { key: "b", metaKey: true });
  fireEvent.keyDown(first, { key: "g", ctrlKey: true });
  expect(shortcut).not.toHaveBeenCalled();
  view.unmount();
});

it("切换界面语言后再打开设置页，能直接看到新语言和完整标签", async () => {
  const previous = DESKTOP_LANG_CODE;
  const saved = localStorage.getItem("corestudio:locale");
  try {
    render(settings());
    fireEvent.change(screen.getByRole("combobox", { name: "语言" }), { target: { value: "en" } });
    await screen.findByRole("combobox", { name: "Language" });
    await waitFor(() => expect(localStorage.getItem("corestudio:locale")).toBe("en"));
    fireEvent.click(screen.getByRole("tab", { name: "Agent access" }));
    expect(screen.getByText("View JSON configuration")).toBeTruthy();
  } finally {
    if (saved === null) localStorage.removeItem("corestudio:locale");
    else localStorage.setItem("corestudio:locale", saved);
    await setActiveDesktopLocale(previous);
  }
});

it("切换语言时以最后一次选择为准", async () => {
  const previous = DESKTOP_LANG_CODE;
  try {
    const first = setActiveDesktopLocale("en");
    const last = setActiveDesktopLocale("zh-CN");
    expect(await last).toBe(true);
    expect(await first).toBe(false);
    expect(DESKTOP_LANG_CODE).toBe("zh-CN");
  } finally {
    await setActiveDesktopLocale(previous);
  }
});

it("设置内的操作和模型下拉沿用同一规格，英文面板没有残留中文标签", async () => {
  const previous = DESKTOP_LANG_CODE;
  try {
    await setActiveDesktopLocale("en");
    render(settings({ activeProjectName: "Sample", activeBoardUrl: "http://localhost/board",
      providerConfig: { defaultProvider: "gemini", providers: [
        { provider: "gemini", label: "Gemini", hasApiKey: false, apiKeyPreview: "",
          model: "sample", models: [], customModels: [] },
        { provider: "jimeng", label: "火山方舟 / Seedream", hasApiKey: false, apiKeyPreview: "",
          model: "", models: [], customModels: [] },
        { provider: "openai-compatible", label: "OpenAI 兼容服务", hasApiKey: false, apiKeyPreview: "",
          model: "", models: [], customModels: [] },
      ] } }));
    const dialog = screen.getByRole("dialog");
    const tabs = screen.getAllByRole("tab");
    expect(tabs).toHaveLength(5);
    for (const tab of tabs) {
      fireEvent.click(tab);
      // 各语言始终以自己的名字显示。
      expect(dialog.textContent?.replace("简体中文", "")).not.toMatch(/\p{Script=Han}/u);
      for (const el of dialog.querySelectorAll("[aria-label],[title],[placeholder]")) {
        for (const name of ["aria-label", "title", "placeholder"])
          expect(el.getAttribute(name) ?? "").not.toMatch(/\p{Script=Han}/u);
      }
      for (const el of dialog.querySelectorAll(".image-board-button"))
        expect(el.classList.contains("image-board-button--small")).toBe(true);
    }
    fireEvent.click(tabs[1]!);
    expect(within(dialog).getAllByRole("combobox")).toHaveLength(2);
  } finally {
    await setActiveDesktopLocale(previous);
  }
});

it("仅支持更新的宿主显示更新入口，下载完成后才提供重启", () => {
  const run = vi.fn();
  const view = render(settings({ initialTab: "about" }));
  expect(screen.queryByText("检查更新")).toBeNull();
  view.rerender(settings({ initialTab: "about", update: { available: false, state: { phase: "idle" }, run } }));
  fireEvent.click(screen.getByText("检查更新"));
  expect(run).toHaveBeenCalledWith("check");
  view.rerender(settings({ initialTab: "about", update: { available: true, state: { phase: "available", version: "1.2.0" }, run } }));
  fireEvent.click(screen.getByText("下载更新"));
  expect(run).toHaveBeenCalledWith("download");
  view.rerender(settings({ initialTab: "about", update: { available: true, state: { phase: "downloading", progress: 35 }, run } }));
  expect(screen.getByRole("progressbar").getAttribute("value")).toBe("35");
  expect(screen.queryByText("重启并更新")).toBeNull();
  view.rerender(settings({ initialTab: "about", update: { available: true, state: { phase: "ready" }, run } }));
  fireEvent.click(screen.getByText("重启并更新"));
  expect(run).toHaveBeenCalledWith("install");
});
