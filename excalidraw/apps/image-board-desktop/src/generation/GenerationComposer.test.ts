import { createElement } from "react";
import { fireEvent, render, waitFor } from "@testing-library/react";
import { expect, it, vi } from "vitest";
import { KernelHttpClient } from "../client/kernelClient";
import { DESKTOP_LANG_CODE, setActiveDesktopLocale } from "../ui/copy";
import { GenerationComposer, partsToPromptText } from "./GenerationComposer";

it("生图参数跟随界面语言，自定义的服务名保持原样", async () => {
  const previous = DESKTOP_LANG_CODE;
  try {
    await setActiveDesktopLocale("en");
    const noop = vi.fn();
    const view = render(createElement(GenerationComposer, {
      open: true, isDesktop: true, draft: { current: undefined },
      client: new KernelHttpClient("http://localhost", "test"),
      projectId: "test", imageRecords: {}, selectedImages: new Map(),
      providerConfig: { defaultProvider: "openai-compatible", providers: [{
        provider: "openai-compatible", label: "OpenAI 兼容服务", displayName: "自建网关",
        hasApiKey: false, apiKeyPreview: "", model: "test", models: [], customModels: [],
      }] },
      jobs: [], onOpenSettings: noop, onStartGeneration: noop, onLocateElement: noop,
      onCancelJob: noop, onRetryJob: noop, onClose: noop,
    }));
    fireEvent.click(view.container.querySelector(".generate-composer__model-button")!);
    const panel = view.container.querySelector(".canvas-generation")!;
    expect(panel.textContent).toContain("自建网关");
    expect(panel.textContent?.replaceAll("自建网关", "")).not.toMatch(/\p{Script=Han}/u);
    for (const el of panel.querySelectorAll("select")) {
      expect(el.classList.contains("desktop-select")).toBe(true);
    }
  } finally {
    await setActiveDesktopLocale(previous);
  }
});

it("满额后聚焦不报错，再拖入才提示，移除引用后提示消失", async ({ onTestFinished }) => {
  // Lexical 会在移除引用后测量光标位置，jsdom 不提供 Range 的布局信息。
  if (!Range.prototype.getBoundingClientRect) {
    Range.prototype.getBoundingClientRect = () => new DOMRect();
    onTestFinished(() => {
      Reflect.deleteProperty(Range.prototype, "getBoundingClientRect");
    });
  }

  const noop = vi.fn();
  const client = new KernelHttpClient("http://localhost", "test");
  vi.spyOn(client, "fetchAssetBlob").mockImplementation(() => new Promise(() => {}));
  const image = (fileId: string) => ({
    fileId, assetPath: fileId, mimeType: "image/png", width: 8, height: 8, createdAt: "",
  });
  const view = render(createElement(GenerationComposer, {
    open: true, isDesktop: true, draft: { current: undefined }, client,
    projectId: "test", imageRecords: { a: image("a"), b: image("b") }, selectedImages: new Map(),
    reuseDraft: { seq: 1, prompt: "测试", referenceFileIds: ["a"] },
    providerConfig: { defaultProvider: "gemini", providers: [{
      provider: "gemini", label: "Gemini", hasApiKey: true, apiKeyPreview: "", model: "test",
      customModels: [], models: [{ id: "test", label: "test", maxImageCount: 1,
        supportsReferenceImages: true, maxReferenceImageCount: 1, aspectRatios: [], resolutions: [] }],
    }] },
    jobs: [], onOpenSettings: noop, onStartGeneration: noop, onLocateElement: noop,
    onCancelJob: noop, onRetryJob: noop, onClose: noop,
  }));
  const count = await view.findByRole("button", { name: /参考图 1\/1/ });
  const prompt = view.getByRole("textbox", { name: "提示词" });
  prompt.focus();
  expect(prompt.ownerDocument.activeElement).toBe(prompt);
  fireEvent.click(prompt);
  expect(view.queryByText(/最多支持/)).toBeNull();
  fireEvent.drop(view.container.querySelector(".canvas-generation")!, { dataTransfer: {
    types: ["application/x-corestudio-reference"], getData: () => '["test","b","selection"]',
  } });
  expect(view.getByRole("status").textContent).toContain("最多支持 1 张参考图");
  fireEvent.click(count);
  fireEvent.click(view.getByRole("button", { name: "移除" }));
  await waitFor(() => expect(view.queryByText(/最多支持/)).toBeNull());
  expect(view.queryByRole("button", { name: /参考图 1\/1/ })).toBeNull();
  expect(prompt.textContent).toContain("测试");
});

it("only submits references and crops that are present in the edited prompt", () => {
  const crop = { x: 12, y: 16, width: 120, height: 80, naturalWidth: 640, naturalHeight: 480 };
  const ref = { enabled: true, label: "图", elementCount: 1, textCount: 0 };
  const refs = [
    { ...ref, id: "pending", source: { fileIds: ["a"] } },
    { ...ref, id: "active", source: { fileIds: ["b"], crop } },
    { ...ref, id: "removed", source: { fileIds: ["b"], crop: { ...crop, x: 200 } } },
  ];
  const text = { type: "text" as const, text: "只看这里" };
  expect(partsToPromptText([text], refs)).toEqual({ text: text.text, fileIds: [], referenceCrops: {}, active: [] });
  expect(partsToPromptText([text, { type: "reference", referenceId: "active" }], refs)).toEqual({
    text: "只看这里图1", fileIds: ["b"], referenceCrops: { b: crop }, active: [refs[1]],
  });
});

it("空白输入框跟随默认服务和模型，手动选择后保持不变", () => {
  const noop = vi.fn();
  const draft = { current: undefined };
  const props = {
    open: true, isDesktop: true, draft,
    client: new KernelHttpClient("http://localhost", "test"),
    projectId: "test", imageRecords: {}, selectedImages: new Map(),
    jobs: [], onOpenSettings: noop, onStartGeneration: noop, onLocateElement: noop,
    onCancelJob: noop, onRetryJob: noop, onClose: noop,
  };
  const page = (defaultProvider: "gemini" | "openai", model: string) =>
    createElement(GenerationComposer, { ...props, providerConfig: {
      defaultProvider, providers: (["gemini", "openai"] as const).map(provider => ({
        provider, label: provider, hasApiKey: true, apiKeyPreview: "", model, customModels: [],
        models: ["a","b"].map(id => ({ id, label: id, maxImageCount: 1, supportsReferenceImages: true,
          maxReferenceImageCount: 1, aspectRatios: [], resolutions: [] })),
      })),
    } });
  const view = render(page("openai", "a"));
  expect(draft.current).toMatchObject({ provider: "openai", model: "a" });
  view.rerender(page("openai", "b"));
  expect(draft.current).toMatchObject({ provider: "openai", model: "b" });
  view.rerender(page("gemini", "a"));
  expect(draft.current).toMatchObject({ provider: "gemini", model: "a" });
  fireEvent.click(view.container.querySelector(".generate-composer__model-button")!);
  fireEvent.change(view.getByRole("combobox", { name: "模型" }), { target: { value: "b" } });
  view.rerender(page("openai", "a"));
  expect(draft.current).toMatchObject({ provider: "gemini", model: "b" });
});
