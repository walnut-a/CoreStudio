import { StrictMode } from "react";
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
import { PresentationDeck } from "./PresentationDeck";
import { ProjectFileCard } from "./ProjectFileCard";
import { CanvasFileHudOverlay } from "./CanvasFileHudOverlay";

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

it("returns pointer input to the canvas without restarting the page", async () => {
  const open = vi.fn(async () => "about:blank#play");
  const view = render(
    <HtmlPresentationCard
      name="Draft"
      asset="A"
      elementId="A"
      projectPath="/board"
      open={open}
    />,
  );
  const card = view.container.querySelector(".html-presentation")!;
  fireEvent(card, new Event("corestudio-file-activate"));
  await waitFor(() => expect(card.querySelector("iframe")).toBeTruthy());
  expect(card.getAttribute("data-interacting")).toBe("true");
  fireEvent.pointerDown(document.body);
  expect(card.getAttribute("data-interacting")).toBe("false");
  fireEvent(card, new Event("corestudio-file-activate"));
  expect(open).toHaveBeenCalledTimes(1);
  expect(card.getAttribute("data-interacting")).toBe("true");
});

it("starts the native page on demand, sends a snapshot to the canvas and closes only that playback", async () => {
  const capture = {
    dataUrl: "data:image/png;base64,AA==",
    width: 640,
    height: 400,
  };
  const surface = vi.fn(
    async (_project: string, _url: string, action: { type: string }) =>
      action.type === "capture" ? capture : undefined,
  );
  const snapshot = vi.fn(async () => {});
  const view = render(
    <HtmlPresentationCard
      name="part.html"
      projectPath="/board"
      asset="asset"
      open={async () => "ticket"}
      permissions={{ presentationSurface: surface }}
      onSnapshot={snapshot}
    />,
  );
  expect(surface).not.toHaveBeenCalled();
  fireEvent.click(view.getByText("运行"));
  await waitFor(() =>
    expect(surface).toHaveBeenCalledWith("/board", "ticket", {
      type: "start",
      asset: "asset",
    }),
  );
  fireEvent.click(view.getByText("定格到画布"));
  await waitFor(() => expect(snapshot).toHaveBeenCalledWith(capture));
  fireEvent.click(view.getByText("浮窗"));
  expect(surface).toHaveBeenCalledWith("/board", "ticket", { type: "popout" });
  fireEvent.click(view.getByText("停止"));
  expect(surface).toHaveBeenCalledWith("/board", "ticket", { type: "stop" });
});

it("plays an HTML slide when the deck mounts it under StrictMode", async () => {
  const view = render(
    <StrictMode>
      <HtmlPresentationCard
        autoRun
        name="review"
        asset="review"
        projectPath="/project"
        open={async () => "about:blank#slide"}
      />
    </StrictMode>,
  );
  await waitFor(() =>
    expect(view.container.querySelector("iframe")).toHaveAttribute(
      "src",
      "about:blank#slide",
    ),
  );
});

it("launches Quick Look on Space tap, respects Spacebar pan drag, and switches slides via keyboard or native navigate event", async () => {
  let deliver: ((event: PresentationEvent) => void) | undefined;
  const setPresentationFullscreen = vi.fn(async () => {});
  const bridge = {
    openHtmlPresentation: vi.fn(async () => "about:blank#html-slide"),
    setPresentationFullscreen,
    onHtmlPresentationEvent: (fn: (event: PresentationEvent) => void) => {
      deliver = fn;
      return () => {
        deliver = undefined;
      };
    },
  } as unknown as import("../../shared/desktopBridgeTypes").DesktopBridgeApi;
  const slides = [
    {
      id: "md-1",
      kind: "markdown" as const,
      asset: "",
      inline: "# First Note",
      name: "First Note",
      x: 0,
      y: 0,
    },
    {
      id: "html-1",
      kind: "html" as const,
      asset: "demo-1",
      name: "Live Demo",
      x: 500,
      y: 0,
    },
  ];
  const view = render(
    <PresentationDeck
      project="/board"
      bridge={bridge}
      getSlides={() => slides}
      getSelectedIds={() => ["md-1"]}
      original={async () => undefined}
    />,
  );
  const dialog = view.container.querySelector<HTMLDialogElement>("dialog")!;
  dialog.showModal = vi.fn(() => {
    dialog.setAttribute("open", "");
  });
  dialog.close = vi.fn(() => {
    dialog.removeAttribute("open");
  });

  // Holding Space + dragging canvas must NOT hijack Excalidraw Spacebar pan
  fireEvent.keyDown(window, { code: "Space" });
  fireEvent.pointerDown(window);
  fireEvent.keyUp(window, { code: "Space" });
  expect(dialog.showModal).not.toHaveBeenCalled();

  // Clean tap on Space launches Quick Look directly on selected slide
  fireEvent.keyDown(window, { code: "Space" });
  fireEvent.keyUp(window, { code: "Space" });
  expect(dialog.showModal).toHaveBeenCalledTimes(1);
  expect(dialog.getAttribute("data-playing")).toBe("true");
  expect(view.getByText("1 / 2")).toBeTruthy();

  // ArrowRight switches to the live HTML slide
  fireEvent.keyDown(dialog, { key: "ArrowRight" });
  await waitFor(() => expect(view.getByText("2 / 2")).toBeTruthy());
  await waitFor(() =>
    expect(dialog.querySelector("iframe")).toHaveAttribute(
      "src",
      "about:blank#html-slide",
    ),
  );

  // Native navigate event (Cmd/Ctrl+ArrowLeft inside WebContentsView) steps back
  act(() => {
    deliver?.({ type: "navigate", url: "about:blank#html-slide", delta: -1 });
  });
  await waitFor(() => expect(view.getByText("1 / 2")).toBeTruthy());
});

it("updates viewport ratio from segmented control in inspector", () => {
  const node = document.createElement("section");
  const onViewport = vi.fn();
  render(
    <PresentationInspectorHost.Provider value={{ id: "card-1", node }}>
      <HtmlPresentationCard
        elementId="card-1"
        asset="demo"
        name="Demo"
        projectPath="/board"
        viewport="auto"
        onViewport={onViewport}
      />
    </PresentationInspectorHost.Provider>,
  );
  fireEvent.click(within(node).getByRole("button", { name: "桌面" }));
  expect(onViewport).toHaveBeenCalledWith("desktop");
});

it("opens 2 selected images in side-by-side split compare and switches to curtain slider", async () => {
  const bridge = {
    setPresentationFullscreen: vi.fn(async () => {}),
  } as unknown as import("../../shared/desktopBridgeTypes").DesktopBridgeApi;
  const slides = [
    { id: "img-a", kind: "image" as const, asset: "a", name: "Concept A.png", x: 0, y: 0 },
    { id: "img-b", kind: "image" as const, asset: "b", name: "Concept B.png", x: 400, y: 0 },
  ];
  const view = render(
    <PresentationDeck
      project="/board"
      bridge={bridge}
      getSlides={() => slides}
      getSelectedIds={() => ["img-a", "img-b"]}
      original={async (id) => ({
        fileId: id,
        mimeType: "image/png",
        dataBase64: "AA==",
        width: 100,
        height: 100,
        createdAt: "2026-12-06T00:00:00.000Z",
      })}
    />,
  );
  const dialog = view.container.querySelector<HTMLDialogElement>("dialog")!;
  dialog.showModal = vi.fn(() => dialog.setAttribute("open", ""));
  dialog.close = vi.fn(() => dialog.removeAttribute("open"));

  fireEvent.keyDown(window, { code: "Space" });
  fireEvent.keyUp(window, { code: "Space" });
  expect(dialog.querySelector(".presentation-deck__split")).toBeTruthy();
  expect(view.getByRole("button", { name: "拉帘对比" })).toBeTruthy();

  fireEvent.click(view.getByRole("button", { name: "拉帘对比" }));
  await waitFor(() =>
    expect(dialog.querySelector(".presentation-deck__curtain")).toBeTruthy(),
  );
  const slider = view.getByRole("slider", { name: "拖动对比滑块" });
  fireEvent.change(slider, { target: { value: "72" } });
  expect((slider as HTMLInputElement).value).toBe("72");
});

it("renders native video, audio, pdf, and text previews in ProjectFileCard", async () => {
  const accessDocument = vi.fn(async (_p: string, asset: string, action: string) =>
    action === "url" ? `corestudio-file://media/tok/${asset}` : '{"hello":1}',
  );
  const bridge = {
    accessDocument,
  } as unknown as import("../../shared/desktopBridgeTypes").DesktopBridgeApi;

  const videoView = render(
    <ProjectFileCard
      id="v1"
      project="/board"
      asset="files/00000000-0000-0000-0000-000000000001/spin.mp4"
      name="spin.mp4"
      bridge={bridge}
      editable
      onSaveInline={() => {}}
      onSave={() => {}}
    />,
  );
  await waitFor(() =>
    expect(videoView.container.querySelector("video")?.getAttribute("src")).toContain(
      "corestudio-file://media/tok/",
    ),
  );

  const pdfView = render(
    <ProjectFileCard
      id="p1"
      project="/board"
      asset="files/00000000-0000-0000-0000-000000000002/spec.pdf"
      name="spec.pdf"
      bridge={bridge}
      editable
      onSaveInline={() => {}}
      onSave={() => {}}
    />,
  );
  await waitFor(() =>
    expect(pdfView.container.querySelector("iframe")?.getAttribute("src")).toContain(
      "spec.pdf#toolbar=0&view=FitH",
    ),
  );

  const textView = render(
    <ProjectFileCard
      id="t1"
      project="/board"
      asset="files/00000000-0000-0000-0000-000000000003/bom.json"
      name="bom.json"
      bridge={bridge}
      editable
      onSaveInline={() => {}}
      onSave={() => {}}
    />,
  );
  await waitFor(() =>
    expect(textView.container.querySelector("pre")?.textContent).toBe(
      '{"hello":1}',
    ),
  );
});

it("opens small far-zoom HTML cards directly in fullscreen (Plan B) and renders screen-space HUD controls", async () => {
  const open = vi.fn(async () => "about:blank#plan-b");
  const fullscreenWindow = vi.fn(async () => {});
  const view = render(
    <>
      <HtmlPresentationCard
        elementId="html-far"
        externalHud
        name="g-demo.html"
        asset="g-demo"
        projectPath="/board"
        open={open}
        fullscreenWindow={fullscreenWindow}
      />
      <CanvasFileHudOverlay
        items={[
          {
            id: "html-far",
            kind: "html",
            name: "g-demo.html",
            x: 100,
            y: 200,
            width: 640,
            height: 400,
          },
        ]}
        viewport={{
          scrollX: 0,
          scrollY: 0,
          zoom: 0.24,
          offsetLeft: 0,
          offsetTop: 0,
          width: 1200,
          height: 800,
        }}
        selectedIds={["html-far"]}
      />
    </>,
  );
  const card = view.container.querySelector<HTMLDivElement>(".html-presentation")!;
  card.showPopover = vi.fn();
  card.hidePopover = vi.fn();
  card.getBoundingClientRect = () =>
    ({
      left: 24,
      top: 48,
      width: 154,
      height: 96,
      right: 178,
      bottom: 144,
      x: 24,
      y: 48,
      toJSON: () => ({}),
    }) as DOMRect;

  // Screen-space external label & far-zoom action bar are visible
  expect(view.getByText("g-demo.html")).toBeTruthy();
  const farBtn = view.getByRole("button", { name: "全屏交互" });
  expect(farBtn).toBeTruthy();

  // Double-clicking at 24% zoom triggers Plan B fullscreen + starts playback
  fireEvent(card, new Event("corestudio-file-activate"));
  await waitFor(() => expect(card.showPopover).toHaveBeenCalledOnce());
  expect(fullscreenWindow).toHaveBeenCalledWith(true);
  await waitFor(() => expect(open).toHaveBeenCalledOnce());
});

it("edits loaded Markdown from the HUD and reopens the latest text on double-click", async () => {
  let source = "# Loaded";
  const bridge = {
    accessDocument: async () => source,
    saveMarkdown: async (
      _project: string,
      _asset: string,
      before: string,
      next: string,
    ) => {
      expect(before).toBe(source);
      source = next;
    },
  } as unknown as import("../../shared/desktopBridgeTypes").DesktopBridgeApi;
  const view = render(
    <>
      <ProjectFileCard
        id="md"
        project="/board"
        name="notes.md"
        asset="notes.md"
        editable
        externalHud
        bridge={bridge}
        onSaveInline={vi.fn()}
        onSave={vi.fn()}
      />
      <CanvasFileHudOverlay
        items={[
          {
            id: "md",
            kind: "markdown",
            name: "notes.md",
            x: 80,
            y: 100,
            width: 360,
            height: 222,
          },
        ]}
        viewport={{
          scrollX: 0,
          scrollY: 0,
          offsetLeft: 0,
          offsetTop: 0,
          width: 800,
          height: 600,
          zoom: 1,
        }}
        selectedIds={["md"]}
      />
    </>,
  );
  await view.findByText("Loaded");
  fireEvent.click(view.getByRole("button", { name: "编辑 Markdown" }));
  const editor = view.getByRole("textbox");
  expect(editor).toHaveValue("# Loaded");
  fireEvent.change(editor, { target: { value: "# Saved" } });
  fireEvent.keyDown(editor, { key: "Enter", metaKey: true });
  fireEvent.doubleClick(await view.findByText("Saved"));
  expect(view.getByRole("textbox")).toHaveValue("# Saved");
});
