import React from "react";
import { render, waitFor } from "@testing-library/react";
import { expect, it, vi } from "vitest";
import { ExcalidrawThemeTokenBridge } from "./ExcalidrawThemeTokenBridge";

it("reads theme tokens before writing to the ancestor and follows theme changes", async () => {
  const target = document.createElement("div");
  const source = document.createElement("div");
  source.className = "excalidraw";
  document.body.append(target);
  target.append(source);
  const style = document.createElement("div").style;
  style.setProperty("--text-primary-color", "black");
  style.setProperty("--island-bg-color", "white");
  const computed = vi.spyOn(window, "getComputedStyle").mockReturnValue(style);
  const read = vi.spyOn(style, "getPropertyValue");
  const write = vi.spyOn(target.style, "setProperty");
  try {
    const view = render(<ExcalidrawThemeTokenBridge targetRef={{ current: target }} />, { container: source });
    expect(target.dataset.theme).toBe("light");
    expect(read.mock.invocationCallOrder.at(-1)).toBeLessThan(write.mock.invocationCallOrder[0]);
    expect(target.style.getPropertyValue("--island-bg-color")).toBe("white");
    write.mockClear();
    style.setProperty("--text-primary-color", "gray");
    source.classList.add("theme--dark");
    await waitFor(() => expect(target.dataset.theme).toBe("dark"));
    expect(write).toHaveBeenCalledTimes(1);
    expect(target.style.getPropertyValue("--text-primary-color")).toBe("gray");
    view.unmount();
    expect(target.style.getPropertyValue("--text-primary-color")).toBe("");
  } finally {
    computed.mockRestore();
    read.mockRestore();
    write.mockRestore();
    target.remove();
  }
});
