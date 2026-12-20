import {
  act,
  fireEvent,
  render,
  within,
  waitFor,
} from "@testing-library/react";
import { it, expect, vi } from "vitest";
import { buildBrowseLayout } from "../imageBrowseModel";
import { createWorkspace } from "../workspace";
import { WorkspaceProvider } from "./Workspace";
import { ImageBrowseView, type BrowseCollection } from "./ImageBrowseView";
import { createImageAssetThumbnailStore } from "../imageAssetThumbnailStore";
import type { ImageBrowseItem } from "../imageBrowseModel";
import { copy } from "../copy";
import type { Slide } from "./PresentationDeck";

function setup() {
  const store = createImageAssetThumbnailStore();
  const dispatch = vi.fn(),
    preview = vi.fn(),
    drag = vi.fn(),
    cancel = vi.fn(),
    add = vi.fn(async () => true),
    locate = vi.fn(),
    read = vi.fn(async () => "data:image/png;base64,AA=="),
    originals = vi.fn();
  const draw = (
    ids: string[],
    status?: Pick<ImageBrowseItem, "unavailable" | "revision">,
  ) => {
    const items: ImageBrowseItem[] = ids.map((id) => ({
      title: id + ".file",
      fileId: id,
      source: "folder/" + id,
      sizeLabel: "",
      aspectRatio: 1,
      kind: id === "doc" ? "pdf" : "image",
      onBoard: id === "a",
      ...(id === "a" ? status : undefined),
    }));
    const collection: BrowseCollection = {
      paneId: "grid-2",
      scroll: { key: "items", initialTop: 0, remember: vi.fn() },
      toolbar: null,
      empty: "empty",
      slides: () =>
        new Map(
          items.map((item) => [
            item.fileId,
            {
              id: item.fileId,
              name: item.title,
              kind: item.kind,
              asset: "linked_" + item.fileId,
            } as Slide,
          ]),
        ),
      preview,
      startDrag: drag,
      cancelDrag: cancel,
      add,
      locate,
      open: vi.fn(),
      readImage: read,
      renderPreview: (item) => (
        <img alt={item.title} src="data:image/png;base64,AA==" />
      ),
    };
    return (
      <WorkspaceProvider
        workspace={{ state: createWorkspace(), dispatch }}
        roots={[]}
      >
        <section className="linked-browser linked-browser--grid">
          <ImageBrowseView
            items={items}
            embeddedInTopbar
            collection={collection}
            imageRecords={{}}
            projectPath="/p"
            onCopyColor={vi.fn()}
            onCopyText={vi.fn()}
            thumbnailStore={store}
            onVisibleFileIdsChange={vi.fn()}
            readOriginal={originals}
            onBackToCanvas={vi.fn()}
            onLocateImage={vi.fn()}
          />
        </section>
      </WorkspaceProvider>
    );
  };
  const view = render(draw(["a", "b", "c", "doc"]));
  const row = (id: string) => view.getByRole("option", { name: id + ".file" });
  const button = (name: string) => view.getByRole("button", { name });
  return {
    view,
    row,
    button,
    dispatch,
    drag,
    cancel,
    add,
    preview,
    read,
    originals,
    locate,
    update: (
      ids: string[],
      status?: Pick<ImageBrowseItem, "unavailable" | "revision">,
    ) => view.rerender(draw(ids, status)),
  };
}

it("keeps adjacent portraits selectable next to a panorama in a narrow split", () => {
  const mixed = [0.625, 4.27, 1, 0.85].map((aspectRatio, i) => ({
    fileId: String(i),
    title: String(i),
    sizeLabel: "",
    aspectRatio,
  }));
  const { tiles } = buildBrowseLayout(mixed, 329);
  expect(tiles[0].width).toBeGreaterThan(100);
  expect(tiles[1].top).toBeGreaterThan(tiles[0].top);
  for (const [i, tile] of tiles.entries()) {
    expect(tile.width / tile.height).toBeCloseTo(mixed[i].aspectRatio);
    expect(tile.width + tile.left).toBeLessThanOrEqual(329.01);
  }
  expect(tiles[2].height).toBe(tiles[3].height);
});

it("uses the detail in the current pane, with a fixed sequence and zoom handoff", async () => {
  const { view, row, dispatch, read, originals, update } = setup();
  expect(read).not.toHaveBeenCalled();
  fireEvent.click(row("a"));
  const detail = within(view.getByRole("dialog"));
  expect(read).toHaveBeenCalledWith("a");
  expect(originals).not.toHaveBeenCalled();
  update(["c", "a", "new", "b", "doc"]);
  fireEvent.click(detail.getByRole("button", { name: copy.browse.next }));
  fireEvent.click(detail.getByRole("button", { name: copy.browse.zoomIn }));
  fireEvent.click(detail.getByRole("button", { name: copy.workspace.add }));
  expect(view.queryByRole("dialog")).toBeNull();
  const open = dispatch.mock.calls.find(
    ([action]) => action.type === "open",
  )![0];
  expect(open.files.map((s: Slide) => s.id)).toEqual(["a", "b", "c", "doc"]);
  expect(open.ids).toEqual(["b"]);
  expect(open.files[1]).toMatchObject({ asset: "linked_b", imageZoom: 1.25 });
  await waitFor(() => expect(row("b")).toHaveFocus());
  fireEvent.click(row("a"));
  fireEvent.click(
    within(view.getByRole("dialog")).getByRole("button", {
      name: copy.browse.locateOnCanvas,
    }),
  );
  expect(view.queryByRole("dialog")).toBeNull();
});

it("fades the local tools between interactions and reveals them on pointer and keyboard input", async () => {
  const { view, row } = setup();
  vi.useFakeTimers();
  try {
    fireEvent.click(row("a"));
    const viewer = view.getByRole("dialog");
    const tools = within(viewer).getByRole("toolbar");
    await act(async () => {
      await vi.advanceTimersByTimeAsync(2500);
    });
    expect(tools).toHaveAttribute("data-idle", "true");
    fireEvent.pointerMove(viewer);
    expect(tools).toHaveAttribute("data-idle", "false");
    act(() => {
      vi.advanceTimersByTime(2500);
    });
    fireEvent.keyDown(viewer, { key: "Tab" });
    expect(tools).toHaveAttribute("data-idle", "false");
  } finally {
    vi.useRealTimers();
  }
});

it("labels the last decoded preview offline, then reads a replaced original in place", async () => {
  const { view, row, read, update } = setup();
  const ids = ["a", "b", "c", "doc"];
  fireEvent.click(row("a"));
  const viewer = within(view.getByRole("dialog"));
  const image = await viewer.findByAltText("a.file");
  await act(async () => fireEvent.load(image));
  fireEvent.click(viewer.getByRole("button", { name: copy.browse.zoomIn }));
  update(ids, { unavailable: copy.linked.sourceOffline });
  expect(viewer.getByRole("status")).toHaveTextContent("目录离线 · 上次预览");
  expect(read).toHaveBeenCalledOnce();
  expect(viewer.queryByRole("button", { name: copy.workspace.add })).toBeNull();
  update(ids, { revision: "new" });
  await waitFor(() => expect(read).toHaveBeenCalledTimes(2));
  const next = await waitFor(() => {
    const node = view.container.querySelector(
      ".image-browse-original__full--pending",
    );
    expect(node).toBeTruthy();
    return node!;
  });
  await act(async () => fireEvent.load(next));
  expect(viewer.queryByRole("status")).toBeNull();
  expect(next.closest("[data-zoom]")).toHaveAttribute("data-zoom", "1.25");
  expect(image).not.toBeInTheDocument();
});

it("keeps the selection after read failure and retries only the active original", async () => {
  const { view, row, read, add } = setup();
  read.mockRejectedValueOnce(new Error("offline"));
  fireEvent.click(row("b"));
  const viewer = within(view.getByRole("dialog"));
  expect(await viewer.findByRole("status")).toHaveTextContent(
    copy.browse.loadFailed + " · " + copy.linked.cached,
  );
  fireEvent.click(viewer.getByRole("button", { name: copy.browse.retry }));
  expect(await viewer.findByAltText("b.file")).toBeTruthy();
  expect(read.mock.calls).toEqual([["b"], ["b"]]);
  fireEvent.click(viewer.getByRole("button", { name: copy.browse.next }));
  expect(await viewer.findByAltText("c.file")).toBeTruthy();
  expect(add).not.toHaveBeenCalled();
});

it("opens and drags a selection in gallery order, keeps Space local and suppresses the post-drag click", () => {
  const { row, view, button, drag, cancel, dispatch, preview } = setup();
  fireEvent.click(
    within(row("c")).getByRole("button", { name: copy.workspace.add }),
    { metaKey: true },
  );
  fireEvent.click(row("a"), { ctrlKey: true });
  expect(view.queryByRole("dialog")).toBeNull();
  fireEvent.keyDown(row("c"), { key: " ", code: "Space" });
  expect(preview.mock.calls[0][0].map((s: Slide) => s.id)).toEqual(["a", "c"]);
  expect(dispatch).not.toHaveBeenCalled();
  const dataTransfer = new DataTransfer();
  fireEvent.dragStart(row("c"), { dataTransfer });
  expect(drag).toHaveBeenCalledWith(dataTransfer, ["a", "c"]);
  fireEvent.dragEnd(row("c"));
  expect(cancel).toHaveBeenCalled();
  fireEvent.click(row("c"));
  expect(view.queryByRole("dialog")).toBeNull();
  fireEvent.click(button(copy.workspace.pair));
  expect(dispatch).toHaveBeenCalledWith(
    expect.objectContaining({
      type: "open",
      ids: ["a", "c"],
      replace: "grid-2",
      files: expect.arrayContaining([expect.objectContaining({ id: "b" })]),
    }),
  );
  fireEvent.click(row("c"), { shiftKey: true });
  expect(row("b")).toHaveAttribute("aria-selected", "true");
});

it("adds missing files in place without changing the sequence or opening documents on first click", async () => {
  const { row, button, add, preview, dispatch } = setup();
  fireEvent.click(row("doc"));
  expect(preview).not.toHaveBeenCalled();
  await act(async () => fireEvent.click(button(copy.linked.place)));
  expect(add).toHaveBeenCalledWith(["doc"]);
  expect(dispatch).not.toHaveBeenCalled();
  fireEvent.doubleClick(row("doc"));
  expect(preview).toHaveBeenCalledWith(expect.any(Array), "doc");
});

it("uses actual thumbnail ratios and preserves the visible item when files arrive above it", () => {
  const { row, view, update } = setup();
  const img = within(row("a")).getByRole("img");
  Object.defineProperties(img, {
    naturalWidth: { value: 400 },
    naturalHeight: { value: 800 },
  });
  fireEvent.load(img);
  expect(
    parseFloat(row("a").style.width) / parseFloat(row("a").style.height),
  ).toBeCloseTo(0.5);
  const many = Array.from({ length: 150 }, (_, i) => String(i));
  update(many);
  const grid = view.container.querySelector(".image-browse-grid")!;
  fireEvent.scroll(grid, { target: { scrollTop: 1800 } });
  const first = Array.from(
    view.container.querySelectorAll<HTMLElement>("[data-source-row]"),
  ).find((node) => parseFloat(node.style.top) >= 1800)!;
  const offset = parseFloat(first.style.top) - grid.scrollTop;
  update(["one", "two", "three", "four", ...many]);
  expect(
    parseFloat(row(first.dataset.sourceRow!).style.top) - grid.scrollTop,
  ).toBeCloseTo(offset);
});
it("moves focus after the grid stops being inert on the closing animation", () => {
  const { row, view } = setup();
  fireEvent.click(row("a"));
  const detail = view.getByRole("dialog");
  fireEvent.keyDown(detail, { key: "ArrowRight" });
  fireEvent.keyDown(detail, { key: "Escape" });
  fireEvent.animationEnd(detail.querySelector(".image-browse-detail__media")!);
  expect(view.queryByRole("dialog")).toBeNull();
  expect(row("b")).toHaveFocus();
});
