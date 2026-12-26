import React from "react";
import { render, fireEvent } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { KernelHttpClient } from "../client/kernelClient";
import { PresentationFrame } from "./PresentationFrame";

const client = new KernelHttpClient("http://127.0.0.1:5333", "test");
const host = "cs-" + "a".repeat(32) + ".localhost";
const origin = "http://" + host + ":5333";
const props = { projectId: "project", asset: "doc", client, title: "文档", className: "frame" };
afterEach(() => vi.restoreAllMocks());

it("只为当前隔离预览的空白脚本页提示原因，不展示网页传回的文本", async () => {
  vi.spyOn(client, "presentationUrl").mockResolvedValue(origin + "/page?view=test");
  const view = render(<PresentationFrame {...props} />);
  const frame = await view.findByTitle("文档") as HTMLIFrameElement;
  const send = (from: string, source: Window | null, resolved = false) => fireEvent(window, new MessageEvent("message", {
    origin: from, source, data: { channel: "corestudio:canvas", kind: "blank-script", resolved, text: "页面传来的任意内容" },
  }));
  send("null", frame.contentWindow);
  send(origin, window);
  expect(view.queryByRole("status")).toBeNull();
  send(origin, frame.contentWindow);
  const message = view.getByRole("status");
  expect(message.textContent).toContain("外部脚本");
  expect(message.textContent).not.toContain("页面传来");
  expect(view.getByTitle("文档")).toBe(frame);
  send(origin, window, true);
  expect(view.getByRole("status")).toBe(message);
  send(origin, frame.contentWindow, true);
  expect(view.queryByRole("status")).toBeNull();
  send(origin, frame.contentWindow);
  fireEvent.load(frame);
  expect(view.queryByRole("status")).toBeNull();
});

it("enables native origin only for a dedicated preview and checks both sender and origin", async () => {
  vi.spyOn(client, "presentationUrl").mockResolvedValue(origin + "/page?view=test");
  const exit = vi.fn();
  const view = render(<PresentationFrame {...props} onExit={exit} />);
  const frame = await view.findByTitle("文档") as HTMLIFrameElement;
  expect(frame.getAttribute("sandbox")).toBe("allow-scripts allow-same-origin");
  expect(frame.hasAttribute("credentialless")).toBe(true);
  const send = (from: string, source: Window | null) => fireEvent(window, new MessageEvent("message", {
    source, origin: from, data: "corestudio:exit-presentation-fullscreen",
  }));
  send("null", frame.contentWindow);
  send(origin, window);
  expect(exit).not.toHaveBeenCalled();
  send(origin, frame.contentWindow);
  expect(exit).toHaveBeenCalledTimes(1);
});

it.each([client.baseUrl, "http://" + host + ".invalid:5333", "http://" + host + ":5000", "http://other.localhost:5333", "blob:http://127.0.0.1:5333/abc"])(
  "keeps the opaque sandbox for %s", async (src) => {
    vi.spyOn(client, "presentationUrl").mockResolvedValue(src);
    const view = render(<PresentationFrame {...props} />);
    const frame = await view.findByTitle("文档");
    expect(frame.getAttribute("sandbox")).not.toContain("allow-same-origin");
  },
);

it("keeps the same live document across compare, focus callbacks and title changes", async () => {
  const open = vi.spyOn(client, "presentationUrl").mockResolvedValue(origin + "/page?view=test");
  const page = (compare: boolean, title: string) => (
    <PresentationFrame {...props} placement="left" title={title} canvas={{ compare, focus: vi.fn(), onHand: vi.fn() }} />
  );
  const view = render(page(false, "左"));
  const frame = await view.findByTitle("左") as HTMLIFrameElement;
  const doc = frame.contentWindow;
  expect(new URL(frame.src).searchParams.get("canvas")).toBe("1");
  view.rerender(page(true, "右"));
  expect(view.getByTitle("右")).toBe(frame);
  expect(frame.contentWindow).toBe(doc);
  expect(open).toHaveBeenCalledTimes(1);
});

it("detaches the previous document immediately and ignores late replies after switching", async () => {
  let resolve!: (s: string) => void;
  const open = vi.spyOn(client, "presentationUrl").mockResolvedValueOnce(origin + "/a")
    .mockImplementationOnce(() => new Promise<string>(done => { resolve = done; }))
    .mockResolvedValueOnce(origin + "/c");
  const view = render(<PresentationFrame {...props} />);
  const old = await view.findByTitle("文档");
  view.rerender(<PresentationFrame {...props} asset="b" />);
  expect(old.isConnected).toBe(false);
  view.rerender(<PresentationFrame {...props} asset="c" />);
  const latest = await view.findByTitle("文档") as HTMLIFrameElement;
  resolve(origin + "/b");
  await open.mock.results[1].value;
  expect(latest.src).toBe(origin + "/c");
  expect(open.mock.calls[1][3]?.aborted).toBe(true);
});

it("reports a failed load without navigating the frame to an executable URL", async () => {
  vi.spyOn(client, "presentationUrl").mockResolvedValue("javascript:void(0)");
  const view = render(<PresentationFrame {...props} />);
  await view.findByText("无法加载演示", {}, { timeout: 350 });
  expect(view.container.querySelector("iframe")).toBeNull();
});

it("returns keyboard focus to the active host without assuming its DOM", async () => {
  vi.spyOn(client, "presentationUrl").mockResolvedValue(origin + "/page?view=test");
  const focus = vi.fn();
  const view = render(<PresentationFrame {...props} canvas={{ compare: false, onHand: vi.fn(), focus }} />);
  const frame = await view.findByTitle("文档") as HTMLIFrameElement;
  const exit = () => fireEvent(window, new MessageEvent("message", {
    source: frame.contentWindow, origin, data: { channel: "corestudio:canvas", kind: "escape" },
  }));
  exit();
  expect(focus).not.toHaveBeenCalled();
  frame.focus();
  exit();
  expect(focus).toHaveBeenCalledOnce();
});
