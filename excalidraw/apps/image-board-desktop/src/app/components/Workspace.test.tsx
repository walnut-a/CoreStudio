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
import { WorkspaceRail, WorkspaceProvider, WorkspaceTools } from "./Workspace";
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
      <WorkspaceProvider workspace={panel} roots={[]}>
        <WorkspaceTools />
        <WorkspaceRail
          onCanvasMove={vi.fn()}
          panels={
            <PresentationDeck
              bridge={bridge}
              project="/project"
              original={original}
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

it("dismisses the image detail when locating on the canvas or opening in a neighboring pane", () => {
  const locate = vi.fn(),
    dispatch = vi.fn();
  const view = render(
    <WorkspaceProvider
      workspace={{ state: createWorkspace(), dispatch }}
      roots={[]}
    >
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

it("applies an Agent room delivery without changing focus, live HTML or the open sequence", async () => {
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
    const next = within(second).getByRole("button", { name: "下一项" });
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
    fireEvent.click(next);
    expect(second).toContainElement(await view.findByText("b.txt content"));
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
  dialog.showModal = () => dialog.setAttribute("open", "");
  dialog.close = () => dialog.removeAttribute("open");
  fireEvent.click(within(html).getByRole("button", { name: "全屏" }));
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
  click("收起 画布");
  expect(Number(pane("file-1").style.flexGrow)).toBeGreaterThanOrEqual(1);
  click("恢复 画布");
  expect(
    Number(pane("canvas").style.flexGrow) /
      Number(pane("file-1").style.flexGrow),
  ).toBeCloseTo(0.72 / 0.28);
});

it("navigates only the requested panel and restores from the recent list, without opening a modal", async () => {
  const { view, click, open, pane, bridge } = setup();
  open(["a", "b"]);
  const first = await view.findByText("a.txt content");
  fireEvent.click(
    within(pane("file-2")).getByRole("button", { name: "下一项" }),
  );
  await view.findByText("c.txt content");
  expect(pane("file-1")).toContainElement(first);
  click("收起 A");
  click("在旁边打开");
  click("A");
  expect(pane("file-1")).not.toHaveAttribute("inert");
  expect(pane("file-1")).toContainElement(first);
  expect(bridge.setPresentationFullscreen).not.toHaveBeenCalled();
});

it("shares image tools between panes and quick look and retains the inspector across navigation", async () => {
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
  click("下一项");
  expect(await panel.findByAltText("B.png")).toBeTruthy();
  expect(panel.getByText("目录/B.png")).toBeTruthy();
  expect(panel.queryByText("1280 × 800 px")).toBeNull();
  fireEvent.click(panel.getByLabelText("放大"));
  click("全屏");
  expect(panel.getAllByRole("button", { name: "放大" })).toHaveLength(1);
  fireEvent.keyDown(view.container.querySelector("dialog[open]")!, {
    key: "Escape",
  });
  expect(panel.getByAltText("B.png").closest("[data-zoom]")).toHaveAttribute(
    "data-zoom",
    "1.25",
  );
  expect(bridge.linkedPreview).toHaveBeenCalledTimes(2);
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

it("distinguishes a project copy and a linked original with the same name in the switcher", async () => {
  const { click, dispatch, view } = setup();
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
  fireEvent.click(view.getAllByRole("button", { name: "收起 A.txt" })[0]);
  expect(view.getByRole("button", { name: "恢复 A.txt" })).toHaveAttribute(
    "title",
    "素材 / A.txt",
  );
  click("在旁边打开");
  const list = within(view.getByRole("group", { name: "在旁边打开" }));
  expect(list.getByTitle("试打/A.txt")).toBeTruthy();
  expect(list.getByTitle("素材 / A.txt")).toBeTruthy();
});

it("remembers a file after a temporary preview without adding a panel", async () => {
  const { preview, dialog, click, pane, view } = setup();
  preview("a");
  await view.findByText("a.txt content");
  fireEvent.keyDown(dialog, { key: "Escape" });
  expect(pane("file-1")).toBeFalsy();
  click("在旁边打开");
  click("A");
  expect(pane("file-1")).toBeTruthy();
});

it("limits toolbar Quick Look to the chosen pair and leaves the canvas in place", async () => {
  const { preview, dialog, view, pane } = setup();
  preview("a", "c");
  await view.findByText("a.txt content");
  expect(within(dialog).queryByRole("button", { name: "编排顺序" })).toBeNull();
  const next = within(dialog).getByRole("button", { name: "下一项" });
  fireEvent.click(next);
  await view.findByText("c.txt content");
  expect(next).toBeDisabled();
  fireEvent.keyDown(dialog, { key: "Escape" });
  expect(dialog.open).toBe(false);
  expect(pane("canvas")).not.toHaveAttribute("inert");
  preview("b");
  await view.findByText("b.txt content");
  fireEvent.click(within(dialog).getByRole("button", { name: "上一项" }));
  await view.findByText("a.txt content");
});
