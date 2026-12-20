import { act, render } from "@testing-library/react";
import { expect, it, vi } from "vitest";
import { NativePresentationPage } from "./NativePresentationPage";

it("keeps an HTML pane live and full-size when a floating dock covers a corner", async () => {
  let nextFrame!: FrameRequestCallback;
  const control = vi.fn().mockResolvedValue(undefined);
  const container = document.createElement("div");
  const win = container.ownerDocument.defaultView!;
  vi.spyOn(win, "requestAnimationFrame").mockImplementation((cb) => {
    nextFrame = cb;
    return 1;
  });
  const view = render(
    <div className="presentation-deck">
      <NativePresentationPage
        project="/p"
        asset="demo.html"
        mode="fit"
        url="ticket"
        interacting
        allowCover={false}
        control={control}
        onError={vi.fn()}
      />
      <div className="presentation-deck__dock">
        <button>退出</button>
      </div>
    </div>,
    { container },
  );
  const node = view.container.querySelector<HTMLElement>(
    ".html-presentation__native",
  )!;
  const doc = node.ownerDocument;
  const bar = view.container.querySelector<HTMLElement>(
    ".presentation-deck__dock",
  )!;
  const oldHit = doc.elementFromPoint;
  let visible = true;
  try {
    const bounds = { x: 16, y: 16, width: 480, height: 650 };
    const dock = { x: 324, y: 620, width: 370, height: 40 };
    node.getBoundingClientRect = () =>
      new DOMRect(bounds.x, bounds.y, bounds.width, bounds.height);
    bar.getBoundingClientRect = () =>
      visible
        ? new DOMRect(dock.x, dock.y, dock.width, dock.height)
        : new DOMRect();
    doc.elementFromPoint = (x, y) =>
      visible && y > 620 && x > 324 ? bar.firstElementChild : node;
    await act(async () => nextFrame(0));
    expect(control).toHaveBeenLastCalledWith(
      "/p",
      "ticket",
      expect.objectContaining({
        type: "layout",
        ...bounds,
        clip: bounds,
        interactive: true,
        dock,
      }),
    );
    await act(async () => nextFrame(20));
    expect(control).toHaveBeenCalledTimes(1);
    // A hover or status change can alter the dock without moving it.
    await act(async () => {
      bar.firstElementChild!.setAttribute("data-pointer-hover", "");
    });
    await act(async () => nextFrame(40));
    expect(control).toHaveBeenCalledTimes(2);
    const hint = doc.createElement("span");
    hint.setAttribute("role", "tooltip");
    hint.getBoundingClientRect = () => new DOMRect(360, 580, 88, 28);
    await act(async () => {
      bar.append(hint);
    });
    await act(async () => nextFrame(50));
    expect(control).toHaveBeenLastCalledWith(
      "/p",
      "ticket",
      expect.objectContaining({
        interactive: true,
        dock,
        dockHint: { x: 360, y: 580, width: 88, height: 28 },
      }),
    );
    visible = false;
    await act(async () => nextFrame(60));
    expect(control).toHaveBeenCalledTimes(4);
    expect(control).toHaveBeenLastCalledWith(
      "/p",
      "ticket",
      expect.objectContaining({
        type: "layout",
        ...bounds,
        clip: bounds,
        interactive: true,
        dock: undefined,
      }),
    );
  } finally {
    doc.elementFromPoint = oldHit;
    view.unmount();
    vi.restoreAllMocks();
  }
});
