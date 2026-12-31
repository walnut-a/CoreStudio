import { ImageDetailStage } from "./SplitPaneViewer";
import React from "react";
import { act, fireEvent, render, screen } from "@testing-library/react";
import { expect, it, vi } from "vitest";
import { KernelHttpClient } from "../client/kernelClient";
import { QuickLookModal } from "./QuickLookModal";
import type { CanvasHost } from "../canvas/host";

const client = new KernelHttpClient("http://127.0.0.1:60910", "tok");
const props = { client, projectId: "board", activeIndex: 0, onClose: vi.fn(), onIndexChange: vi.fn() };

it("全屏复用画布的网页容器，切换素材时还给画布", () => {
  const surface = document.createElement("div");
  document.body.appendChild(surface);
  const reload = vi.fn(),
    release = vi.fn();
  const present = vi.fn(() => ({ surface, reload, release }));
  const canvasHost = { current: { present } as unknown as CanvasHost };
  const open = vi.spyOn(client, "presentationUrl");
  const items = [
    { key: "a", kind: "html", source: "canvas", title: "演示", elementId: "a", assetRef: "a.html" },
    { key: "b", kind: "markdown", source: "canvas", title: "文档", elementId: "b", markdown: "# 试验" },
  ] as const;
  try {
    const view = render(<QuickLookModal {...props} canvasHost={canvasHost} items={[...items]} />);
    expect(present).toHaveBeenCalledWith("a", expect.any(Function));
    expect(surface.contains(screen.getByRole("dialog"))).toBe(true);
    expect(open).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "重新加载" }));
    expect(reload).toHaveBeenCalledOnce();
    view.rerender(<QuickLookModal {...props} canvasHost={canvasHost} items={[...items]} activeIndex={1} />);
    expect(release).toHaveBeenCalledOnce();
    expect(surface.childElementCount).toBe(0);
    expect(screen.getByRole("dialog").textContent).toContain("试验");
  } finally {
    surface.remove();
    open.mockRestore();
  }
});

it("全屏首尾的 Tab 留在当前网页与控件之间，退出归还焦点与容器", () => {
  const surface = document.createElement("div");
  const frame = document.createElement("iframe");
  const trigger = document.createElement("button");
  surface.append(frame);
  document.body.append(trigger, surface);
  trigger.focus();
  const canvasHost = {
    current: { present: () => ({ surface, reload: vi.fn(), release: vi.fn() }) } as unknown as CanvasHost,
  };
  const view = render(
    <QuickLookModal
      {...props}
      canvasHost={canvasHost}
      items={[{ key: "x", kind: "html", source: "canvas", title: "演示", elementId: "x", assetRef: "x.html" }]}
    />,
  );
  try {
    (surface.lastElementChild as HTMLElement).focus();
    expect(document.activeElement).toBe(frame);
    (surface.firstElementChild as HTMLElement).focus();
    expect(document.activeElement).toBe(screen.getByRole("button", { name: "重新加载" }));
    view.unmount();
    expect(document.activeElement).toBe(trigger);
    expect(Array.from(surface.children)).toEqual([frame]);
  } finally {
    view.unmount();
    trigger.remove();
    surface.remove();
  }
});

it("预览静止后工具栏让开，移动到边缘时恢复", () => {
  vi.useFakeTimers();
  try {
    const view = render(
      <QuickLookModal
        {...props}
        items={[
          { key: "b", kind: "markdown", source: "canvas", title: "文档", elementId: "b", markdown: "文档" },
        ]}
      />,
    );
    const bar = screen.getByRole("toolbar");
    act(() => {
      vi.advanceTimersByTime(2100);
    });
    expect(bar.classList.contains("is-idle")).toBe(true);
    fireEvent.pointerMove(screen.getByRole("dialog"), { clientX: 10, clientY: 10 });
    expect(bar.classList.contains("is-idle")).toBe(false);
    view.unmount();
  } finally {
    vi.useRealTimers();
  }
});

it("速览原图解码完后直接显示该节点，期间保留缩略图", async () => {
  const proto = HTMLImageElement.prototype;
  const descriptor = Object.getOwnPropertyDescriptor(proto, "decode");
  let decoded!: HTMLImageElement;
  let finish!: () => void;
  Object.defineProperty(proto, "decode", { configurable: true, value(this: HTMLImageElement) {
    decoded = this;
    return new Promise<void>(resolve => { finish = resolve; });
  } });
  const photos = { fetchAssetBlob: async () => ({ blob: new Blob() }) } as unknown as KernelHttpClient;
  vi.stubGlobal("URL", class extends URL {
    static createObjectURL = () => "blob:preview";
    static revokeObjectURL = vi.fn();
  });
  const view = render(<ImageDetailStage client={photos} source="canvas" projectId="p" fileId="a" title="图" />);
  try {
    await act(async () => {});
    expect(view.container.querySelector(".image-browse-original__preview")).toBeTruthy();
    await act(async () => finish());
    expect(view.container.querySelector("img")).toBe(decoded);
  } finally {
    view.unmount();
    if (descriptor) Object.defineProperty(proto, "decode", descriptor);
    else Reflect.deleteProperty(proto, "decode");
    vi.unstubAllGlobals();
  }
});
