import React from "react";
import { render } from "@testing-library/react";
import { expect, it } from "vitest";
import { FileThumb } from "./AssetThumb";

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
