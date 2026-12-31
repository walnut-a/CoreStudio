import React from "react";
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import type { useWorkspace } from "../client/useWorkspace";
import { LibraryComparison } from "./LibraryComparison";

const proto = HTMLDialogElement.prototype;
const original = { showModal: proto.showModal, close: proto.close };
beforeEach(() => {
  proto.showModal = function () { this.open = true; };
  proto.close = function () { this.open = false; };
});
afterEach(() => {
  Object.assign(proto, original);
});

const origin = "http://cs-" + "a".repeat(32) + ".localhost:5333";
const items = ["A", "B", "C", "D"].map((id) => ({ id, name: id + ".html", kind: "html" as const }));
const next = () => fireEvent.click(screen.getByLabelText("下一份对比素材"));
const frame = (id: string) =>
  screen.findByTitle<HTMLIFrameElement>((title, node) => node?.tagName === "IFRAME" && title === id + ".html");
const heading = () => screen.getByLabelText("对比素材").querySelector(".v2-mat-row__title")!.textContent;

async function setup() {
  const presentationUrl = vi.fn(async (_project: string, id: string, _placement: string, _signal: AbortSignal) =>
    origin + "/" + id);
  const workspace = vi.fn(async ({ assetId }: { assetId: string }) => items.find((item) => item.id === assetId));
  const ws = {
    client: { baseUrl: "http://127.0.0.1:5333", presentationUrl, workspace },
    snapshot: { projectId: "project", meta: { workspaceId: "space" } },
  } as unknown as ReturnType<typeof useWorkspace>;
  const onClose = vi.fn();
  const view = render(
    <LibraryComparison ws={ws} items={items} left={items[0]} right={items[1]} page={0}
      more={false} query="" favorite={false} onClose={onClose} />,
  );
  const left = await frame("A"), right = await frame("B");
  return { ...view, left, right, presentationUrl, workspace, onClose };
}

it("等右侧网页加载并绘制后一起切换标题和内容，复用已加载的网页", async () => {
  const { left, right, presentationUrl, onClose } = await setup();
  let resolve!: (url: string) => void;
  presentationUrl.mockImplementationOnce(() => new Promise((done) => { resolve = done; }));
  next();
  await waitFor(() => expect(presentationUrl).toHaveBeenCalledTimes(3));
  expect(right.isConnected).toBe(true);
  expect(heading()).toBe("B.html");
  resolve(origin + "/C");
  const staged = await frame("C");
  const content = staged.contentWindow;
  expect(staged.closest("[inert]")).toBeTruthy();
  const exit = () => fireEvent(window, new MessageEvent("message", {
    origin, source: content, data: "corestudio:exit-presentation-fullscreen",
  }));
  exit();
  expect(onClose).not.toHaveBeenCalled();
  fireEvent.load(staged);
  expect(right.isConnected).toBe(true);
  await waitFor(() => expect(heading()).toBe("C.html"));
  expect(right.isConnected).toBe(false);
  expect(await frame("A")).toBe(left);
  expect(await frame("C")).toBe(staged);
  expect(staged.contentWindow).toBe(content);
  expect(staged.closest("[inert]")).toBeNull();
  expect(presentationUrl).toHaveBeenCalledTimes(3);
  exit();
  expect(onClose).toHaveBeenCalledWith("C", 0);
});

it("连续切换只保留最新目标，退回原网页不重载，加载中关闭沿用可见项", async () => {
  const { right, onClose, presentationUrl, unmount } = await setup();
  next();
  const stale = await frame("C");
  fireEvent.load(stale);
  fireEvent.click(screen.getByLabelText("上一份对比素材"));
  await waitFor(() => expect(stale.isConnected).toBe(false));
  expect(await frame("B")).toBe(right);
  expect(presentationUrl.mock.calls[2][3].aborted).toBe(true);
  next();
  const skipped = await frame("C");
  next();
  const last = await frame("D");
  expect(skipped.isConnected).toBe(false);
  fireEvent.load(skipped);
  expect(heading()).toBe("B.html");
  fireEvent.click(screen.getByLabelText("关闭"));
  expect(onClose).toHaveBeenCalledWith("B", 0);
  unmount();
  expect(last.isConnected).toBe(false);
  expect(presentationUrl.mock.calls.at(-1)![3].aborted).toBe(true);
});

it("读取下一份素材时，刚加载完成的中间网页不抢先显示", async () => {
  const { right, workspace } = await setup();
  next();
  const skipped = await frame("C");
  let resolve!: (item: typeof items[number]) => void;
  workspace.mockImplementationOnce(() => new Promise((done) => { resolve = done; }));
  next();
  fireEvent.load(skipped);
  const view = right.ownerDocument.defaultView!;
  await act(async () => {
    await new Promise<void>((done) => view.requestAnimationFrame(() => view.requestAnimationFrame(() => done())));
  });
  expect(heading()).toBe("B.html");
  resolve(items[3]);
  const last = await frame("D");
  expect(right.isConnected).toBe(true);
  fireEvent.load(last);
  await waitFor(() => expect(heading()).toBe("D.html"));
});

it("打开失败时显示对应的错误，仍能继续切换网页", async () => {
  const { presentationUrl } = await setup();
  presentationUrl.mockRejectedValueOnce({ status: 404 });
  next();
  expect((await screen.findByRole("status")).textContent).toContain("找不到网页");
  expect(heading()).toBe("C.html");
  next();
  fireEvent.load(await frame("D"));
  await waitFor(() => expect(heading()).toBe("D.html"));
  expect(screen.queryByRole("status")).toBeNull();
});

it("对比图片加载完成后才切换标题，并保留已加载的节点", async () => {
  const photos = ["A", "B", "C"].map(id => ({ id, name: id + ".png", kind: "image" as const }));
  const ws = {
    client: {
      workspace: async ({ assetId }: { assetId: string }) => photos.find(item => item.id === assetId),
      fetchAssetBlob: async () => ({ blob: new Blob() }),
    },
    snapshot: { projectId: "project", meta: { workspaceId: "space" } },
  } as unknown as ReturnType<typeof useWorkspace>;
  vi.stubGlobal("URL", class extends URL {
    static createObjectURL = () => "blob:photo";
    static revokeObjectURL = vi.fn();
  });
  const view = render(<LibraryComparison ws={ws} items={photos} left={photos[0]} right={photos[1]}
    page={0} more={false} query="" favorite={false} onClose={vi.fn()} />);
  try {
    const current = await screen.findByAltText("B.png");
    next();
    const incoming = await screen.findByAltText("C.png");
    expect(current.isConnected).toBe(true);
    expect(heading()).toBe("B.png");
    fireEvent.load(incoming);
    await waitFor(() => expect(heading()).toBe("C.png"));
    expect(screen.getByAltText("C.png")).toBe(incoming);
  } finally {
    view.unmount();
    vi.unstubAllGlobals();
  }
});
