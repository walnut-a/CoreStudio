import { fireEvent, render, waitFor, within } from "@testing-library/react";
import { expect, it, vi } from "vitest";
import {
  HtmlPresentationCard,
  PresentationInspectorHost,
} from "./HtmlPresentationCard";

it("starts and stops each card independently and keeps the running iframe across fullscreen changes", async () => {
  const open = vi.fn(
    async ({ asset }: { asset: string }) => "about:blank#" + asset,
  );
  const fullscreenWindow = vi.fn(async () => {});
  const view = render(
    <>
      {["A", "B", "C"].map((name) => (
        <HtmlPresentationCard
          key={name}
          name={name}
          asset={name}
          projectPath="/board"
          fullscreenWindow={fullscreenWindow}
          open={open}
        />
      ))}
    </>,
  );
  const cards = Array.from(
    view.container.querySelectorAll<HTMLDivElement>(".html-presentation"),
  );
  const [a, b] = cards.map((card) => within(card));
  expect(open).not.toHaveBeenCalled();
  fireEvent.click(a.getByText("运行"));
  fireEvent.click(b.getByText("运行"));
  await waitFor(() =>
    expect(view.container.querySelectorAll("iframe")).toHaveLength(2),
  );
  const first = cards[0].querySelector("iframe")!;
  const second = cards[1].querySelector("iframe")!;
  expect(cards[2].querySelector("iframe")).toBeNull();
  expect(first.getAttribute("sandbox")).toBe("allow-scripts");
  const request = vi.fn(async () => {});
  cards[0].showPopover = request;
  cards[0].hidePopover = vi.fn();
  fireEvent.click(a.getByText("全屏"));
  expect(request).toHaveBeenCalledOnce();
  expect(fullscreenWindow).toHaveBeenCalledWith(true);
  fireEvent.keyDown(window, { key: "Escape" });
  expect(fullscreenWindow).toHaveBeenCalledWith(false);
  expect(cards[0].querySelector("iframe")).toBe(first);
  fireEvent.click(a.getByText("停止"));
  expect(cards[0].querySelector("iframe")).toBeNull();
  expect(cards[1].querySelector("iframe")).toBe(second);
  expect(open).toHaveBeenCalledTimes(2);
});

it("requests a fresh playback ticket when restarting from the inspector", async () => {
  const node = document.createElement("section");
  const open = vi
    .fn()
    .mockResolvedValueOnce("about:blank#first")
    .mockResolvedValueOnce("about:blank#second");
  const view = render(
    <PresentationInspectorHost.Provider value={{ id: "A", node }}>
      <HtmlPresentationCard
        elementId="A"
        asset="demo"
        name="Demo"
        projectPath="/board"
        open={open}
      />
    </PresentationInspectorHost.Provider>,
  );
  fireEvent.click(within(node).getByRole("button", { name: "运行" }));
  await waitFor(() =>
    expect(view.container.querySelector("iframe")).toHaveAttribute(
      "src",
      "about:blank#first",
    ),
  );
  fireEvent.click(within(node).getByRole("button", { name: "重新运行" }));
  await waitFor(() =>
    expect(view.container.querySelector("iframe")).toHaveAttribute(
      "src",
      "about:blank#second",
    ),
  );
});
