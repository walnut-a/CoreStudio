import React from "react";
import { act, render, waitFor } from "@testing-library/react";
import { expect, it, vi } from "vitest";
import { AssetThumb, FileThumb } from "./AssetThumb";

it("keeps HTML marks tied to the asset across views and title changes", () => {
  const thumb = (fileKey: string, title?: string) => (
    <FileThumb kind="html" fileKey={fileKey} title={title} />
  );
  const { container, rerender } = render(thumb("first.html"));
  const mark = () => container.querySelector("svg")?.outerHTML;
  const first = mark();
  expect(first).toBeTruthy();
  rerender(thumb("first.html", "方案 A"));
  expect(mark()).toEqual(first);
  expect(container.querySelector("small")?.textContent).toBe("方案 A");
  rerender(thumb("second.html", "方案 A"));
  expect(mark()).not.toEqual(first);
  expect(container.querySelector("iframe, img, canvas, image")).toBeNull();
  rerender(thumb("first.html", "新标题"));
  expect(mark()).toEqual(first);
});

it("publishes only decoded images and keeps the last revision until its replacement is ready", async () => {
  const pending: Array<() => void> = [];
  const proto = HTMLImageElement.prototype;
  const original = Object.getOwnPropertyDescriptor(proto, "decode");
  Object.defineProperty(proto, "decode", {
    configurable: true,
    value: () => new Promise<void>((resolve) => pending.push(resolve)),
  });
  vi.stubGlobal(
    "URL",
    class extends URL {
      static createObjectURL = (blob: Blob) => "blob:" + blob.size;
    },
  );
  let n = 0;
  const client = {
    fetchAssetBlob: async () => ({ blob: new Blob(["x".repeat(++n)]) }),
  } as unknown as React.ComponentProps<typeof AssetThumb>["client"];
  const thumb = (revision: string, fileId = "photo") => (
    <AssetThumb
      client={client}
      projectId="swap"
      fileId={fileId}
      source="canvas"
      alt={fileId}
      revision={revision}
    />
  );
  const view = render(thumb("1"));
  const img = () => view.container.querySelector("img");
  try {
    await waitFor(() => expect(pending).toHaveLength(1));
    expect(view.container.querySelector("img, .v2-thumb__placeholder")).toBeNull();
    await act(async () => pending[0]());
    expect(img()?.src).toBe("blob:1");
    view.rerender(thumb("2"));
    await waitFor(() => expect(pending).toHaveLength(2));
    expect(img()?.src).toBe("blob:1");
    view.rerender(thumb("3"));
    await waitFor(() => expect(pending).toHaveLength(3));
    await act(async () => pending[2]());
    await act(async () => pending[1]());
    expect(img()?.src).toBe("blob:3");
    view.rerender(thumb("1", "other"));
    expect(img()).toBeNull();
  } finally {
    view.unmount();
    if (original) Object.defineProperty(proto, "decode", original);
    else Reflect.deleteProperty(proto, "decode");
    vi.unstubAllGlobals();
  }
});
