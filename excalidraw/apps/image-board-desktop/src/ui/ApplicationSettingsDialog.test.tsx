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
    fireEvent.click(screen.getByText("Add service"));
    fireEvent.click(screen.getByText("Gemini"));
    fireEvent.click(screen.getByText("Custom model"));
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

const generationConfig = {
  defaultProvider: "gemini" as const,
  providers: (["gemini", "openai", "openai-compatible"] as const).map((provider, i) => ({
    provider, label: ["Gemini", "OpenAI", "Compatible"][i]!,
    hasApiKey: i < 2, apiKeyPreview: "••••1234", model: "shared", customModels: [],
    models: [{ id: "shared", label: "Studio", supportsReferenceImages: true,
      maxReferenceImageCount: 1, aspectRatios: [], resolutions: [], maxImageCount: 1 }],
  })),
};

it("只列出已接入的服务，切换同名模型只提交目标服务和模型", async () => {
  const save = vi.fn().mockResolvedValue(undefined);
  render(settings({ initialTab: "generation", providerConfig: generationConfig, onSaveProvider: save }));
  expect(screen.queryByText("OpenAI 兼容服务")).toBeNull();
  expect(screen.queryByPlaceholderText("粘贴 API Key")).toBeNull();
  const picker = screen.getByRole("combobox", { name: "默认模型" }) as HTMLSelectElement;
  fireEvent.change(picker, { target: { value: picker.options[1]!.value } });
  await waitFor(() => expect(save).toHaveBeenCalledWith("openai", { model: "shared", setAsDefault: true }));
});

it("首次接入兼容服务，保留失败草稿并一次保存自定义模型和默认选择", async () => {
  const save = vi.fn().mockRejectedValueOnce(new Error("保存失败")).mockResolvedValue(undefined);
  const providerConfig = { ...generationConfig, providers: generationConfig.providers.map(p => ({ ...p, hasApiKey: false })) };
  render(settings({ initialTab: "generation", providerConfig, onSaveProvider: save }));
  fireEvent.click(screen.getByText("添加服务"));
  fireEvent.click(screen.getByText("OpenAI 兼容服务"));
  const button = screen.getByRole("button", { name: "保存" }) as HTMLButtonElement;
  expect(button.disabled).toBe(true);
  fireEvent.change(screen.getByPlaceholderText("粘贴 API Key"), { target: { value: " fake " } });
  fireEvent.change(screen.getByLabelText("Base URL"), { target: { value: "https://example.org/v1" } });
  fireEvent.click(screen.getByText("自定义模型"));
  fireEvent.change(screen.getByPlaceholderText(/模型 ID/), { target: { value: "my-model" } });
  fireEvent.click(screen.getByText("添加"));
  fireEvent.click(button);
  await screen.findByText("保存失败");
  expect(save).toHaveBeenCalledWith("openai-compatible", expect.objectContaining({
    apiKey: "fake", baseUrl: "https://example.org/v1", model: "my-model", setAsDefault: true,
    customModels: [expect.objectContaining({ id: "my-model" })],
  }));
  fireEvent.click(button);
  await screen.findByText("添加服务");
  expect(save.mock.calls[1]).toEqual(save.mock.calls[0]);
});

it("编辑服务保留密钥，移除前需要再次确认", async () => {
  const save = vi.fn().mockResolvedValue(undefined);
  const remove = vi.fn().mockResolvedValue(undefined);
  const test = vi.fn().mockResolvedValue({ reachable: true, message: "模拟连接成功" });
  render(settings({ initialTab: "generation", providerConfig: generationConfig,
    onSaveProvider: save, onDeleteProvider: remove, onTestProvider: test }));
  const edit = () => fireEvent.click(screen.getByRole("button", { name: "编辑 OpenAI" }));
  edit();
  fireEvent.click(screen.getByText("测试连接"));
  await screen.findByText("模拟连接成功");
  expect(test).toHaveBeenCalledWith("openai", {});
  fireEvent.click(screen.getByLabelText("设为默认生图服务"));
  fireEvent.click(screen.getByText("保存"));
  await screen.findByText("添加服务");
  expect(save.mock.calls[0][1]).not.toHaveProperty("apiKey");
  expect(save.mock.calls[0][1].setAsDefault).toBe(true);
  edit();
  fireEvent.click(screen.getByText("移除服务"));
  expect(remove).not.toHaveBeenCalled();
  fireEvent.click(screen.getByText("确认移除"));
  await screen.findByText("添加服务");
  expect(remove).toHaveBeenCalledWith("openai");
});
