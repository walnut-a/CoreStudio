import {
  render,
  fireEvent,
  renderHook,
  act,
  waitFor,
} from "@testing-library/react";
import { ImageBrowseView } from "./components/ImageBrowseView";
import { createImageAssetThumbnailStore } from "./imageAssetThumbnailStore";
import { LinkedDirectoryBrowser } from "./components/LinkedDirectoryBrowser";
import { LinkedFileCard, LinkedSources } from "./components/LinkedFileCard";
import { copy } from "./copy";
import { it, expect, vi } from "vitest";
import type { ExcalidrawImperativeAPI } from "@excalidraw/excalidraw/types";
import type { DesktopBridgeApi } from "../shared/desktopBridgeTypes";
import {
  defaultDirectoryRules,
  type LinkedDirectorySnapshot,
  type LinkedFile,
  sourceIdFromLink,
  linkedDragType,
} from "../shared/linkedDirectories";
import { buildLinkedBatch, placeLinkedBatch } from "./linkedScene";
import { useLinkedDirectories } from "./useLinkedDirectories";
import { extractCanvasFileOverlayItems } from "./components/CanvasFileHudOverlay";
const dir = "a";
const file: LinkedFile = {
  id: crypto.randomUUID(),
  rootId: dir,
  relative: "封面.jpg",
  kind: "image",
  status: "ready",
  revision: "1",
  size: 7,
  listed: true,
  pinned: true,
  modifiedAt: 0,
};
const snapshot: LinkedDirectorySnapshot = {
  roots: [
    {
      id: dir,
      name: "设计",
      status: "ready",
      linked: true,
      paused: false,
      rules: defaultDirectoryRules,
    },
  ],
  folders: [],
  files: [file],
};
const batch = buildLinkedBatch(snapshot, [file.id], []);
function setup() {
  const elements = placeLinkedBatch(
    placeLinkedBatch([], batch, { x: 1, y: 1 }),
    batch,
    { x: 5, y: 5 },
  );
  const api = {
    getSceneElementsIncludingDeleted: () => elements,
    getAppState: () => ({
      width: 600,
      height: 300,
      scrollX: 0,
      scrollY: 0,
      zoom: { value: 1 },
    }),
    updateScene: vi.fn(),
    setViewport: vi.fn(),
  };
  const apiRef = { current: api as unknown as ExcalidrawImperativeAPI };
  let changed!: (s: LinkedDirectorySnapshot) => void;
  const bridge = {
    linkedDirectories: vi.fn(async () => snapshot),
    collectLinkedFile: vi.fn(async () => ({ kind: "image", fileId: "copy" })),
    onLinkedChanges: (fn: typeof changed) => {
      changed = fn;
      return () => {};
    },
  } as unknown as DesktopBridgeApi;
  const notify = vi.fn(),
    hydrate = vi.fn(async (_id: string) => true);
  const items = extractCanvasFileOverlayItems(elements),
    selectedIds = [elements[0].id];
  const hook = renderHook(() =>
    useLinkedDirectories({
      project: "/p",
      bridge,
      apiRef,
      notify,
      hydrate,
      items,
      selectedIds,
      onRefresh: vi.fn(),
      onLocate: vi.fn(),
      returnCanvas: vi.fn(),
      getOffsets: () => ({ left: 36, top: 48, right: 336, bottom: 88 }),
    }),
  );
  return {
    hook,
    api,
    apiRef,
    bridge,
    notify,
    hydrate,
    elements,
    change: (s: LinkedDirectorySnapshot) => changed(s),
  };
}
it("copies only the selected placement, keeps the reference on hydration failure, and does not pan on directory updates", async () => {
  const { hook, api, hydrate, notify, change } = setup();
  await waitFor(() =>
    expect(hook.result.current.snapshot.files).toHaveLength(1),
  );
  act(() =>
    change({
      ...snapshot,
      files: [{ ...file, revision: "2", change: "modified" }],
    }),
  );
  expect(api.updateScene).not.toHaveBeenCalled();
  expect(api.setViewport).not.toHaveBeenCalled();
  hydrate.mockResolvedValueOnce(false);
  await act(() => hook.result.current.collect(false));
  expect(api.updateScene).not.toHaveBeenCalled();
  expect(notify).toHaveBeenCalled();
  await act(() => hook.result.current.collect(false));
  const next = api.updateScene.mock.calls[0][0].elements;
  expect(next[0]).toMatchObject({ type: "image", fileId: "copy" });
  expect(sourceIdFromLink(next[1].link)).toBe(file.id);
});
it("freezes a folder at drag start, ignores unknown drag tokens and pins only the selected sources", async () => {
  const { hook, api, bridge, change } = setup();
  await waitFor(() =>
    expect(hook.result.current.snapshot.files).toHaveLength(1),
  );
  const data = new Map<string, string>();
  const drag = {
    setData: (type: string, value: string) => data.set(type, value),
    getData: (type: string) => data.get(type),
    types: [linkedDragType],
  } as unknown as DataTransfer;
  expect(hook.result.current.acceptDrop(drag, { x: 0, y: 0 })).toBe(false);
  hook.result.current.startDrag(drag, [], [{ rootId: dir, relative: "" }]);
  act(() =>
    change({
      ...snapshot,
      files: [
        file,
        { ...file, id: crypto.randomUUID(), relative: "新文件.jpg" },
      ],
    }),
  );
  await act(async () => {
    expect(hook.result.current.acceptDrop(drag, { x: 0, y: 0 })).toBe(true);
  });
  await waitFor(() => expect(api.updateScene).toHaveBeenCalledTimes(1));
  expect(bridge.linkedDirectories).toHaveBeenCalledWith(
    "/p",
    { type: "pin", ids: [file.id] },
    undefined,
  );
  expect(api.updateScene.mock.calls[0][0].elements).toHaveLength(4);
  expect(api.setViewport).toHaveBeenCalledWith(
    expect.objectContaining({
      offsets: expect.objectContaining({ right: 336 }),
      fit: "scale-down",
    }),
  );
  expect(hook.result.current.acceptDrop(drag, { x: 0, y: 0 })).toBe(false);
});

it("browses before placement, previews on Space and cycles the placements from the sidebar", async () => {
  const { hook, elements } = setup();
  await waitFor(() =>
    expect(hook.result.current.snapshot.files).toHaveLength(1),
  );
  const linked = hook.result.current;
  const preview = vi.fn(),
    locate = vi.fn(),
    add = vi.fn(),
    openGrid = vi.fn();
  linked.preview.current = preview;
  const view = render(
    <LinkedDirectoryBrowser
      linked={{ ...linked, add, locate }}
      onGrid={openGrid}
    />,
  );
  const row = view
    .getByText("封面.jpg")
    .closest<HTMLElement>("[data-source-row]")!;
  fireEvent.click(row);
  fireEvent.keyDown(row, { key: " ", code: "Space" });
  expect(preview).toHaveBeenCalledWith(
    [expect.objectContaining({ id: file.id, name: "封面.jpg" })],
    file.id,
    false,
  );
  expect(add).not.toHaveBeenCalled();
  fireEvent.click(view.getByRole("button", { name: /已在画布.*2/ }));
  expect(locate).toHaveBeenCalledWith(file.id);
  fireEvent.click(view.getByRole("button", { name: /添加到画布/ }));
  expect(add).toHaveBeenCalledWith([file.id], []);
  fireEvent.click(view.getByRole("button", { name: /网格浏览/ }));
  expect(openGrid).toHaveBeenCalled();
  expect(elements).toHaveLength(2);
});
it("retains a cached image with its missing-source notice and does not leak data into the web renderer", async () => {
  const { hook } = setup();
  await waitFor(() =>
    expect(hook.result.current.snapshot.files).toHaveLength(1),
  );
  const linked = hook.result.current;
  const bridge = {
    ...linked.bridge,
    linkedPreview: vi.fn(async () => "data:image/png;base64,YQ=="),
  };
  const renderCard = (project: string | null) => (
    <LinkedSources.Provider
      value={{
        project,
        bridge,
        files: new Map([[file.id, { ...file, status: "missing" }]]),
      }}
    >
      <LinkedFileCard
        id="card"
        sourceId={file.id}
        onPreview={vi.fn()}
        onInspect={vi.fn()}
        renderHtml={() => null}
      />
    </LinkedSources.Provider>
  );
  const view = render(renderCard(null));
  expect(view.getByText("请在桌面端查看外部引用")).toBeTruthy();
  expect(bridge.linkedPreview).not.toHaveBeenCalled();
  view.rerender(renderCard("/p"));
  await view.findByText(/上次预览/);
  expect(view.getByText(/找不到原文件/)).toBeTruthy();
  expect(view.getByRole("img").getAttribute("src")).toContain("base64");
});

it("retains the latest text preview for pinned cards even when the thumbnail browser has never opened", async () => {
  const { hook } = setup();
  await waitFor(() =>
    expect(hook.result.current.snapshot.files).toHaveLength(1),
  );
  const linked = hook.result.current;
  const bridge = {
    ...linked.bridge,
    accessDocument: vi.fn(async () => "original"),
    linkedPreview: vi.fn(async () => "cached"),
  };
  const doc: LinkedFile = { ...file, kind: "markdown", relative: "方案.md" };
  const renderCard = (f: LinkedFile) => (
    <LinkedSources.Provider
      value={{ project: "/p", bridge, files: new Map([[file.id, f]]) }}
    >
      <LinkedFileCard
        id="doc"
        sourceId={file.id}
        onPreview={vi.fn()}
        onInspect={vi.fn()}
        renderHtml={() => null}
      />
    </LinkedSources.Provider>
  );
  const view = render(renderCard(doc));
  await view.findByText("original");
  expect(bridge.linkedPreview).toHaveBeenCalledWith("/p", file.id);
  view.rerender(renderCard({ ...doc, revision: "v2" }));
  await waitFor(() => expect(bridge.linkedPreview).toHaveBeenCalledTimes(2));
  view.rerender(renderCard({ ...doc, status: "missing" }));
  await view.findByText("cached");
});

it("keeps the actionable failure and omits Electron IPC details from copy notices", async () => {
  const { hook, notify, bridge } = setup();
  await waitFor(() =>
    expect(hook.result.current.snapshot.files).toHaveLength(1),
  );
  vi.mocked(bridge.collectLinkedFile!).mockRejectedValueOnce(
    new Error(
      "Error invoking remote method 'image-board:collect-linked-file': Error: 找不到原件",
    ),
  );
  await act(() => hook.result.current.collect(false));
  expect(notify).toHaveBeenCalledWith(
    "未复制，已保留原引用 · 封面.jpg · 找不到原件",
  );
});

it("closes directory settings with Escape inside a field without toggling the canvas", async () => {
  const { hook } = setup();
  await waitFor(() =>
    expect(hook.result.current.snapshot.files).toHaveLength(1),
  );
  const linked = hook.result.current;
  const view = render(
    <LinkedDirectoryBrowser
      linked={{ ...linked, view: { ...linked.view, scope: dir } }}
    />,
  );
  fireEvent.click(view.getByRole("button", { name: "管理目录" }));
  fireEvent.keyDown(view.getByLabelText("显示名称"), { key: "Escape" });
  expect(view.queryByLabelText("显示名称")).toBeNull();
});
it("allows all folders in a multi-drop to be associated explicitly", async () => {
  const { hook } = setup();
  await waitFor(() =>
    expect(hook.result.current.snapshot.files).toHaveLength(1),
  );
  const linked = hook.result.current,
    command = vi.fn(async () => snapshot);
  const view = render(
    <LinkedDirectoryBrowser linked={{ ...linked, command }} />,
  );
  const folders = [new File([], "素材"), new File([], "评审")];
  fireEvent.drop(view.container.querySelector(".linked-browser")!, {
    dataTransfer: { files: folders },
  });
  await waitFor(() => expect(command).toHaveBeenCalledTimes(2));
  expect(command).toHaveBeenLastCalledWith({ type: "link" }, folders[1]);
});

it("reports skipped locked references when collecting a mixed canvas", async () => {
  const { hook, api, notify, elements } = setup();
  await waitFor(() =>
    expect(hook.result.current.snapshot.files).toHaveLength(1),
  );
  elements[1] = { ...elements[1], locked: true };
  await act(() => hook.result.current.collect(true));
  const next = api.updateScene.mock.calls[0][0].elements;
  expect(next[0]).toMatchObject({ type: "image", fileId: "copy" });
  expect(sourceIdFromLink(next[1].link)).toBe(file.id);
  expect(notify).toHaveBeenCalledWith(
    expect.stringContaining(copy.linked.placementError),
  );
});

it("keeps the grid in place while adding from preview and does not add the same source twice", async () => {
  const { hook, api, elements, bridge } = setup();
  await waitFor(() =>
    expect(hook.result.current.snapshot.files).toHaveLength(1),
  );
  const empty: typeof elements = [];
  api.getSceneElementsIncludingDeleted = () => empty;
  await act(async () => {
    expect(await hook.result.current.addFromPreview([file.id])).toBe(true);
  });
  expect(api.updateScene).toHaveBeenCalledTimes(1);
  expect(api.setViewport).not.toHaveBeenCalled();
  empty.push(...api.updateScene.mock.calls[0][0].elements);
  await act(async () => {
    expect(await hook.result.current.addFromPreview([file.id])).toBe(true);
  });
  expect(api.updateScene).toHaveBeenCalledTimes(1);
  expect(bridge.linkedDirectories).toHaveBeenCalledTimes(2);
});
it("only clears updates from the directory selected in settings", async () => {
  const { hook, change, bridge } = setup();
  await waitFor(() =>
    expect(hook.result.current.snapshot.files).toHaveLength(1),
  );
  const second = { ...snapshot.roots[0], id: "b", name: "打样" };
  act(() =>
    change({
      ...snapshot,
      roots: [...snapshot.roots, second],
      files: [
        { ...file, change: "modified" },
        { ...file, rootId: "b", id: crypto.randomUUID(), change: "added" },
      ],
    }),
  );
  const linked = hook.result.current;
  const view = render(
    <LinkedDirectoryBrowser
      linked={{ ...linked, view: { ...linked.view, scope: dir } }}
    />,
  );
  fireEvent.click(view.getByRole("button", { name: "管理目录" }));
  fireEvent.click(view.getByRole("button", { name: "全部标为已读" }));
  await waitFor(() =>
    expect(bridge.linkedDirectories).toHaveBeenCalledWith(
      "/p",
      expect.objectContaining({ type: "read", ids: [file.id] }),
      undefined,
    ),
  );
});

it("only mounts nearby directory rows, keeps off-screen selections and restores the sidebar position", async () => {
  const { hook, change } = setup();
  await waitFor(() =>
    expect(hook.result.current.snapshot.files).toHaveLength(1),
  );
  const files = Array.from({ length: 360 }, (_, i) => ({
    ...file,
    id: crypto.randomUUID(),
    relative: `方案${i}.jpg`,
  }));
  act(() => change({ ...snapshot, files }));
  const linked = hook.result.current,
    add = vi.fn();
  const renderList = () =>
    render(<LinkedDirectoryBrowser linked={{ ...linked, add }} />);
  const view = renderList();
  const list = view.getByRole("listbox");
  expect(list.querySelectorAll("[data-source-row]").length).toBeLessThan(45);
  fireEvent.click(view.getByText("方案0.jpg"));
  fireEvent.scroll(list, { target: { scrollTop: 360 * 37 } });
  expect(view.queryByText("方案0.jpg")).toBeNull();
  const last = view.getByText("方案359.jpg");
  fireEvent.click(last, { shiftKey: true });
  fireEvent.click(view.getByRole("button", { name: "添加到画布" }));
  expect(add).toHaveBeenCalledWith(
    files.map((f) => f.id),
    [],
  );
  view.unmount();
  const again = renderList();
  expect(again.getByText("方案359.jpg")).toBeTruthy();
  fireEvent.keyDown(
    again.getByText("方案359.jpg").closest("[data-source-row]")!,
    { key: "ArrowUp" },
  );
  expect(
    again.getByText("方案358.jpg").closest("[data-source-row]"),
  ).toHaveFocus();
});
it("shows the containing folder for identically named matches inside one root", async () => {
  const { hook, change } = setup();
  await waitFor(() =>
    expect(hook.result.current.snapshot.files).toHaveLength(1),
  );
  act(() =>
    change({
      ...snapshot,
      files: ["试装", "定稿"].map((rel) => ({
        ...file,
        id: crypto.randomUUID(),
        relative: rel + "/封面.jpg",
      })),
    }),
  );
  const linked = hook.result.current;
  const view = render(
    <LinkedDirectoryBrowser
      linked={{
        ...linked,
        view: { ...linked.view, scope: dir, query: "封面" },
      }}
    />,
  );
  expect(view.getByText("设计/试装")).toBeTruthy();
  expect(view.getByText("设计/定稿")).toBeTruthy();
});
it("keeps the two-column thumbnail list bounded when selecting all files", async () => {
  const { hook, change } = setup();
  await waitFor(() =>
    expect(hook.result.current.snapshot.files).toHaveLength(1),
  );
  const files = Array.from({ length: 240 }, (_, i) => ({
    ...file,
    id: crypto.randomUUID(),
    relative: `图片${i}.jpg`,
  }));
  act(() => change({ ...snapshot, files }));
  const linked = hook.result.current,
    add = vi.fn();
  const view = render(
    <LinkedDirectoryBrowser
      linked={{ ...linked, view: { ...linked.view, thumbnails: true }, add }}
    />,
  );
  const list = view.getByRole("listbox");
  expect(list.querySelectorAll("[data-source-row]").length).toBeLessThan(50);
  fireEvent.keyDown(list, { key: "a", metaKey: true });
  fireEvent.click(view.getByRole("button", { name: "添加到画布" }));
  expect(add).toHaveBeenCalledWith(
    files.map((f) => f.id),
    [],
  );
});

it("returns to the same grid position and starts a filtered view at the top", async () => {
  const { hook, change } = setup();
  await waitFor(() =>
    expect(hook.result.current.snapshot.files).toHaveLength(1),
  );
  const files = Array.from({ length: 320 }, (_, i) => ({
    ...file,
    id: crypto.randomUUID(),
    relative: "图" + i + ".jpg",
  }));
  act(() => change({ ...snapshot, files }));
  const linked = hook.result.current;
  const store = createImageAssetThumbnailStore();
  const grid = (query = "") => (
    <LinkedDirectoryBrowser
      linked={{ ...linked, view: { ...linked.view, query } }}
      renderGrid={(items, collection) => (
        <ImageBrowseView
          items={items}
          collection={collection}
          imageRecords={{}}
          projectPath="/p"
          onCopyColor={vi.fn()}
          onCopyText={vi.fn()}
          thumbnailStore={store}
          onVisibleFileIdsChange={vi.fn()}
          readOriginal={vi.fn()}
          onBackToCanvas={vi.fn()}
          onLocateImage={vi.fn()}
        />
      )}
    />
  );
  const first = render(grid());
  const scroller = () => document.querySelector(".image-browse-grid")!;
  fireEvent.scroll(scroller(), { target: { scrollTop: 4300 } });
  expect(first.queryByText("图0.jpg")).toBeNull();
  first.unmount();
  const second = render(grid());
  expect(scroller().scrollTop).toBe(4300);
  expect(second.queryByText("图0.jpg")).toBeNull();
  second.rerender(grid("图1"));
  expect(scroller().scrollTop).toBe(0);
  expect(second.getByText("图1.jpg")).toBeTruthy();
});

it("uses free canvas space before placing a preview behind the side dock or bottom tools, even after panning", async () => {
  const { hook, change, bridge, api, elements } = setup();
  await waitFor(() =>
    expect(hook.result.current.snapshot.files).toHaveLength(1),
  );
  const files = [0, 1, 2].map((n) => ({
    ...file,
    id: crypto.randomUUID(),
    relative: n + ".jpg",
  }));
  const live = { ...snapshot, files };
  vi.mocked(bridge.linkedDirectories!).mockResolvedValue(live);
  act(() => change(live));
  const viewport = {
    width: 1470,
    height: 910,
    scrollX: 157,
    scrollY: -26,
    zoom: { value: 1 },
  };
  api.getAppState = () => viewport;
  let board: typeof elements = [];
  api.getSceneElementsIncludingDeleted = () => board;
  api.updateScene.mockImplementation(({ elements }) => {
    board = elements;
  });
  await act(async () => {
    expect(
      await hook.result.current.addFromPreview([files[0].id, files[1].id]),
    ).toBe(true);
  });
  const pair = board.slice();
  await act(async () => {
    expect(await hook.result.current.addFromPreview([files[2].id])).toBe(true);
  });
  expect(board).toHaveLength(3);
  expect(board.slice(0, 2)).toEqual(pair);
  for (const item of board) {
    expect(item.x + viewport.scrollX).toBeGreaterThanOrEqual(36);
    expect(item.y + viewport.scrollY).toBeGreaterThanOrEqual(48);
    expect(item.x + viewport.scrollX + item.width).toBeLessThanOrEqual(
      viewport.width - 336,
    );
    expect(item.y + viewport.scrollY + item.height).toBeLessThanOrEqual(
      viewport.height - 88,
    );
  }
  const sorted = board.slice().sort((a, b) => a.x - b.x);
  expect(sorted[1].x).toBeGreaterThan(sorted[0].x + sorted[0].width);
  expect(sorted[2].x).toBeGreaterThan(sorted[1].x + sorted[1].width);
  expect(api.setViewport).not.toHaveBeenCalled();
});
