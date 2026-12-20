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

it("clips a live embedded page to its rail, tracks the fullscreen dock and detaches while hidden", async () => {
  const control = vi.fn().mockResolvedValue(undefined);
  let frame!: FrameRequestCallback;
  const root = document.createElement("div");
  const win = root.ownerDocument.defaultView!;
  vi.spyOn(win, "requestAnimationFrame").mockImplementation((cb) => {
    frame = cb;
    return 1;
  });
  const view = render(
    <div className="workspace-rail">
      <section className="workspace-panel">
        <div className="presentation-deck" data-embedded="true">
          <NativePresentationPage
            mode="fit"
            url="ticket"
            project="/p"
            asset="demo.html"
            control={control}
            interacting
            allowCover={false}
            onError={vi.fn()}
          />
        </div>
      </section>
    </div>,
    { container: root },
  );
  const doc = root.ownerDocument;
  const previous = doc.elementFromPoint;
  const node = root.querySelector<HTMLElement>(".html-presentation__native")!;
  const deck = root.querySelector<HTMLElement>(".presentation-deck")!;
  const layout = (extend: object) =>
    expect(control).toHaveBeenCalledWith(
      "/p",
      "ticket",
      expect.objectContaining({ type: "layout", ...extend }),
    );
  try {
    node.getBoundingClientRect = () => new DOMRect(120, 90, 480, 480);
    root.firstElementChild!.getBoundingClientRect = () =>
      new DOMRect(220, 60, 480, 580);
    doc.elementFromPoint = () => node;
    await act(async () => frame(0));
    layout({
      interactive: true,
      clip: { x: 220, y: 90, width: 380, height: 480 },
    });
    // Image detail is local to the adjacent grid. Only a window-wide
    // overlay should temporarily detach this native view.
    const overlay = doc.createElement("div");
    overlay.className = "image-browse-detail-backdrop";
    doc.body.append(overlay);
    try {
      control.mockClear();
      await act(async () => frame(5));
      expect(control).not.toHaveBeenCalled();
      overlay.setAttribute("aria-modal", "true");
      await act(async () => frame(10));
      layout({ interactive: false });
      control.mockClear();
      overlay.remove();
      await act(async () => frame(15));
      layout({ interactive: true });
    } finally {
      overlay.remove();
    }
    control.mockClear();
    const dock = doc.createElement("div");
    dock.className = "presentation-deck__dock";
    dock.getBoundingClientRect = () => new DOMRect(230, 490, 220, 40);
    await act(async () => {
      deck.setAttribute("data-embedded", "false");
      deck.append(dock);
    });
    await act(async () => frame(20));
    layout({
      interactive: true,
      clip: { x: 120, y: 90, width: 480, height: 480 },
      dock: { x: 230, y: 490, width: 220, height: 40 },
    });
    control.mockClear();
    await act(async () => {
      dock.remove();
      deck.setAttribute("data-embedded", "true");
      deck.parentElement!.setAttribute("inert", "");
    });
    await act(async () => frame(40));
    layout({ interactive: false, dock: undefined });
    expect(control).toHaveBeenCalledTimes(1);
  } finally {
    view.unmount();
    doc.elementFromPoint = previous;
    vi.restoreAllMocks();
  }
});
