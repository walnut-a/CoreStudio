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

it("tells viewers how to play HTML when the embedded Board has no desktop player", () => {
  const view = render(
    <HtmlPresentationCard
      elementId="board-card"
      name="Review.html"
      asset="presentation-review.html"
      projectPath="/temporary"
    />,
  );
  expect(view.getByText("在 CoreStudio 桌面端打开演示")).toBeTruthy();
  expect(view.queryByText("双击或按空格交互")).toBeNull();
});

it("keeps canvas HTML static, opens preview and reserves popout for fullscreen", async () => {
  const open = vi.fn(async ({ asset }: { asset: string }) => "ticket#" + asset);
  const surface = vi.fn(async () => undefined);
  const onOpenFullscreen = vi.fn();
  const node = document.createElement("section");
  const view = render(
    <PresentationInspectorHost.Provider value={{ id: "html-1", node }}>
      <HtmlPresentationCard
        elementId="html-1"
        externalHud
        name="g-demo.html"
        asset="g-demo"
        projectPath="/board"
        open={open}
        permissions={{ presentationSurface: surface }}
        onOpenFullscreen={onOpenFullscreen}
      />
      <CanvasFileHudOverlay
        items={[
          {
            id: "html-1",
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
        selectedIds={["html-1"]}
        onQuickLook={onOpenFullscreen}
      />
    </PresentationInspectorHost.Provider>,
  );
  const card = view.container.querySelector<HTMLDivElement>(".html-presentation")!;
  // Never mounts a live iframe or WebContentsView on the canvas
  expect(card.querySelector("iframe")).toBeNull();
  expect(card.getAttribute("data-interacting")).toBe("false");
  expect(open).not.toHaveBeenCalled();

  // Screen-space label & preview toolbar are rendered
  expect(view.getByText("g-demo.html")).toBeTruthy();
  fireEvent.click(view.getByRole("button", { name: "预览与交互" }));
  expect(onOpenFullscreen).toHaveBeenCalledWith(["html-1"]);

  // Double-clicking the canvas card routes to the same unified fullscreen layer
  fireEvent(card, new Event("corestudio-file-activate"));
  expect(onOpenFullscreen).toHaveBeenCalledTimes(2);

  expect(view.queryByRole("button", { name: "浮窗" })).toBeNull();
  expect(within(node).queryByRole("button", { name: "浮窗" })).toBeNull();
  expect(surface).not.toHaveBeenCalled();

  // Inspector primary action also routes to the unified fullscreen layer
  fireEvent.click(within(node).getByRole("button", { name: "预览与交互" }));
  expect(onOpenFullscreen).toHaveBeenCalledTimes(3);
});

it("explains blocked resources on the fullscreen HTML stage and reloads when that asset's access changes", async () => {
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
      autoRun
      hideChrome
      permissions={bridge}
      asset="A"
      projectPath="/project"
      name="demo"
      open={open}
    />,
  );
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
});

it("exposes snapshot and popout in PresentationDeck dock for live HTML slides and closes fullscreen on popout", async () => {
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
  const bridge = {
    openHtmlPresentation: vi.fn(async () => "ticket"),
    presentationSurface: surface,
    setPresentationFullscreen: vi.fn(async () => {}),
  } as unknown as import("../../shared/desktopBridgeTypes").DesktopBridgeApi;
  const view = render(
    <PresentationDeck
      project="/board"
      bridge={bridge}
      onSnapshot={snapshot}
      getSlides={() => [
        {
          id: "html-1",
          kind: "html" as const,
          asset: "asset",
          name: "part.html",
          x: 0,
          y: 0,
        },
      ]}
      getSelectedIds={() => ["html-1"]}
      original={async () => undefined}
    />,
  );
  const dialog = view.container.querySelector<HTMLDialogElement>("dialog")!;
  dialog.showModal = vi.fn(() => dialog.setAttribute("open", ""));
  dialog.close = vi.fn(() => dialog.removeAttribute("open"));

  // Space opens unified fullscreen stage and starts native surface
  fireEvent.keyDown(window, { code: "Space" });
  fireEvent.keyUp(window, { code: "Space" });
  await waitFor(() =>
    expect(surface).toHaveBeenCalledWith("/board", "ticket", {
      type: "start",
      asset: "asset",
    }),
  );

  // Capture to canvas from bottom dock
  const snapBtn = await view.findByRole("button", { name: "定格到画布" });
  fireEvent.click(snapBtn);
  await waitFor(() =>
    expect(snapshot).toHaveBeenCalledWith(
      expect.objectContaining({ id: "html-1", name: "part.html" }),
      capture,
    ),
  );
  await waitFor(() =>
    expect(view.getByRole("button", { name: "已定格" })).toHaveAttribute(
      "data-snapshot-state",
      "saved",
    ),
  );

  const canvas = document.createElement("div");
  canvas.className = "excalidraw-container";
  view.container.appendChild(canvas);
  const focus = vi.spyOn(canvas, "focus");
  // Pop out promotes live surface into standalone window and exits fullscreen
  fireEvent.click(view.getByRole("button", { name: "浮窗" }));
  await waitFor(() =>
    expect(surface).toHaveBeenCalledWith("/board", "ticket", {
      type: "popout",
      asset: "asset",
      title: "part.html",
    }),
  );
  await waitFor(() => expect(dialog.close).toHaveBeenCalledTimes(1));
  fireEvent(dialog, new Event("close"));
  expect(focus).not.toHaveBeenCalled();
  expect(bridge.setPresentationFullscreen).toHaveBeenLastCalledWith(false, "popout");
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

  expect(view.queryByRole("button", { name: "速览与演示" })).toBeNull();
  expect(dialog).toBeEmptyDOMElement();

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
  expect(within(dialog).queryByRole("button", { name: "编排顺序" })).toBeNull();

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
  fireEvent.keyDown(dialog, { key: "Escape" });
  expect(dialog).not.toHaveAttribute("open");
  expect(dialog).toBeEmptyDOMElement();
});

it("keeps canvas selection and re-opens HTML Quick Look on Space after Esc exit", async () => {
  let deliver: ((event: PresentationEvent) => void) | undefined;
  const setPresentationFullscreen = vi.fn(async () => {});
  const bridge = {
    openHtmlPresentation: vi.fn(async () => "about:blank#html-reopen"),
    setPresentationFullscreen,
    onHtmlPresentationEvent: (fn: (event: PresentationEvent) => void) => {
      deliver = fn;
      return () => {
        deliver = undefined;
      };
    },
  } as unknown as import("../../shared/desktopBridgeTypes").DesktopBridgeApi;
  let selectedIds = ["html-1"];
  // Simulate Excalidraw's bubble-phase Escape handler clearing selection.
  const excalidrawEscape = (event: KeyboardEvent) => {
    if (event.key === "Escape") {
      selectedIds = [];
    }
  };
  window.addEventListener("keydown", excalidrawEscape);
  try {
    const view = render(
      <>
        <div className="excalidraw-container" tabIndex={0} />
        <PresentationDeck
          project="/board"
          bridge={bridge}
          getSlides={() => [
            {
              id: "html-1",
              kind: "html" as const,
              asset: "demo-1",
              name: "Live Demo",
              x: 0,
              y: 0,
            },
          ]}
          getSelectedIds={() => selectedIds}
          original={async () => undefined}
        />
      </>,
    );
    const canvas = view.container.querySelector<HTMLElement>(
      ".excalidraw-container",
    )!;
    const dialog = view.container.querySelector<HTMLDialogElement>("dialog")!;
    dialog.showModal = vi.fn(() => {
      dialog.setAttribute("open", "");
    });
    dialog.close = vi.fn(() => {
      dialog.removeAttribute("open");
    });

    // 1. Space opens Quick Look on HTML slide
    fireEvent.keyDown(window, { code: "Space" });
    fireEvent.keyUp(window, { code: "Space" });
    expect(dialog.showModal).toHaveBeenCalledTimes(1);
    await waitFor(() =>
      expect(dialog.querySelector("iframe")).toHaveAttribute(
        "src",
        "about:blank#html-reopen",
      ),
    );

    // 2. Escape closes Quick Look without leaking to Excalidraw (selection kept)
    fireEvent.keyDown(dialog, { key: "Escape" });
    expect(dialog.close).toHaveBeenCalledTimes(1);
    expect(selectedIds).toEqual(["html-1"]);
    expect(document.activeElement).toBe(canvas);

    // 3. Pressing Space again immediately re-opens Quick Look
    fireEvent.keyDown(window, { code: "Space" });
    fireEvent.keyUp(window, { code: "Space" });
    expect(dialog.showModal).toHaveBeenCalledTimes(2);
    expect(dialog.getAttribute("data-playing")).toBe("true");

    // Chromium queues the previous close event until after the next showModal.
    fireEvent(dialog, new Event("close"));
    expect(dialog.getAttribute("data-playing")).toBe("true");

    // 4. Native WebContentsView Escape IPC also exits and allows Space reopen
    await waitFor(() => expect(deliver).toBeDefined());
    act(() => {
      deliver?.({ type: "escape", url: "about:blank#html-reopen" });
    });
    expect(dialog.close).toHaveBeenCalledTimes(2);
    expect(document.activeElement).toBe(canvas);
    fireEvent.keyDown(window, { code: "Space" });
    fireEvent.keyUp(window, { code: "Space" });
    expect(dialog.showModal).toHaveBeenCalledTimes(3);
  } finally {
    window.removeEventListener("keydown", excalidrawEscape);
  }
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

it("quick-looks two selected images one at a time without entering comparison mode", async () => {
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
  expect(await view.findByAltText("Concept A.png")).toBeTruthy();
  expect(view.queryByAltText("Concept B.png")).toBeNull();
  expect(view.queryByRole("button", { name: "拉帘对比" })).toBeNull();
  for (const key of ["1", "2", "3"]) {
    expect(fireEvent.keyDown(dialog, { key })).toBe(true);
  }
  fireEvent.keyDown(dialog, { key: "ArrowRight" });
  expect(await view.findByAltText("Concept B.png")).toBeTruthy();
  expect(view.queryByAltText("Concept A.png")).toBeNull();
});

it("renders native video, audio, pdf, and text previews in ProjectFileCard", async () => {
  const accessDocument = vi.fn(
    async (_p: string, asset: string, action: string) =>
      action === "thumbnail"
        ? "data:image/png;base64,AA=="
        : action === "url"
        ? `corestudio-file://media/tok/${asset}`
        : '{"hello":1}',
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

  expect(videoView.container.querySelector("video")).toHaveAttribute(
    "controlslist",
    "nofullscreen",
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
  expect(await pdfView.findByAltText("spec.pdf")).toHaveAttribute(
    "src",
    "data:image/png;base64,AA==",
  );
  expect(pdfView.container.querySelector("iframe")).toBeNull();
  expect(accessDocument).not.toHaveBeenCalledWith(
    "/board",
    expect.stringContaining("spec.pdf"),
    "url",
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

it("grants a missing project image from the fullscreen deck", async () => {
  const listeners = new Set<(event: PresentationEvent) => void>();
  const access = vi.fn(async () => ({
    local: false,
    network: false,
    wasm: false,
    bundled: false,
    imageIds: [],
  }));
  const bridge = {
    openHtmlPresentation: async () => "about:blank#photo",
    htmlPresentationAccess: access,
    onHtmlPresentationEvent: (fn: (event: PresentationEvent) => void) => {
      listeners.add(fn);
      return () => listeners.delete(fn);
    },
  } as unknown as import("../../shared/desktopBridgeTypes").DesktopBridgeApi;
  const view = render(
    <PresentationDeck
      project="/board"
      bridge={bridge}
      images={[{ id: "photo", name: "Reference.png" }]}
      getSlides={() => [
        { id: "slide", kind: "html", asset: "demo", name: "Demo" },
      ]}
      getSelectedIds={() => ["slide"]}
      original={async () => undefined}
    />,
  );
  const dialog = view.container.querySelector("dialog")!;
  dialog.showModal = () => dialog.setAttribute("open", "");
  fireEvent.keyDown(window, { code: "Space" });
  fireEvent.keyUp(window, { code: "Space" });
  await view.findByTitle("Demo");
  act(() =>
    listeners.forEach((fn) =>
      fn({
        type: "resource",
        url: "about:blank#photo",
        reason: "image",
        resource: "/project-images/photo",
      }),
    ),
  );
  fireEvent.click(view.getByRole("button", { name: "权限" }));
  fireEvent.click(view.getByText("画布图片授权"));
  const photo = view.getByLabelText("Reference.png");
  await waitFor(() => expect(photo).toBeEnabled());
  fireEvent.click(photo);
  expect(access).toHaveBeenCalledWith("/board", "demo", {
    permission: "images",
    imageIds: ["photo"],
  });
});

it("reveals the HTML dock at bottom center, tracks native hover and hides on leave", async () => {
  let move!: (point: { x: number; y: number } | null) => void;
  const off = vi.fn();
  const bridge = {
    onPresentationPointer: (fn: typeof move) => { move = fn; return off; },
    openHtmlPresentation: async () => "ticket",
    presentationSurface: async () => undefined,
    setPresentationFullscreen: async () => {},
  } as unknown as import("../../shared/desktopBridgeTypes").DesktopBridgeApi;
  const view = render(
    <PresentationDeck
      project="/board"
      bridge={bridge}
      onSnapshot={async () => {}}
      getSlides={() => [{ id: "a", kind: "html", asset: "asset", name: "g-demo.html" }]}
      getSelectedIds={() => ["a"]}
      original={async () => undefined}
    />,
  );
  view.container.classList.add("excalidraw-container");
  view.container.tabIndex = -1;
  const dialog = view.container.querySelector("dialog")!;
  dialog.showModal = () => dialog.setAttribute("open", "");
  dialog.close = () => dialog.removeAttribute("open");
  fireEvent.keyDown(window, { code: "Space" });
  fireEvent.keyUp(window, { code: "Space" });
  await view.findByRole("button", { name: "浮窗" });
  const buttons = Array.from(
    dialog.querySelectorAll<HTMLButtonElement>(
      ".presentation-deck__dock button",
    ),
  );
  expect(buttons.map((button) => button.getAttribute("aria-label"))).toEqual([
    "定格到画布",
    "浮窗",
    "退出",
  ]);
  expect(dialog.querySelector(".presentation-deck__dock-counter")).toBeNull();
  const hit = vi.fn();
  const original = document.elementFromPoint;
  document.elementFromPoint = hit;
  try {
    const footer = dialog.querySelector(".presentation-deck__stage-footer")!;
    const edge = { x: window.innerWidth / 2, y: window.innerHeight - 2 };
    expect(footer.getAttribute("data-collapsed")).toBe("true");
    act(() => move({ ...edge, x: window.innerWidth - 20 }));
    expect(footer.getAttribute("data-collapsed")).toBe("true");
    act(() => move(edge));
    expect(footer.getAttribute("data-collapsed")).toBe("false");
    const inside = { ...edge, y: edge.y - 45 };
    act(() => move(inside));
    expect(footer.getAttribute("data-collapsed")).toBe("false");
    for (const button of buttons) {
      hit.mockReturnValue(button);
      move(inside);
      expect(hit).toHaveBeenCalledWith(inside.x, inside.y);
      expect(Array.from(dialog.querySelectorAll("[data-pointer-hover]"))).toEqual(
        button.disabled ? [] : [button],
      );
    }
    act(() => move(null));
    expect(footer.getAttribute("data-collapsed")).toBe("true");
    expect(dialog.querySelector("[data-pointer-hover]")).toBeNull();
    act(() => move(edge));
    fireEvent.keyDown(window, { key: "Escape" });
    expect(view.container).toHaveFocus();
    expect(off).toHaveBeenCalledOnce();
    expect(buttons.some(b => b.hasAttribute("data-pointer-hover"))).toBe(false);
  } finally {
    document.elementFromPoint = original;
  }
});

it("offers the collected bundle in fullscreen without choosing the original folder or silently granting access", async () => {
  let deliver!: (event: PresentationEvent) => void;
  const access = vi.fn(async () => ({
    bundled: true,
    local: false,
    network: false,
    wasm: false,
    imageIds: [],
  }));
  const permissions = {
    onHtmlPresentationEvent: (fn: typeof deliver) => {
      deliver = fn;
      return () => {};
    },
    htmlPresentationAccess: access,
  };
  const view = render(
    <HtmlPresentationCard
      autoRun
      hideChrome
      permissions={permissions}
      asset="archived.html"
      projectPath="/project"
      name="archive"
      open={async () => "about:blank#archive"}
    />,
  );
  await waitFor(() =>
    expect(view.container.querySelector("iframe")?.src).toContain("#archive"),
  );
  act(() =>
    deliver({
      type: "resource",
      url: "about:blank#archive",
      reason: "local",
      resource: "/slides.css",
    }),
  );
  const button = await view.findByRole("button", {
    name: "允许加载项目内配套文件",
  });
  expect(access.mock.calls).toEqual([["/project", "archived.html"]]);
  fireEvent.click(button);
  expect(access).toHaveBeenLastCalledWith(
    "/project",
    "archived.html",
    { permission: "local", enabled: true },
    undefined,
  );
});
