import {
  render,
  fireEvent,
  renderHook,
  act,
  waitFor,
  within,
} from "@testing-library/react";
import { WorkspaceProvider } from "./components/Workspace";
import { createWorkspace, updateWorkspace, type GridPane } from "./workspace";
import { ImageBrowseView } from "./components/ImageBrowseView";
import { createImageAssetThumbnailStore } from "./imageAssetThumbnailStore";
import { useReducer, useState } from "react";
import { LinkedDirectorySettings } from "./components/LinkedDirectorySettings";
import { ApplicationSettingsDialog } from "./components/ApplicationSettingsDialog";
import { MaterialsBrowser } from "./components/MaterialsBrowser";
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
import {
  useLinkedDirectories,
  type LinkedController,
} from "./useLinkedDirectories";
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
it("freezes a folder at drag start, ignores unknown drag tokens and copies only the selected sources into the project", async () => {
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
  expect(bridge.collectLinkedFile).toHaveBeenCalledTimes(1);
  expect(bridge.collectLinkedFile).toHaveBeenCalledWith("/p", file.id);
  expect(bridge.linkedDirectories).not.toHaveBeenCalledWith(
    "/p",
    expect.objectContaining({ type: "pin" }),
    undefined,
  );
  const placed = api.updateScene.mock.calls[0][0].elements;
  expect(placed).toHaveLength(4);
  expect(placed[2]).toMatchObject({ type: "image", fileId: "copy" });
  expect(api.setViewport).toHaveBeenCalledWith(
    expect.objectContaining({
      offsets: expect.objectContaining({ right: 336 }),
      fit: "scale-down",
    }),
  );
  expect(hook.result.current.acceptDrop(drag, { x: 0, y: 0 })).toBe(false);
});

const store = createImageAssetThumbnailStore();
function renderGrid(
  items: import("./imageBrowseModel").ImageBrowseItem[],
  collection: import("./components/Gallery").BrowseCollection,
) {
  return (
    <ImageBrowseView
      items={items}
      collection={collection}
      embeddedInTopbar
      imageRecords={{}}
      projectPath="/p"
      onCopyText={vi.fn()}
      onCopyColor={vi.fn()}
      thumbnailStore={store}
      onVisibleFileIdsChange={vi.fn()}
      readOriginal={vi.fn()}
      onBackToCanvas={vi.fn()}
      onLocateImage={vi.fn()}
    />
  );
}
function Browser({
  linked,
  manage = vi.fn(),
}: {
  linked: LinkedController;
  manage?: (id?: string) => void;
}) {
  const [state, dispatch] = useReducer(
    updateWorkspace,
    undefined,
    createWorkspace,
  );
  return (
    <WorkspaceProvider workspace={{ state, dispatch }}>
      <MaterialsBrowser
        linked={linked}
        onManage={manage}
        pane={state.panes[1] as GridPane}
        project="/p"
        bridge={linked.bridge}
        items={[]}
        records={{}}
        onCanvas={new Set()}
        getSlides={() => []}
        preview={vi.fn()}
        notify={vi.fn()}
        actions={{
          add: vi.fn(),
          locate: vi.fn(),
          startDrag: vi.fn(),
          cancelDrag: vi.fn(),
        }}
        renderGrid={renderGrid}
      />
    </WorkspaceProvider>
  );
}
it("browses linked directories without binding canvas location and previews on Space", async () => {
  const { hook, elements } = setup();
  await waitFor(() =>
    expect(hook.result.current.snapshot.files).toHaveLength(1),
  );
  const linked = hook.result.current;
  const preview = vi.fn(),
    locate = vi.fn(),
    add = vi.fn();
  linked.preview.current = preview;
  const view = render(
    <LinkedDirectoryBrowser
      onManage={vi.fn()}
      linked={{ ...linked, addFromPreview: add, locate }}
      list
      renderGrid={renderGrid}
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
  );
  expect(add).not.toHaveBeenCalled();
  expect(locate).not.toHaveBeenCalled();
  expect(view.queryByText(/已选/)).toBeNull();
  expect(elements).toHaveLength(2);
});
it("opens the chosen files in list order without placing them, and limits Space to the focused file", async () => {
  const { hook } = setup();
  await waitFor(() =>
    expect(hook.result.current.snapshot.files).toHaveLength(1),
  );
  const linked = hook.result.current;
  const preview = vi.fn(),
    add = vi.fn(),
    dispatch = vi.fn();
  linked.preview.current = preview;
  const files = [
    file,
    { ...file, id: "two", relative: "B.jpg" },
    { ...file, id: "three", relative: "C.jpg" },
  ];
  const view = render(
    <WorkspaceProvider workspace={{ state: createWorkspace(), dispatch }}>
      <LinkedDirectoryBrowser
        onManage={vi.fn()}
        linked={{
          ...linked,
          addFromPreview: add,
          snapshot: { ...snapshot, files },
        }}
        list
        renderGrid={renderGrid}
      />
    </WorkspaceProvider>,
  );
  const rows = Array.from(
    view.container.querySelectorAll<HTMLElement>("[data-source-row]"),
  );
  expect(rows).toHaveLength(3);
  const ids = rows.map((row) => row.dataset.sourceRow);
  fireEvent.click(rows[1].querySelector(".workspace-open")!);
  expect(dispatch).toHaveBeenCalledWith(
    expect.objectContaining({ type: "open", ids: [ids[1]] }),
  );
  fireEvent.click(rows[2]);
  fireEvent.click(rows[0], { metaKey: true });
  fireEvent.keyDown(rows[0], { key: " ", code: "Space" });
  expect(preview).toHaveBeenCalledWith(
    [expect.objectContaining({ id: ids[0] })],
    ids[0],
  );
  fireEvent.click(within(rows[0]).getByRole("button", { name: "并排打开" }));
  expect(dispatch).toHaveBeenLastCalledWith({
    type: "open",
    files: [ids[0], ids[2]].map((id) => expect.objectContaining({ id })),
    ids: [ids[0], ids[2]],
    replace: "materials",
  });
  expect(add).not.toHaveBeenCalled();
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

it("switches sources and view in the same pane, keeping a single header and search query", async () => {
  const { hook } = setup();
  await waitFor(() =>
    expect(hook.result.current.snapshot.roots).toHaveLength(1),
  );
  const manage = vi.fn();
  const draw = () => <Browser linked={hook.result.current} manage={manage} />;
  const view = render(draw());
  const btn = (name: string) => view.getByRole("button", { name });
  const select = (name: string) => {
    fireEvent.click(btn("选择来源"));
    fireEvent.click(view.getByRole("menuitemradio", { name }));
    view.rerender(draw());
  };
  expect(view.getByText("项目素材")).toBeVisible();
  expect(view.queryByRole("searchbox")).toBeNull();
  select("设计");
  const panel = view.getByRole("region", { name: "素材浏览器" });
  fireEvent.click(btn("搜索素材"));
  fireEvent.change(view.getByRole("searchbox"), { target: { value: "封面" } });
  view.rerender(draw());
  fireEvent.keyDown(view.getByRole("searchbox"), { key: "Enter" });
  expect(btn("搜索素材")).toHaveAttribute("aria-pressed", "true");
  fireEvent.click(btn("打开画廊"));
  expect(view.getByRole("region", { name: "素材浏览器" })).toBe(panel);
  expect(view.getByRole("option", { name: "封面.jpg" })).toBeTruthy();
  fireEvent.click(btn("搜索素材"));
  expect(view.getByRole("searchbox")).toHaveValue("封面");
  fireEvent.keyDown(view.getByRole("searchbox"), { key: "Escape" });
  view.rerender(draw());
  expect(btn("搜索素材")).toHaveAttribute("aria-pressed", "false");
  fireEvent.click(btn("选择来源"));
  fireEvent.click(view.getByRole("menuitem", { name: "管理目录" }));
  expect(manage).toHaveBeenCalledWith(dir);
  expect(view.queryByLabelText("显示名称")).toBeNull();
  select("最近更新");
  select("全部目录");
  select("项目素材");
  fireEvent.click(btn("切换到列表"));
  expect(view.getByText("项目素材")).toBeVisible();
});

it("shows a project-scoped linked folders category and explains how to use it from Home", () => {
  const onCategoryChange = vi.fn();
  const props = {
    open: true,
    dirty: false,
    onCategoryChange,
    onDiscardChanges: vi.fn(),
    onClose: vi.fn(),
    generalContent: null,
    imageGenerationContent: null,
    agentIntegrationContent: null,
    aboutContent: null,
  };
  const view = render(
    <ApplicationSettingsDialog {...props} activeCategory="general" />,
  );
  fireEvent.click(view.getByRole("tab", { name: "帮助与快捷键" }));
  expect(onCategoryChange).toHaveBeenCalledWith("help");
  view.rerender(<ApplicationSettingsDialog {...props} activeCategory="help" />);
  const help = within(view.getByRole("tabpanel", { name: "帮助与快捷键" }));
  expect(help.getByText(/更多工具/)).toBeVisible();
  expect(help.getByText("Esc")).toBeVisible();
  fireEvent.click(view.getByRole("tab", { name: "关联目录" }));
  expect(onCategoryChange).toHaveBeenCalledWith("linked-directories");
  view.rerender(
    <ApplicationSettingsDialog
      {...props}
      activeCategory="linked-directories"
    />,
  );
  expect(view.getByRole("tabpanel", { name: "关联目录" })).toHaveTextContent(
    /先打开项目/,
  );
  expect(view.queryByRole("button", { name: "添加文件夹" })).toBeNull();
});
it("allows all folders in a multi-drop to be associated explicitly", async () => {
  const { hook } = setup();
  await waitFor(() =>
    expect(hook.result.current.snapshot.files).toHaveLength(1),
  );
  const linked = hook.result.current,
    command = vi.fn(async () => snapshot);
  const view = render(<Browser linked={{ ...linked, command }} />);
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

it("keeps the grid in place while adding independent copies from preview", async () => {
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
  expect(api.updateScene.mock.calls[0][0].elements[0]).toMatchObject({
    type: "image",
    fileId: "copy",
  });
  empty.push(...api.updateScene.mock.calls[0][0].elements);
  await act(async () => {
    expect(await hook.result.current.addFromPreview([file.id])).toBe(true);
  });
  expect(api.updateScene).toHaveBeenCalledTimes(2);
  expect(bridge.collectLinkedFile).toHaveBeenCalledTimes(2);
});
function SettingsHarness({
  linked,
  initialRootId,
}: {
  linked: ReturnType<typeof useLinkedDirectories>;
  initialRootId?: string;
}) {
  const [dirty, setDirty] = useState(false);
  const [open, setOpen] = useState(true);
  return (
    <ApplicationSettingsDialog
      open={open}
      activeCategory="linked-directories"
      dirty={dirty}
      onCategoryChange={vi.fn()}
      onDiscardChanges={() => setDirty(false)}
      onClose={() => setOpen(false)}
      generalContent={null}
      imageGenerationContent={null}
      agentIntegrationContent={null}
      aboutContent={null}
      linkedDirectoriesContent={
        <LinkedDirectorySettings
          linked={linked}
          initialRootId={initialRootId}
          projectName="支架项目"
          onDirtyChange={setDirty}
        />
      }
    />
  );
}

it("lists only linked folders, guards unsaved rules and saves to the selected project and folder", async () => {
  const { hook, change, bridge } = setup();
  await waitFor(() =>
    expect(hook.result.current.snapshot.roots).toHaveLength(1),
  );
  const second = {
    ...snapshot.roots[0],
    id: "b",
    name: "打样",
    path: "/data/打样",
  };
  act(() =>
    change({
      ...snapshot,
      roots: [
        ...snapshot.roots,
        second,
        { ...second, id: "c", name: "已移除", linked: false },
      ],
    }),
  );
  const view = render(<SettingsHarness linked={hook.result.current} />);
  expect(view.getByText(/支架项目/)).toBeTruthy();
  expect(view.getByText("设计")).toBeTruthy();
  expect(view.getByText("/data/打样")).toBeTruthy();
  expect(view.queryByText("已移除")).toBeNull();
  fireEvent.click(view.getByText("打样"));
  const name = view.getByLabelText("显示名称");
  fireEvent.change(name, { target: { value: "样品" } });
  const advanced = view.getByText("高级设置");
  expect(advanced.closest("details")).not.toHaveAttribute("open");
  fireEvent.click(advanced);
  fireEvent.change(view.getByLabelText("包含类型"), {
    target: { value: "png, jpg" },
  });
  fireEvent.click(view.getByLabelText("包含子目录"));
  fireEvent.keyDown(name, { key: "Escape" });
  expect(view.getByRole("alertdialog")).toBeTruthy();
  fireEvent.click(view.getByText(copy.applicationSettings.continueEditing));
  expect(name).toHaveValue("样品");
  fireEvent.click(view.getByRole("button", { name: "保存" }));
  await waitFor(() => expect(view.queryByLabelText("显示名称")).toBeNull());
  expect(bridge.linkedDirectories).toHaveBeenCalledWith(
    "/p",
    {
      type: "configure",
      rootId: "b",
      options: {
        name: "样品",
        rules: {
          ...defaultDirectoryRules,
          includeTypes: "png, jpg",
          recursive: false,
        },
      },
    },
    undefined,
  );
  fireEvent.keyDown(view.getByRole("dialog"), { key: "Escape" });
  expect(view.queryByRole("dialog")).toBeNull();
});

it("keeps management errors visible, preserves drafts and requires confirmation before unlinking", async () => {
  const { hook, bridge } = setup();
  await waitFor(() =>
    expect(hook.result.current.snapshot.roots).toHaveLength(1),
  );
  const view = render(
    <SettingsHarness linked={hook.result.current} initialRootId={dir} />,
  );
  fireEvent.change(view.getByLabelText("显示名称"), {
    target: { value: "新名称" },
  });
  vi.mocked(bridge.linkedDirectories!).mockRejectedValueOnce(
    new Error("目录不可用"),
  );
  fireEvent.click(view.getByRole("button", { name: "保存" }));
  expect(await view.findByText("目录不可用")).toBeTruthy();
  expect(view.getByLabelText("显示名称")).toHaveValue("新名称");
  fireEvent.click(view.getByText("返回目录列表"));
  fireEvent.click(view.getByText(copy.applicationSettings.discardChanges));
  fireEvent.click(view.getByText("设计"));
  expect(view.getByLabelText("显示名称")).toHaveValue("设计");
  fireEvent.click(view.getByRole("button", { name: "解除关联" }));
  expect(bridge.linkedDirectories).not.toHaveBeenCalledWith(
    "/p",
    { type: "unlink", rootId: dir },
    undefined,
  );
  fireEvent.click(view.getByRole("button", { name: "确认解除关联" }));
  await waitFor(() =>
    expect(bridge.linkedDirectories).toHaveBeenCalledWith(
      "/p",
      { type: "unlink", rootId: dir },
      undefined,
    ),
  );
});

it("accepts folders from Settings even before the first association and offers collection for remaining references", async () => {
  const { hook, change, bridge } = setup();
  await waitFor(() =>
    expect(hook.result.current.snapshot.roots).toHaveLength(1),
  );
  act(() => change({ roots: [], files: [], folders: [] }));
  const view = render(<SettingsHarness linked={hook.result.current} />);
  expect(view.getByRole("button", { name: "收集外部资源" })).toBeEnabled();
  fireEvent.click(view.getByRole("button", { name: "添加文件夹" }));
  await waitFor(() =>
    expect(bridge.linkedDirectories).toHaveBeenCalledWith(
      "/p",
      { type: "link" },
      undefined,
    ),
  );
  const folders = [new File([], "素材"), new File([], "输出")];
  fireEvent.drop(view.getByText(copy.linked.dropFolders), {
    dataTransfer: { files: folders },
  });
  await waitFor(() =>
    expect(bridge.linkedDirectories).toHaveBeenLastCalledWith(
      "/p",
      { type: "link" },
      folders[1],
    ),
  );
  expect(bridge.linkedDirectories).toHaveBeenCalledWith(
    "/p",
    { type: "link" },
    folders[0],
  );
});

it("keeps the editor read-only during unlink confirmation and does not reapply filters on a rename", async () => {
  const { hook, bridge } = setup();
  await waitFor(() =>
    expect(hook.result.current.snapshot.roots).toHaveLength(1),
  );
  const view = render(
    <SettingsHarness linked={hook.result.current} initialRootId={dir} />,
  );
  fireEvent.click(view.getByRole("button", { name: "解除关联" }));
  expect(view.getByLabelText("显示名称")).toBeDisabled();
  fireEvent.click(view.getByRole("button", { name: "取消" }));
  fireEvent.change(view.getByLabelText("显示名称"), {
    target: { value: "支架" },
  });
  fireEvent.click(view.getByRole("button", { name: "保存" }));
  await waitFor(() => expect(view.queryByLabelText("显示名称")).toBeNull());
  expect(bridge.linkedDirectories).toHaveBeenCalledWith(
    "/p",
    { type: "configure", rootId: dir, options: { name: "支架" } },
    undefined,
  );
});

it("does not present read management for either one folder or all folders", async () => {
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
  const view = render(
    <SettingsHarness linked={hook.result.current} initialRootId={dir} />,
  );
  expect(view.queryByText("全部标为已读")).toBeNull();
  fireEvent.click(view.getByText("返回目录列表"));
  expect(view.queryByText("全部标为已读")).toBeNull();
  expect(bridge.linkedDirectories).not.toHaveBeenCalledWith(
    "/p",
    expect.objectContaining({ type: "read" }),
    undefined,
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
    render(
      <LinkedDirectoryBrowser
        onManage={vi.fn()}
        linked={{ ...linked, addFromPreview: add }}
        list
        renderGrid={renderGrid}
      />,
    );
  const view = renderList();
  const list = view.getByRole("listbox");
  expect(list.querySelectorAll("[data-source-row]").length).toBeLessThan(45);
  fireEvent.click(view.getByText("方案0.jpg"));
  fireEvent.scroll(list, { target: { scrollTop: 360 * 72 } });
  expect(view.queryByText("方案0.jpg")).toBeNull();
  const last = view.getByText("方案359.jpg");
  fireEvent.click(last, { shiftKey: true });
  fireEvent.click(view.getAllByRole("button", { name: "添加到画布" })[0]);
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
      onManage={vi.fn()}
      linked={{
        ...linked,
        view: { ...linked.view, scope: dir, query: "封面" },
      }}
      list
      renderGrid={renderGrid}
    />,
  );
  expect(view.getByText("设计/试装")).toBeTruthy();
  expect(view.getByText("设计/定稿")).toBeTruthy();
});
it("keeps the gallery bounded when selecting all files", async () => {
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
      onManage={vi.fn()}
      linked={{ ...linked, addFromPreview: add }}
      renderGrid={renderGrid}
      list={false}
    />,
  );
  const list = view.getByRole("listbox");
  expect(list.querySelectorAll("[data-source-row]").length).toBeLessThan(50);
  fireEvent.keyDown(list, { key: "a", metaKey: true });
  fireEvent.click(view.getAllByRole("button", { name: "添加到画布" })[0]);
  expect(add).toHaveBeenCalledWith(
    files.map((f) => f.id),
    [],
  );
});

it("opens a linked image inside its gallery and reads external originals only on demand", async () => {
  const { hook, bridge } = setup();
  bridge.linkedPreview = vi.fn(async () => "data:image/png;base64,AA==");
  await waitFor(() =>
    expect(hook.result.current.snapshot.files).toHaveLength(1),
  );
  const linked = hook.result.current;
  const read = vi.fn(),
    dispatch = vi.fn();
  const view = render(
    <WorkspaceProvider workspace={{ state: createWorkspace(), dispatch }}>
      <LinkedSources.Provider
        value={{ bridge, project: "/p", files: linked.files }}
      >
        <LinkedDirectoryBrowser
          linked={linked}
          onManage={vi.fn()}
          list={false}
          renderGrid={(items, collection) => (
            <ImageBrowseView
              items={items}
              collection={collection}
              embeddedInTopbar
              imageRecords={{}}
              projectPath="/p"
              onCopyColor={vi.fn()}
              onCopyText={vi.fn()}
              thumbnailStore={createImageAssetThumbnailStore()}
              onVisibleFileIdsChange={vi.fn()}
              readOriginal={read}
              onBackToCanvas={vi.fn()}
              onLocateImage={vi.fn()}
            />
          )}
        />
      </LinkedSources.Provider>
    </WorkspaceProvider>,
  );
  const row = view.getByRole("option", { name: "封面.jpg" });
  expect(row.classList.contains("gallery-image")).toBe(true);
  expect(bridge.linkedPreview).not.toHaveBeenCalledWith("/p", file.id, true);
  fireEvent.click(row);
  expect(view.getByRole("dialog")).toBeTruthy();
  expect(bridge.linkedPreview).toHaveBeenCalledWith("/p", file.id, true);
  expect(read).not.toHaveBeenCalled();
  expect(dispatch).not.toHaveBeenCalledWith(
    expect.objectContaining({ type: "open" }),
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
      onManage={vi.fn()}
      linked={{ ...linked, view: { ...linked.view, query } }}
      list={false}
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
  expect(first.queryByRole("option", { name: "图0.jpg" })).toBeNull();
  first.unmount();
  const second = render(grid());
  expect(scroller().scrollTop).toBe(4300);
  expect(second.queryByRole("option", { name: "图0.jpg" })).toBeNull();
  second.rerender(grid("图1"));
  expect(scroller().scrollTop).toBe(0);
  expect(second.getByRole("option", { name: "图1.jpg" })).toBeTruthy();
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
