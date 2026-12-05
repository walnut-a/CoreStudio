import {
  act,
  fireEvent,
  render,
  waitFor,
  within,
} from "@testing-library/react";
import type { PresentationEvent } from "../../shared/htmlPresentation";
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
  expect(first.getAttribute("sandbox")).toBe("allow-scripts allow-same-origin");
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

it("explains blocked resources on the matching playback and reloads when that asset's access changes", async () => {
  let deliver!: (event: PresentationEvent) => void;
  const bridge = {
    onHtmlPresentationEvent: (fn: typeof deliver) => {
      deliver = fn;
      return () => {};
    },
  };
  const open = vi
    .fn()
    .mockResolvedValueOnce("about:blank#first")
    .mockResolvedValueOnce("about:blank#second");
  const view = render(
    <HtmlPresentationCard
      permissions={bridge}
      asset="A"
      projectPath="/project"
      name="demo"
      open={open}
    />,
  );
  fireEvent.click(view.getByText("运行"));
  await waitFor(() =>
    expect(view.container.querySelector("iframe")?.src).toContain("#first"),
  );
  act(() =>
    deliver({
      type: "resource",
      url: "about:blank#unrelated",
      reason: "network",
      resource: "https://example.org",
    }),
  );
  expect(view.queryByRole("status")).toBeNull();
  act(() =>
    deliver({
      type: "resource",
      url: "about:blank#first",
      reason: "local",
      resource: "/main.js",
    }),
  );
  expect(view.getByRole("status")).toHaveTextContent("/main.js");
  const access = { local: true, network: false, wasm: false, bundled: true };
  act(() => deliver({ type: "access", asset: "B", access }));
  expect(open).toHaveBeenCalledTimes(1);
  act(() => deliver({ type: "access", asset: "A", access }));
  await waitFor(() =>
    expect(view.container.querySelector("iframe")?.src).toContain("#second"),
  );
  expect(view.queryByRole("status")).toBeNull();
  fireEvent.click(view.getByText("停止"));
  act(() => deliver({ type: "access", asset: "A", access }));
  expect(open).toHaveBeenCalledTimes(2);
});
