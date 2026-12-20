import { act, fireEvent, render, waitFor } from "@testing-library/react";
import { it, expect, vi } from "vitest";
import type { DesktopBridgeApi } from "../../shared/desktopBridgeTypes";
import type { PresentationEvent } from "../../shared/htmlPresentation";
import { linkedAsset, sourceLink } from "../../shared/linkedDirectories";
import { newEmbeddableElement } from "@excalidraw/element";
import {
  PresentationDeck,
  deckSlides,
  type OpenLinkedPreview,
} from "./PresentationDeck";
import { extractCanvasFileOverlayItems } from "./CanvasFileHudOverlay";
it("uses the same deck and HUD for each referenced file without a raw path", () => {
  const id = crypto.randomUUID();
  const el = newEmbeddableElement({
    type: "embeddable",
    x: 0,
    y: 0,
    width: 320,
    height: 200,
    link: sourceLink(id),
    customData: { presentationName: "试装.jpg" },
  });
  expect(deckSlides([el], () => "-")).toMatchObject([
    { kind: "image", name: "试装.jpg", asset: linkedAsset(id) },
  ]);
  expect(extractCanvasFileOverlayItems([el])).toMatchObject([
    { kind: "image", name: "试装.jpg", sourceId: id },
  ]);
});
it("marks only previewed results read, defers source changes during a live demonstration and navigates to the next file", async () => {
  const listeners = new Set<(e: PresentationEvent) => void>();
  const open = vi.fn(async () => "ticket");
  const read = vi.fn();
  const a = crypto.randomUUID(),
    b = crypto.randomUUID();
  let move!: (point: { x: number; y: number } | null) => void;
  const bridge = {
    onPresentationPointer: (listener: typeof move) => {
      move = listener;
      return () => {};
    },
    openHtmlPresentation: open,
    onHtmlPresentationEvent: (listener: (e: PresentationEvent) => void) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    accessDocument: async () => "试装说明",
    presentationSurface: async () => undefined,
    setPresentationFullscreen: async () => {},
  } as unknown as DesktopBridgeApi;
  let preview: OpenLinkedPreview | null = null;
  const view = render(
    <PresentationDeck
      project="/p"
      disabled
      bridge={bridge}
      registerLinkedPreview={(fn) => {
        preview = fn;
      }}
      onSourcePreview={read}
      getSlides={() => []}
      original={async () => undefined}
    />,
  );
  const dialog = view.container.querySelector("dialog")!;
  dialog.showModal = () => dialog.setAttribute("open", "");
  dialog.close = () => dialog.removeAttribute("open");
  act(() =>
    preview!(
      [
        { id: a, kind: "html", asset: linkedAsset(a), name: "演示.html" },
        { id: b, kind: "markdown", asset: linkedAsset(b), name: "说明.md" },
      ],
      a,
    ),
  );
  await waitFor(() => expect(open).toHaveBeenCalledTimes(1));
  expect(read).toHaveBeenCalledWith([a]);
  act(() =>
    listeners.forEach((fn) => fn({ type: "changed", asset: linkedAsset(a) })),
  );
  expect(open).toHaveBeenCalledTimes(1);
  const footer = dialog.querySelector(".presentation-deck__stage-footer")!;
  expect(footer.getAttribute("data-collapsed")).toBe("false");
  for (const button of footer.querySelectorAll("button")) {
    expect(button.querySelector('svg[aria-hidden="true"]')).toBeTruthy();
    expect(button.getAttribute("aria-label")).toBeTruthy();
    expect(button.textContent).toBe("");
  }
  fireEvent.click(view.getByRole("button", { name: "稍后" }));
  expect(footer.getAttribute("data-collapsed")).toBe("true");
  expect(view.queryByRole("button", { name: "稍后" })).toBeNull();
  expect(open).toHaveBeenCalledTimes(1);
  act(() =>
    listeners.forEach((fn) => fn({ type: "changed", asset: linkedAsset(a) })),
  );
  expect(footer.getAttribute("data-collapsed")).toBe("true");
  const doc = dialog.ownerDocument;
  const win = doc.defaultView!;
  const originalHitTest = doc.elementFromPoint;
  try {
    const refresh = view.getByRole("button", { name: "刷新演示" });
    doc.elementFromPoint = () => refresh;
    act(() => move({ x: win.innerWidth / 2, y: win.innerHeight - 2 }));
    expect(footer.getAttribute("data-collapsed")).toBe("false");
    expect(refresh).toHaveAttribute("data-pointer-hover");
    fireEvent.click(refresh);
    act(() => move(null));
  } finally {
    doc.elementFromPoint = originalHitTest;
  }
  await waitFor(() => expect(open).toHaveBeenCalledTimes(2));
  expect(footer.getAttribute("data-collapsed")).toBe("true");
  fireEvent.keyDown(dialog, { key: "ArrowRight" });
  await view.findByText("试装说明");
  expect(read).toHaveBeenLastCalledWith([b]);
});

it("lets reviewers add the visible results without leaving the preview, then skip duplicates when comparing", async () => {
  const a = crypto.randomUUID(),
    b = crypto.randomUUID();
  const slides = [a, b].map((id, i) => ({
    id,
    kind: "text" as const,
    asset: linkedAsset(id),
    name: "方案" + i + ".txt",
  }));
  const placements = new Map<string, string[]>();
  const add = vi.fn(async (ids: string[]) => {
    for (const id of ids) placements.set(id, ["card"]);
    return true;
  });
  const bridge = {
    accessDocument: async (_project: string, asset: string) =>
      asset === linkedAsset(a) ? "方案甲" : "方案乙",
  } as unknown as DesktopBridgeApi;
  let preview!: OpenLinkedPreview;
  const view = render(
    <PresentationDeck
      bridge={bridge}
      project="/p"
      disabled
      registerLinkedPreview={(fn) => {
        if (fn) preview = fn;
      }}
      directoryActions={{ add, placements }}
      getSlides={() => []}
      original={async () => undefined}
    />,
  );
  const dialog = view.container.querySelector("dialog")!;
  dialog.showModal = () => dialog.setAttribute("open", "");
  dialog.close = () => dialog.removeAttribute("open");
  const browser = render(
    <section className="linked-browser">
      <input type="search" />
      <button key={a} data-source-row={a}>
        甲
      </button>
      <button data-source-row={b}>乙</button>
    </section>,
  );
  browser.getByText("甲").focus();
  act(() => preview(slides, a));
  await view.findByText("方案甲");
  // Viewing the first result removes it from the unread-only list.
  browser.rerender(
    <section className="linked-browser">
      <input type="search" />
      <button data-source-row={b}>乙</button>
    </section>,
  );
  fireEvent.click(view.getByRole("button", { name: "添加到画布" }));
  await waitFor(() => expect(add).toHaveBeenCalledWith([a]));
  expect(dialog.open).toBe(true);
  await view.findByRole("button", { name: "已在画布" });
  fireEvent.click(view.getByRole("button", { name: "并排对比" }));
  await view.findByText("方案乙");
  fireEvent.click(view.getByRole("button", { name: "添加到画布" }));
  await waitFor(() => expect(add).toHaveBeenLastCalledWith([b]));
  expect(
    (await view.findByRole("button", { name: "已在画布" })).hasAttribute(
      "disabled",
    ),
  ).toBe(true);
  expect(dialog.open).toBe(true);
  fireEvent.keyDown(dialog, { key: "Escape" });
  expect(dialog.open).toBe(false);
  expect(dialog.querySelectorAll("li")).toHaveLength(0);
  expect(browser.getByText("乙")).toHaveFocus();
});

it("does not clear unread files when a preview fails or when the user skips a loading file", async () => {
  const a = crypto.randomUUID(),
    b = crypto.randomUUID(),
    c = crypto.randomUUID();
  const slides = [a, b, c].map((id, i) => ({
    id,
    kind: "text" as const,
    asset: linkedAsset(id),
    name: "文件" + i + ".txt",
  }));
  let finish!: (value: string) => void;
  const loading = new Promise<string>((resolve) => {
    finish = resolve;
  });
  const read = vi.fn();
  const bridge = {
    accessDocument: async (_project: string, asset: string) => {
      if (asset === linkedAsset(a)) throw new Error("读取失败");
      if (asset === linkedAsset(b)) return loading;
      return "内容";
    },
  } as unknown as DesktopBridgeApi;
  let preview!: OpenLinkedPreview;
  const view = render(
    <PresentationDeck
      bridge={bridge}
      project="/p"
      disabled
      registerLinkedPreview={(fn) => {
        if (fn) preview = fn;
      }}
      onSourcePreview={read}
      getSlides={() => []}
      original={async () => undefined}
    />,
  );
  const dialog = view.container.querySelector("dialog")!;
  dialog.showModal = () => dialog.setAttribute("open", "");
  act(() => preview(slides, a));
  await view.findByText(/读取失败/);
  expect(read).not.toHaveBeenCalled();
  fireEvent.keyDown(dialog, { key: "ArrowRight" });
  fireEvent.keyDown(dialog, { key: "ArrowRight" });
  await view.findByText("内容");
  await act(async () => {
    finish("较早的内容");
    await loading;
  });
  expect(read).toHaveBeenCalledExactlyOnceWith([c]);
});

it("shows named icons, the active comparison mode and the pending canvas count", async () => {
  const ids = [crypto.randomUUID(), crypto.randomUUID()];
  const slides = ids.map((id) => ({
    id,
    name: id + ".png",
    kind: "image" as const,
    asset: linkedAsset(id),
  }));
  const add = vi.fn(async () => false);
  let preview!: OpenLinkedPreview;
  const view = render(
    <PresentationDeck
      bridge={
        {
          linkedPreview: async () => "data:image/png;base64,AA==",
        } as unknown as DesktopBridgeApi
      }
      project="/p"
      disabled
      registerLinkedPreview={(fn) => {
        if (fn) preview = fn;
      }}
      directoryActions={{ add, placements: new Map() }}
      getSlides={() => []}
      original={async () => undefined}
    />,
  );
  const dialog = view.container.querySelector("dialog")!;
  dialog.showModal = () => dialog.setAttribute("open", "");
  await act(async () => preview(slides, ids[0], true));
  const button = (name: string) => view.getByRole("button", { name });
  const names = ["单页", "并排对比", "拉帘对比", "添加到画布 × 2", "退出"];
  for (const name of names) {
    const action = button(name);
    expect(action).toHaveAttribute("aria-label", name);
    expect(action.querySelector('svg[aria-hidden="true"]')).toBeTruthy();
    expect(action.textContent).toBe(name === names[3] ? "×2" : "");
  }
  expect(button("并排对比")).toHaveAttribute("aria-pressed", "true");
  expect(button("单页")).toHaveAttribute("aria-keyshortcuts", "1");
  expect(button("退出")).toHaveAttribute("aria-keyshortcuts", "Escape");
  // Wait before showing the first hint. Adjacent buttons reveal theirs immediately.
  vi.useFakeTimers();
  try {
    fireEvent.pointerOver(button("单页"));
    act(() => vi.advanceTimersByTime(180));
    expect(view.queryByRole("tooltip")).toBeNull();
    act(() => vi.advanceTimersByTime(350));
    expect(view.getByRole("tooltip")).toHaveTextContent("单页");
    expect(view.getByRole("tooltip").querySelector("kbd")).toHaveTextContent(
      "1",
    );
    fireEvent.pointerOver(button("拉帘对比"));
    expect(view.getByRole("tooltip")).toHaveTextContent("拉帘对比");
    fireEvent.pointerDown(button("拉帘对比"));
    expect(view.queryByRole("tooltip")).toBeNull();
  } finally {
    vi.useRealTimers();
  }
  fireEvent.keyDown(dialog, { key: "1", metaKey: true });
  expect(button("并排对比")).toHaveAttribute("aria-pressed", "true");
  // Replacing the arrange form or disabling the last navigation button can
  // leave keyboard focus on the document body until the user clicks again.
  fireEvent.keyDown(dialog.ownerDocument.body, { key: "1" });
  expect(button("单页")).toHaveAttribute("aria-pressed", "true");
  expect(button("下一项")).toHaveAttribute("aria-keyshortcuts", "ArrowRight");
  fireEvent.keyDown(dialog, { key: "3" });
  const slider = view.getByRole("slider");
  expect(fireEvent.keyDown(slider, { key: "ArrowRight" })).toBe(true);
  fireEvent.keyDown(slider, { key: "1" });
  expect(button("拉帘对比")).toHaveAttribute("aria-pressed", "true");
  fireEvent.keyDown(dialog, { key: "2" });
  expect(button("并排对比")).toHaveAttribute("aria-pressed", "true");
  // The canvas listens on the document and cancels Space to start panning.
  const pan = vi.fn((e: KeyboardEvent) => e.preventDefault());
  dialog.ownerDocument.addEventListener("keydown", pan);
  try {
    expect(fireEvent.keyDown(button("单页"), { code: "Space", key: " " })).toBe(
      true,
    );
    expect(pan).not.toHaveBeenCalled();
  } finally {
    dialog.ownerDocument.removeEventListener("keydown", pan);
  }
  expect(dialog.open).toBe(true);
  fireEvent.click(button("拉帘对比"));
  expect(button("拉帘对比")).toHaveAttribute("aria-pressed", "true");
  expect(button("并排对比")).toHaveAttribute("aria-pressed", "false");
  fireEvent.click(button("添加到画布 × 2"));
  expect(add).toHaveBeenCalledWith(ids);
  const retry = await view.findByRole("button", { name: "未能添加，重试" });
  expect(retry).toHaveAttribute("aria-label", "未能添加，重试");
  expect(retry.querySelector("svg")).toBeTruthy();
  expect(retry.textContent).toBe("");
});
