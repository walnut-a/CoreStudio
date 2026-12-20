import { useReducer } from "react";
import {
  act,
  fireEvent,
  render,
  waitFor,
  within,
} from "@testing-library/react";
import { expect, it, vi } from "vitest";
import { linkedAsset } from "../../shared/linkedDirectories";
import type { PresentationEvent } from "../../shared/htmlPresentation";
import type { DesktopBridgeApi } from "../../shared/desktopBridgeTypes";
import {
  createWorkspace,
  updateWorkspace,
  type WorkspaceController,
} from "../workspace";
import {
  WorkspaceRail,
  WorkspaceProvider,
  WorkspaceTools,
  WorkspacePanel,
} from "./Workspace";
import { WorkbenchTopbar } from "./WorkbenchTopbar";
import { workspaceLayout } from "../workspace";
import { createProjectRoom } from "../../../electron/room/projectRoom";
import { createProjectRoomClientController } from "../projectRoomClientController";
import { createImageAssetThumbnailStore } from "../imageAssetThumbnailStore";
import { ImageBrowseView } from "./ImageBrowseView";
import { PresentationDeck, type Slide } from "./PresentationDeck";

function setup() {
  let delivered: Slide[] = [];
  const getSlides = (): Slide[] => [
    ...delivered,
    { id: "demo", kind: "html", asset: "lesson.html", name: "Lesson" },
    { id: "a", kind: "text", asset: "a.txt", name: "A" },
    { id: "b", kind: "text", asset: "b.txt", name: "B" },
    { id: "c", kind: "text", asset: "c.txt", name: "C" },
  ];
  let panel!: WorkspaceController;
  let preview!: (ids: string[]) => void;
  const listeners = new Set<(event: PresentationEvent) => void>();
  const send = (event: PresentationEvent) =>
    act(() => {
      listeners.forEach((listener) => listener(event));
    });
  const bridge = {
    onHtmlPresentationEvent: (listener: (event: PresentationEvent) => void) => {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    openHtmlPresentation: vi.fn(async () => "about:blank#slide"),
    setPresentationFullscreen: vi.fn(async () => {}),
    accessDocument: vi.fn(
      async (_: string, asset: string) => asset + " content",
    ),
  } as unknown as DesktopBridgeApi;
  const original = vi.fn();
  function Harness() {
    const [state, dispatch] = useReducer(
      updateWorkspace,
      undefined,
      createWorkspace,
    );
    panel = { state, dispatch };
    return (
      <WorkspaceProvider workspace={panel}>
        <header>
          <WorkspaceTools />
        </header>
        <WorkspaceRail
          onCanvasMove={vi.fn()}
          panels={
            <PresentationDeck
              bridge={bridge}
              project="/project"
              original={original}
              placement={(file) =>
                file.kind === "html"
                  ? { onBoard: false, add: async () => true }
                  : undefined
              }
              getSlides={getSlides}
              registerQuickLook={(fn) => {
                if (fn) preview = fn;
              }}
            />
          }
        >
          <div>
            canvas editor
            {delivered.map((file) => (
              <span key={file.id}>{file.name}</span>
            ))}
          </div>
        </WorkspaceRail>
      </WorkspaceProvider>
    );
  }
  const view = render(<Harness />);
  const dialog = view.container.querySelector("dialog")!;
  dialog.showModal = () => dialog.setAttribute("open", "");
  dialog.close = () => dialog.removeAttribute("open");
  const click = (name: string) =>
    fireEvent.click(view.getByRole("button", { name }));
  return {
    view,
    bridge,
    click,
    dialog,
    send,
    updateBoard: (next: Slide[]) => {
      delivered = next;
      view.rerender(<Harness />);
    },
    dispatch: panel.dispatch,
    preview: (...ids: string[]) => act(() => preview(ids)),
    open: (ids: string[]) =>
      act(() => panel.dispatch({ type: "open", files: getSlides(), ids })),
    pane: (id: string) =>
      view.container.querySelector<HTMLElement>(
        '[data-workspace-id="' + id + '"]',
      )!,
  };
}

it("only offers minimized panels in the workspace toolbar", async () => {
  const { view, open, click, pane } = setup();
  const tools = within(view.getByRole("banner"));
  const actions = () =>
    tools
      .queryAllByRole("button")
      .map((button) => button.getAttribute("aria-label"));
  expect(actions()).toEqual([]);
  open(["a", "b"]);
  await view.findByText("b.txt content");
  expect(actions()).toEqual([]);
  click("收起 A");
  expect(actions()).toEqual(["恢复 A"]);
  click("收起 B");
  expect(actions()).toEqual(["恢复 A", "恢复 B"]);
  click("恢复 B");
  expect(pane("file-2")).not.toHaveAttribute("inert");
  expect(actions()).toEqual(["恢复 A"]);
  click("恢复 A");
  expect(actions()).toEqual([]);
});

it("dismisses the image detail when locating on the canvas or opening in a neighboring pane", () => {
  const locate = vi.fn(),
    dispatch = vi.fn();
  const view = render(
    <WorkspaceProvider workspace={{ state: createWorkspace(), dispatch }}>
      <ImageBrowseView
        embeddedInTopbar
        items={[{ fileId: "a", title: "A.png", sizeLabel: "", aspectRatio: 1 }]}
        imageRecords={{}}
        projectPath="/p"
        onCopyColor={vi.fn()}
        onCopyText={vi.fn()}
        thumbnailStore={createImageAssetThumbnailStore()}
        onVisibleFileIdsChange={vi.fn()}
        readOriginal={vi.fn(async () => undefined)}
        onBackToCanvas={vi.fn()}
        onLocateImage={locate}
      />
    </WorkspaceProvider>,
  );
  const open = () =>
    fireEvent.click(view.getByRole("button", { name: "A.png" }));
  open();
  fireEvent.click(view.getByRole("button", { name: "在画布中定位" }));
  expect(locate).toHaveBeenCalledWith("a");
  expect(view.queryByRole("dialog")).toBeNull();
  open();
  const dialog = view.getByRole("dialog");
  fireEvent.keyDown(dialog.ownerDocument.body, { key: "Escape" });
  expect(dialog).not.toHaveAttribute("data-motion", "closing");
  const detail = within(dialog);
  fireEvent.click(detail.getByRole("button", { name: "放大" }));
  fireEvent.click(detail.getByRole("button", { name: "在旁边打开" }));
  expect(view.queryByRole("dialog")).toBeNull();
  expect(dispatch).toHaveBeenCalledWith(
    expect.objectContaining({
      type: "open",
      ids: ["a"],
      files: [expect.objectContaining({ asset: "a", imageZoom: 1.25 })],
    }),
  );
});

it("retains the same live page from quick look to a pane, fullscreen, hide and restore", async () => {
  const { bridge, dialog, click, preview, pane } = setup();
  preview("demo");
  const frame = await waitFor(() => {
    const element = dialog.querySelector("iframe");
    expect(element).toBeTruthy();
    return element!;
  });
  fireEvent.click(within(dialog).getByRole("button", { name: "在旁边打开" }));
  expect(dialog.open).toBe(false);
  expect(pane("file-1")).toContainElement(frame);
  click("全屏");
  expect(dialog.open).toBe(true);
  expect(dialog).toContainElement(frame);
  fireEvent.keyDown(dialog, { key: "Escape" });
  expect(dialog.open).toBe(false);
  expect(
    within(pane("file-1")).getByRole("button", { name: "全屏" }),
  ).toHaveFocus();
  click("收起 Lesson");
  expect(pane("file-1")).toHaveAttribute("inert");
  click("恢复 Lesson");
  expect(pane("file-1")).toContainElement(frame);
  expect(bridge.openHtmlPresentation).toHaveBeenCalledOnce();
  expect(bridge.setPresentationFullscreen).toHaveBeenCalledTimes(4);
  click("关闭 Lesson");
  expect(frame.isConnected).toBe(false);
  expect(pane("canvas")).not.toHaveAttribute("inert");
});

it("applies an Agent room delivery without changing focus, live HTML or the open file", async () => {
  const { open, pane, bridge, updateBoard, view } = setup();
  const identity = {
    projectId: "project",
    canonicalProjectPath: "/project",
    roomId: "room",
    sessionEpoch: 1,
  };
  const room = createProjectRoom({
    identity,
    initialScene: { elements: [], sharedSceneConfig: {} },
    persistedSequence: 0,
    projectRevision: "v1",
  });
  const client = createProjectRoomClientController({
    projectPath: "/project",
    sessionId: "desktop",
    transport: {
      join: async () => ({
        sessionId: "desktop",
        snapshot: room.join({
          sessionId: "desktop",
          actorId: "desktop",
          displayLabel: "Desktop",
          role: "desktop-editor",
          transport: "ipc",
        }),
      }),
      subscribe: (listener) => room.subscribe(listener),
      leave: async (session) => room.leave(session),
      subscribeSnapshot: () => () => {},
      submitOperation: vi.fn(),
      requestResync: vi.fn(),
    },
    applyAuthoritativeScene: ({ elements }) =>
      updateBoard(
        elements.map((el) => ({
          id: el.id,
          name: String(el.name),
          inline: String(el.name),
          asset: "",
          kind: "markdown",
        })),
      ),
  });
  await act(async () => {
    await client.start();
  });
  try {
    open(["demo", "a"]);
    const first = pane("file-1");
    const second = pane("file-2");
    await view.findByText("a.txt content");
    const frame = first.querySelector("iframe")!;
    const next = within(second).getByRole("button", { name: "全屏" });
    next.focus();
    act(() => {
      room.join({
        sessionId: "writer",
        actorId: "agent",
        role: "agent-writer",
        displayLabel: "Agent",
        transport: "command",
      });
      room.applyAgentCommandOperation(
        "writer",
        {
          ...identity,
          operationId: "delivery",
          baseSequence: 0,
          elements: [
            {
              id: "new",
              name: "新讲稿",
              index: "a0",
              version: 1,
              versionNonce: 1,
              isDeleted: false,
            },
          ],
        },
        false,
        "new",
      );
    });
    expect(pane("canvas")).toContainElement(view.getByText("新讲稿"));
    expect(view.container.querySelectorAll(".workspace-panel")).toHaveLength(3);
    expect(first).toContainElement(frame);
    expect(bridge.openHtmlPresentation).toHaveBeenCalledOnce();
    expect(next).toHaveFocus();
    fireEvent.keyDown(second, { key: "ArrowRight" });
    expect(second).toContainElement(view.getByText("a.txt content"));
  } finally {
    await act(async () => {
      await client.stop();
    });
  }
});

it("keeps the current HTML revision and its neighbor when new project results arrive", async () => {
  const { open, pane, send, view, click, bridge } = setup();
  open(["demo", "a"]);
  const html = pane("file-1");
  const text = await view.findByText("a.txt content");
  const iframe = html.querySelector("iframe")!;
  send({ type: "changed", asset: "another.html" });
  expect(view.queryByRole("button", { name: "刷新演示" })).toBeNull();
  send({ type: "changed", asset: "lesson.html" });
  expect(bridge.openHtmlPresentation).toHaveBeenCalledOnce();
  click("稍后");
  send({ type: "changed", asset: "lesson.html" });
  expect(view.queryByRole("button", { name: "稍后" })).toBeNull();
  expect(html).toContainElement(iframe);
  expect(pane("file-2")).toContainElement(text);
  click("刷新演示");
  await waitFor(() =>
    expect(bridge.openHtmlPresentation).toHaveBeenCalledTimes(2),
  );
  expect(html.querySelector("iframe")).not.toBe(iframe);
  expect(pane("file-2")).toContainElement(text);
});

it("exits only the matching HTML fullscreen on a guest Escape and leaves all panes open", async () => {
  const { open, pane, send, view } = setup();
  open(["demo", "a"]);
  const html = pane("file-1");
  const text = await view.findByText("a.txt content");
  const guest = html.querySelector("iframe")!;
  const dialog = html.querySelector("dialog")!;
  expect(html.querySelector(".file-tools")).toBeNull();
  dialog.showModal = () => dialog.setAttribute("open", "");
  dialog.close = () => dialog.removeAttribute("open");
  fireEvent.click(within(html).getByRole("button", { name: "全屏" }));
  expect(
    dialog.querySelector(
      ".presentation-deck__dock .presentation-deck__add-preview",
    ),
  ).not.toBeNull();
  send({ type: "escape", url: "about:blank#other" });
  expect(dialog.open).toBe(true);
  send({ type: "escape", url: "about:blank#slide" });
  expect(dialog.open).toBe(false);
  send({ type: "escape", url: "about:blank#slide" });
  expect(pane("file-1")).toContainElement(guest);
  expect(pane("file-2")).toContainElement(text);
  expect(pane("canvas")).not.toHaveAttribute("inert");
});

it("uses the full rail when the narrower side is the only pane left", () => {
  const { dispatch, pane, open, click } = setup();
  open(["a"]);
  act(() =>
    dispatch({ type: "size", left: "canvas", right: "file-1", share: 0.72 }),
  );
  expect(Number(pane("canvas").style.flexGrow)).toBeGreaterThan(
    Number(pane("file-1").style.flexGrow),
  );
  act(() => dispatch({ type: "hide", id: "materials" }));
  click("收起 画布");
  expect(Number(pane("file-1").style.flexGrow)).toBeGreaterThanOrEqual(1);
  click("恢复 画布");
  expect(
    Number(pane("canvas").style.flexGrow) /
      Number(pane("file-1").style.flexGrow),
  ).toBeCloseTo(0.72 / 0.28);
});

it("does not change files on arrow keys and restores its neighbor in place without a modal", async () => {
  const { view, click, open, pane, bridge } = setup();
  open(["a", "b"]);
  const first = await view.findByText("a.txt content");
  expect(view.queryByRole("button", { name: "下一项" })).toBeNull();
  fireEvent.keyDown(pane("file-2").querySelector("dialog")!, {
    key: "ArrowRight",
  });
  expect(pane("file-2")).toContainElement(
    await view.findByText("b.txt content"),
  );
  expect(pane("file-1")).toContainElement(first);
  click("收起 A");
  click("恢复 A");
  expect(pane("file-1")).not.toHaveAttribute("inert");
  expect(pane("file-1")).toContainElement(first);
  expect(bridge.setPresentationFullscreen).not.toHaveBeenCalled();
});

it("shares image tools between panes and quick look and retains the inspector across fullscreen", async () => {
  const { view, dispatch, bridge, pane, click } = setup();
  const slides: Slide[] = ["A.png", "B.png"].map((name) => {
    const id = crypto.randomUUID();
    return {
      id,
      asset: linkedAsset(id),
      kind: "image",
      source: "目录/" + name,
      name,
    };
  });
  bridge.linkedPreview = vi.fn(async () => "data:image/png;base64,AA==");
  act(() =>
    dispatch({
      type: "open",
      files: slides.map((s, i) => ({ ...s, imageZoom: i ? 1 : 1.25 })),
      ids: [slides[0].id],
    }),
  );
  const panel = within(pane("file-1"));
  const pic = await panel.findByAltText("A.png");
  expect(pic.closest("[data-zoom]")).toHaveAttribute("data-zoom", "1.25");
  Object.defineProperties(pic, {
    naturalWidth: { value: 1280 },
    naturalHeight: { value: 800 },
  });
  await act(async () => fireEvent.load(pic));
  expect(panel.getByLabelText("原始尺寸")).toBeTruthy();
  fireEvent.click(panel.getByLabelText("属性"));
  expect(panel.getByText("1280 × 800 px")).toBeTruthy();
  expect(panel.getByText("目录/A.png")).toBeTruthy();
  expect(panel.queryByLabelText("下一项")).toBeNull();
  fireEvent.keyDown(pic, { key: "ArrowRight" });
  expect(panel.queryByText("目录/B.png")).toBeNull();
  expect(panel.getByText("1280 × 800 px")).toBeTruthy();
  click("全屏");
  expect(panel.getAllByRole("button", { name: "放大" })).toHaveLength(1);
  fireEvent.keyDown(view.container.querySelector("dialog[open]")!, {
    key: "Escape",
  });
  expect(panel.getByAltText("A.png").closest("[data-zoom]")).toHaveAttribute(
    "data-zoom",
    "1.25",
  );
  expect(bridge.linkedPreview).toHaveBeenCalledOnce();
});

it("leaves the zoom and decoded image intact when moving a quick look into a pane", async () => {
  const { dialog, bridge, updateBoard, preview, pane } = setup();
  const id = crypto.randomUUID();
  bridge.linkedPreview = vi.fn(async () => "data:image/png;base64,AA==");
  updateBoard([{ kind: "image", id, asset: linkedAsset(id), name: "A.png" }]);
  preview(id);
  const tools = within(dialog);
  const image = await tools.findByAltText("A.png");
  await act(async () => fireEvent.load(image));
  fireEvent.click(tools.getByRole("button", { name: "放大" }));
  fireEvent.click(tools.getByRole("button", { name: "在旁边打开" }));
  expect(pane("file-1")).toContainElement(image);
  expect(image.closest("[data-zoom]")).toHaveAttribute("data-zoom", "1.25");
  expect(bridge.linkedPreview).toHaveBeenCalledOnce();
});

it("reuses the loaded image for its minimized thumbnail without requesting it again", async () => {
  const { view, click, dispatch, bridge, pane } = setup();
  const id = crypto.randomUUID();
  bridge.linkedPreview = vi.fn(async () => "data:image/png;base64,AA==");
  act(() =>
    dispatch({
      type: "open",
      files: [
        {
          kind: "image",
          id,
          asset: linkedAsset(id),
          name: "A.png",
          source: "方案/A.png",
        },
      ],
      ids: [id],
    }),
  );
  const picture = await view.findByAltText("A.png");
  fireEvent.load(picture);
  fireEvent.doubleClick(picture);
  expect(picture.closest("[data-zoom]")).toHaveAttribute("data-zoom", "2");
  click("收起 A.png");
  const thumb = view.getByRole("button", { name: "恢复 A.png" });
  expect(thumb).toHaveAttribute("title", "方案/A.png");
  expect(thumb.querySelector("img")).toHaveAttribute(
    "src",
    picture.getAttribute("src"),
  );
  click("恢复 A.png");
  expect(pane("file-1")).toContainElement(picture);
  expect(picture.closest("[data-zoom]")).toHaveAttribute("data-zoom", "2");
  expect(bridge.linkedPreview).toHaveBeenCalledOnce();
});

it("distinguishes a project copy and a linked original with the same name when both are minimized", async () => {
  const { dispatch, view, pane } = setup();
  const files: Slide[] = [
    { kind: "text", id: "one", asset: "project/A.txt", name: "A.txt" },
    {
      kind: "text",
      id: "two",
      asset: "link",
      name: "A.txt",
      source: "试打/A.txt",
    },
  ];
  act(() => dispatch({ type: "open", files, ids: ["one", "two"] }));
  await view.findByText("project/A.txt content");
  for (const button of view.getAllByRole("button", { name: "收起 A.txt" })) {
    fireEvent.click(button);
  }
  const tools = within(view.getByRole("banner"));
  expect(tools.getAllByRole("button", { name: "恢复 A.txt" })).toHaveLength(2);
  fireEvent.click(tools.getByTitle("试打/A.txt"));
  expect(pane("file-2")).not.toHaveAttribute("inert");
  expect(pane("file-1")).toHaveAttribute("inert");
  expect(tools.getByRole("button", { name: "恢复 A.txt" })).toHaveAttribute(
    "title",
    "素材 / A.txt",
  );
});

it("leaves no restore entry after dismissing a temporary preview", async () => {
  const { preview, dialog, pane, view } = setup();
  preview("a");
  await view.findByText("a.txt content");
  fireEvent.keyDown(dialog, { key: "Escape" });
  expect(pane("file-1")).toBeFalsy();
  expect(within(view.getByRole("banner")).queryByRole("button")).toBeNull();
});

it("limits toolbar Quick Look to the chosen pair and leaves the canvas in place", async () => {
  const { preview, dialog, view, pane } = setup();
  preview("a", "c");
  await view.findByText("a.txt content");
  expect(within(dialog).queryByRole("button", { name: "编排顺序" })).toBeNull();
  expect(within(dialog).queryByRole("button", { name: "下一项" })).toBeNull();
  fireEvent.keyDown(dialog, { key: "ArrowRight" });
  expect(view.getByText("a.txt content")).toBeTruthy();
  fireEvent.keyDown(dialog, { key: "Escape" });
  expect(dialog.open).toBe(false);
  expect(pane("canvas")).not.toHaveAttribute("inert");
  preview("b");
  await view.findByText("b.txt content");
  expect(within(dialog).queryByRole("button", { name: "上一项" })).toBeNull();
});

it("keeps the project menu available and restores the material pane in its original view", () => {
  const menu = vi.fn();
  function Workbench() {
    const [raw, dispatch] = useReducer(
      updateWorkspace,
      undefined,
      createWorkspace,
    );
    const state = workspaceLayout(raw);
    return (
      <WorkspaceProvider workspace={{ state, dispatch }}>
        <WorkbenchTopbar
          projectName="试用项目"
          onFit={menu}
          onExport={vi.fn()}
          onSettings={vi.fn()}
          onCopyForAgent={vi.fn()}
        />
        <WorkspaceRail
          onCanvasMove={vi.fn()}
          panels={<WorkspacePanel pane={state.panes[1]}>目录</WorkspacePanel>}
        >
          内容
        </WorkspaceRail>
      </WorkspaceProvider>
    );
  }
  const view = render(<Workbench />);
  const bar = within(view.getByRole("banner"));
  const click = (name: string) =>
    fireEvent.click(view.getByRole("button", { name }));
  expect(
    bar
      .getAllByRole("button")
      .map((button) => button.getAttribute("aria-label")),
  ).toEqual(["项目菜单"]);
  click("全屏查看画布");
  expect(bar.queryByRole("button", { name: "恢复 素材浏览器" })).toBeNull();
  fireEvent.keyDown(document.body, { key: "Escape", isComposing: true });
  expect(bar.getByRole("button", { name: "退出全屏" })).toBeVisible();
  fireEvent.keyDown(document.body, { key: "Escape" });
  expect(bar.queryByRole("button", { name: "退出全屏" })).toBeNull();
  click("全屏查看素材浏览器");
  fireEvent.keyDown(view.getByRole("region", { name: "素材浏览器" }), {
    key: "Escape",
  });
  expect(bar.queryByRole("button", { name: "退出全屏" })).toBeNull();
  click("收起 素材浏览器");
  expect(view.queryByRole("button", { name: "关闭 素材浏览器" })).toBeNull();
  click("恢复 素材浏览器");
  click("收起 画布");
  click("项目菜单");
  expect(bar.getAllByRole("menuitem").map((item) => item.textContent)).toEqual([
    "适应画布",
    "导出图片…",
    "复制给 Agent",
    "项目设置",
  ]);
  fireEvent.keyDown(bar.getByRole("menuitem", { name: "适应画布" }), {
    key: "Escape",
  });
  expect(bar.queryByRole("menu")).toBeNull();
  expect(menu).not.toHaveBeenCalled();
  click("项目菜单");
  fireEvent.click(bar.getByRole("menuitem", { name: "适应画布" }));
  expect(menu).toHaveBeenCalledOnce();
  expect(bar.queryByRole("menu")).toBeNull();
  click("恢复 画布");
  expect(view.getByRole("region", { name: "画布" })).toBeVisible();
});
