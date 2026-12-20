import {
  buildFailedGenerationTaskRecord,
  buildPendingGenerationTaskRecord,
} from "../generationTaskState";
import { buildDefaultGenerationRequest } from "../generatePromptRequest";
import { buildSelectedGenerationTask } from "../selectionState";
import { fireEvent, render, waitFor, within } from "@testing-library/react";
import {
  newElement,
  newEmbeddableElement,
  newImageElement,
} from "@excalidraw/element";
import type { FileId } from "@excalidraw/element/types";
import { expect, it, vi } from "vitest";
import { ProjectFileCard } from "./ProjectFileCard";
import {
  registerCanvasCardController,
  unregisterCanvasCardController,
  type CanvasCardController,
} from "./canvasFileCardRegistry";
import type { DesktopBridgeApi } from "../../shared/desktopBridgeTypes";
import { sourceLink } from "../../shared/linkedDirectories";
import {
  CanvasFileHudOverlay,
  getCanvasSelectionBounds,
  extractCanvasFileOverlayItems,
} from "./CanvasFileHudOverlay";

const viewport = {
  offsetLeft: 320,
  offsetTop: 46,
  width: 800,
  height: 600,
  scrollX: -20,
  scrollY: 10,
  zoom: 0.5,
};
const anchorCenter = (bar: HTMLElement) => {
  const style = bar.parentElement!.style;
  return (
    (parseFloat(style.getPropertyValue("--selection-left")) +
      parseFloat(style.getPropertyValue("--selection-right"))) /
    2
  );
};
const image = newImageElement({
  type: "image",
  fileId: "photo" as FileId,
  x: 600,
  y: 320,
  width: 240,
  height: 180,
});

function expectIconTools(bar: HTMLElement, labels: string[]) {
  const buttons = within(bar).getAllByRole("button");
  expect(buttons.map((button) => button.getAttribute("aria-label"))).toEqual(
    labels,
  );
  expect(bar.textContent).toBe("");
  for (const button of buttons) {
    expect(button.title).toBe(button.getAttribute("aria-label"));
    expect(button.querySelector('svg[aria-hidden="true"]')).toBeTruthy();
  }
}

it("groups split and quick look over a plain image, following moves, zoom and panning without embedded cards", () => {
  const open = vi.fn();
  const preview = vi.fn();
  const inspect = vi.fn();
  const renderHud = (x: number, view = viewport) => (
    <CanvasFileHudOverlay
      items={[]}
      onInspect={inspect}
      viewport={view}
      selectedIds={[image.id]}
      selectionBounds={getCanvasSelectionBounds([{ ...image, x }], [image.id])}
      onOpenAlongside={open}
      onQuickLook={preview}
    />
  );
  const view = render(renderHud(600));
  const bar = view.getByRole("toolbar");
  const tools = within(bar);
  expectIconTools(bar, ["在旁边打开", "快速预览", "检视"]);
  fireEvent.click(tools.getByRole("button", { name: "检视" }));
  expect(inspect).toHaveBeenCalledWith(image.id);
  expect(anchorCenter(bar)).toBe(670);
  expect(bar.parentElement!.style.top).toBe("143px");
  view.rerender(renderHud(400));
  expect(anchorCenter(bar)).toBe(570);
  view.rerender(renderHud(400, { ...viewport, zoom: 1, scrollY: -50 }));
  expect(anchorCenter(bar)).toBe(820);
  expect(bar.parentElement!.style.top).toBe("248px");
  fireEvent.click(tools.getByRole("button", { name: "在旁边打开" }));
  expect(open).toHaveBeenCalledWith([image.id]);
  fireEvent.click(tools.getByRole("button", { name: "快速预览" }));
  expect(preview).toHaveBeenCalledWith([image.id]);
  view.rerender(renderHud(-300));
  expect(view.queryByRole("toolbar")).toBeNull();
});

it("anchors one toolbar to both selected files, flipping below when the top is crowded", () => {
  const card = newEmbeddableElement({
    type: "embeddable",
    x: 100,
    y: 20,
    width: 200,
    height: 150,
    link: sourceLink(crypto.randomUUID()),
    customData: { presentationName: "B.jpg" },
  });
  const ids = [image.id, card.id];
  const open = vi.fn();
  const preview = vi.fn();
  const inspect = vi.fn();
  const view = render(
    <CanvasFileHudOverlay
      items={extractCanvasFileOverlayItems([card, image])}
      viewport={viewport}
      selectedIds={ids}
      selectionBounds={getCanvasSelectionBounds([card, image], ids)}
      onOpenAlongside={open}
      onInspect={inspect}
      onQuickLook={preview}
    />,
  );
  const bar = view.getByRole("toolbar");
  expectIconTools(bar, ["并排打开", "快速预览", "检视"]);
  fireEvent.click(within(bar).getByRole("button", { name: "检视" }));
  // Inspect the pair without replacing the selection with its first file.
  expect(inspect).toHaveBeenCalledWith();
  expect(anchorCenter(bar)).toBe(545);
  expect(Number.parseFloat(bar.parentElement!.style.top)).toBeGreaterThan(301);
  fireEvent.click(within(bar).getByRole("button", { name: "并排打开" }));
  expect(open).toHaveBeenCalledWith(ids);
  fireEvent.click(within(bar).getByRole("button", { name: "快速预览" }));
  expect(preview).toHaveBeenCalledWith(ids);
  expect(getCanvasSelectionBounds([card, image], [card.id])).toBeNull();
  expect(
    getCanvasSelectionBounds([card, { ...image, isDeleted: true }], ids),
  ).toBeNull();
});

it("keeps playback in the linked card while preview and double click open the viewer", async () => {
  const card = newEmbeddableElement({
    type: "embeddable",
    x: 120,
    y: 220,
    width: 440,
    height: 330,
    link: sourceLink(crypto.randomUUID()),
    customData: { presentationName: "demo.webm" },
  });
  const preview = vi.fn(),
    open = vi.fn(),
    inspect = vi.fn();
  const bridge = {
    accessDocument: async () => "corestudio-file://media/demo.webm",
  } as unknown as DesktopBridgeApi;
  const view = render(
    <>
      <ProjectFileCard
        id={card.id}
        project="/board"
        asset="demo.webm"
        name="demo.webm"
        externalHud
        editable={false}
        bridge={bridge}
        onPreview={preview}
        onSave={vi.fn()}
        onSaveInline={vi.fn()}
      />
      <CanvasFileHudOverlay
        items={extractCanvasFileOverlayItems([card])}
        viewport={viewport}
        selectedIds={[card.id]}
        onQuickLook={preview}
        onOpenAlongside={open}
        onInspect={inspect}
      />
    </>,
  );
  const video = await waitFor(() => {
    const node = view.container.querySelector("video");
    expect(node).toBeTruthy();
    return node!;
  });
  const play = vi.spyOn(video, "play").mockResolvedValue();
  const bar = view.getByRole("toolbar");
  const tools = within(bar);
  expectIconTools(bar, ["在旁边打开", "查看来源", "播放", "快速预览"]);
  const click = (name: string) =>
    fireEvent.click(tools.getByRole("button", { name }));
  click("播放");
  expectIconTools(bar, ["在旁边打开", "查看来源", "停止播放", "快速预览"]);
  expect(preview).not.toHaveBeenCalled();
  expect(play).toHaveBeenCalledOnce();
  expect(video.controls).toBe(true);
  click("停止播放");
  expect(video.controls).toBe(false);
  click("查看来源");
  expect(inspect).toHaveBeenCalledWith(card.id);
  click("在旁边打开");
  expect(open).toHaveBeenCalledWith([card.id]);
  click("快速预览");
  expect(preview).toHaveBeenCalledWith([card.id]);
  fireEvent.doubleClick(video);
  expect(preview).toHaveBeenCalledTimes(2);
});

it.each<{
  kind: CanvasCardController["kind"];
  interacting?: boolean;
  snapshotState?: CanvasCardController["snapshotState"];
  actions: string[];
}>([
  { kind: "html", actions: ["预览与交互"] },
  { kind: "markdown", actions: ["编辑 Markdown", "快速预览"] },
  { kind: "pdf", actions: ["快速预览"] },
  {
    kind: "video",
    snapshotState: "idle",
    actions: ["播放", "定格到画布", "快速预览"],
  },
  {
    kind: "video",
    snapshotState: "capturing",
    actions: ["播放", "定格中…", "快速预览"],
  },
  {
    kind: "video",
    snapshotState: "saved",
    actions: ["播放", "已定格", "快速预览"],
  },
])(
  "keeps $kind tools icon-only for $actions",
  ({ kind, interacting = false, snapshotState, actions }) => {
    const item = {
      id: "file",
      name: "demo",
      kind,
      x: 160,
      y: 230,
      width: 920,
      height: 620,
    };
    registerCanvasCardController(item.id, {
      ...item,
      running: false,
      interacting,
      fullscreen: false,
      snapshotState,
      capture: vi.fn(),
      enterInteractive: vi.fn(),
      exitInteractive: vi.fn(),
    });
    const view = render(
      <CanvasFileHudOverlay
        items={[item]}
        viewport={viewport}
        selectedIds={[item.id]}
        onOpenAlongside={vi.fn()}
        onQuickLook={vi.fn()}
      />,
    );
    try {
      const bar = view.getByRole("toolbar");
      expectIconTools(bar, ["在旁边打开", ...actions]);
      if (snapshotState === "capturing") {
        const busy = within(bar).getByRole("button", { name: "定格中…" });
        expect(busy).toBeDisabled();
        expect(busy).toHaveAttribute("aria-busy", "true");
      }
    } finally {
      view.unmount();
      unregisterCanvasCardController(item.id);
    }
  },
);

it("keeps retry and inspection on the failed slot, clear of the drawing toolbar", () => {
  const slot = newElement({
    type: "rectangle",
    x: 300,
    y: 160,
    width: 160,
    height: 160,
  });
  const label = newElement({
    type: "rectangle",
    x: 330,
    y: 218,
    width: 100,
    height: 40,
  });
  const request = buildDefaultGenerationRequest(null, null);
  const task = buildFailedGenerationTaskRecord({
    task: buildPendingGenerationTaskRecord({
      request,
      startedAt: "2026-12-20",
    }),
  });
  const tasks = new Map([
    [slot.id, task],
    [label.id, task],
  ]);
  const ids = [slot.id, label.id];
  expect(
    buildSelectedGenerationTask(
      { selectedElementIds: { [slot.id]: true, [image.id]: true } },
      tasks,
    ),
  ).toBeNull();
  expect(
    buildSelectedGenerationTask(
      { selectedElementIds: { [slot.id]: true, [label.id]: true } },
      tasks,
    ),
  ).toBe(task);
  const bounds = getCanvasSelectionBounds([slot, label], ids, true);
  const retry = vi.fn(),
    inspect = vi.fn();
  const { getByRole } = render(
    <CanvasFileHudOverlay
      items={[]}
      viewport={viewport}
      selectedIds={ids}
      selectionBounds={bounds}
      generation={{ retry }}
      onQuickLook={vi.fn()}
      onOpenAlongside={vi.fn()}
      onInspect={inspect}
    />,
  );
  const bar = getByRole("toolbar");
  expectIconTools(bar, ["重试生成", "检视"]);
  expect(anchorCenter(bar)).toBe(500);
  fireEvent.click(within(bar).getByRole("button", { name: "重试生成" }));
  expect(retry).toHaveBeenCalledOnce();
  fireEvent.click(within(bar).getByRole("button", { name: "检视" }));
  expect(inspect).toHaveBeenCalledWith();
});
