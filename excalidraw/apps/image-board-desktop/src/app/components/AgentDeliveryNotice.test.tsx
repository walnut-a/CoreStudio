import { act, fireEvent, render } from "@testing-library/react";
import type { ExcalidrawImperativeAPI } from "@excalidraw/excalidraw/types";
import { it, expect, vi } from "vitest";
import { AgentDeliveryNotice } from "./AgentDeliveryNotice";

function setup(x: number) {
  const item = { x, y: 150, width: 240, height: 240, isDeleted: false };
  const scroll = {
    scrollX: 0,
    scrollY: 0,
    width: 800,
    height: 600,
    zoom: { value: 0.5 },
  };
  let change!: () => void;
  const stop = vi.fn();
  const api = {
    getAppState: () => scroll,
    getSceneElementsMapIncludingDeleted: () => new Map([["item", item]]),
    onChange: (callback: () => void) => {
      change = callback;
      return stop;
    },
    setViewport: vi.fn(),
  };
  const dismiss = vi.fn();
  const view = render(
    <AgentDeliveryNotice
      api={api as unknown as ExcalidrawImperativeAPI}
      elementId="item"
      onDismiss={dismiss}
      hidden={false}
    />,
  );
  return {
    item,
    api,
    dismiss,
    view,
    scroll,
    change: () => act(() => change()),
    stop,
  };
}

it("quietly clears visible results without moving the view", () => {
  const h = setup(850);
  expect(h.dismiss).toHaveBeenCalledOnce();
  expect(h.api.setViewport).not.toHaveBeenCalled();
  expect(h.view.queryByRole("button")).toBeNull();
});

it("centers an offscreen delivery only on demand", () => {
  const h = setup(1870);
  expect(h.api.setViewport).not.toHaveBeenCalled();
  fireEvent.click(h.view.getByRole("button", { name: "查看新产物" }));
  expect(h.api.setViewport).toHaveBeenCalledWith(
    expect.objectContaining({ target: h.item }),
  );
  expect(h.dismiss).toHaveBeenCalledOnce();
});

it("clears the hint if the user scrolls to the card or it is removed", () => {
  for (const action of ["scroll", "delete"]) {
    const h = setup(1800);
    if (action === "scroll") h.scroll.scrollX = -1000;
    else h.item.isDeleted = true;
    h.change();
    expect(h.dismiss).toHaveBeenCalledOnce();
    h.view.unmount();
    expect(h.stop).toHaveBeenCalledOnce();
  }
});

it("aggregates multiple offscreen artifacts and frames their shared task box on click", () => {
  const frame = {
    id: "frame-1",
    type: "frame",
    name: "概念方案包",
    x: 1800,
    y: 100,
    width: 900,
    height: 600,
    isDeleted: false,
  };
  const cardA = {
    id: "a",
    frameId: "frame-1",
    x: 1850,
    y: 150,
    width: 240,
    height: 240,
    isDeleted: false,
  };
  const cardB = {
    id: "b",
    frameId: "frame-1",
    x: 2150,
    y: 150,
    width: 240,
    height: 240,
    isDeleted: false,
  };
  const map = new Map<string, unknown>([
    ["frame-1", frame],
    ["a", cardA],
    ["b", cardB],
  ]);
  const api = {
    getAppState: () => ({
      scrollX: 0,
      scrollY: 0,
      width: 800,
      height: 600,
      zoom: { value: 0.5 },
    }),
    getSceneElementsMapIncludingDeleted: () => map,
    onChange: () => vi.fn(),
    setViewport: vi.fn(),
  };
  const dismiss = vi.fn();
  const view = render(
    <AgentDeliveryNotice
      api={api as unknown as ExcalidrawImperativeAPI}
      elementId="b"
      elementIds={["a", "b"]}
      onDismiss={dismiss}
      hidden={false}
    />,
  );
  const button = view.getByRole("button", {
    name: "查看 2 个新产物 · 概念方案包",
  });
  fireEvent.click(button);
  expect(api.setViewport).toHaveBeenCalledWith(
    expect.objectContaining({ target: frame, fit: "contain" }),
  );
  expect(dismiss).toHaveBeenCalledOnce();
});

it("stacks above the selection bar when raised is true", () => {
  const item = { x: 1870, y: 150, width: 240, height: 240, isDeleted: false };
  const api = {
    getAppState: () => ({
      scrollX: 0,
      scrollY: 0,
      width: 800,
      height: 600,
      zoom: { value: 0.5 },
    }),
    getSceneElementsMapIncludingDeleted: () => new Map([["item", item]]),
    onChange: () => vi.fn(),
    setViewport: vi.fn(),
  };
  const view = render(
    <AgentDeliveryNotice
      api={api as unknown as ExcalidrawImperativeAPI}
      elementId="item"
      onDismiss={vi.fn()}
      hidden={false}
      raised
    />,
  );
  const notice = view.container.querySelector(".agent-board-selection-bar--delivery");
  expect(notice).not.toBeNull();
  expect(notice?.classList.contains("agent-board-selection-bar--delivery-raised")).toBe(
    true,
  );
});
