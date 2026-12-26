import React from "react";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { expect, it, vi } from "vitest";
import { WorkspaceManager } from "./WorkspaceManager";
import { WorkspaceLibraryPanel } from "./WorkspaceLibraryPanel";
import type { useWorkspace } from "../client/useWorkspace";

const panelProps = {
  list: true,
  toggle: vi.fn(),
  density: 1,
  onDensity: vi.fn(),
  renderPanel: (actions: React.ReactNode, body: React.ReactNode) => (
    <>
      {actions}
      {body}
    </>
  ),
};

function setup(workspaceId = "space") {
  const openWorkspace = vi.fn(async () => true);
  const triggerLocate = vi.fn();
  const ws = {
    snapshot: { meta: { workspaceId }, projectId: "a" },
    flushPendingSave: async () => true,
    clearError: vi.fn(),
    openWorkspace,
    triggerLocate,
    client: {
      workspace: async ({ action }: { action: string }) =>
        action === "search" ? [
          {title: "第59份", boardId: "a", elementId: "59", name: "桌面"},
          {title: "第60份", boardId: "b", elementId: "60", name: "灵感"},
        ] : action === "spaces"
          ? [
              { name: "设计", id: "space" },
              { name: "旧设计", id: "old", recent: true },
            ]
          : {
              items: ["桌面", "灵感"].map((name, i) => ({
                id: i ? "b" : "a",
                name,
                kind: "board",
                position: i,
                parentId: null,
              })),
            },
    },
  };
  const { container } = render(
    <WorkspaceManager
      onPickProject={vi.fn()}
      ws={ws as unknown as ReturnType<typeof useWorkspace>}
      selectedIds={[]}
      onClose={vi.fn()}
      anchor={document.body}
    />,
  );
  return { container, openWorkspace, triggerLocate };
}
it.each([["59",false], ["60",true]] as const)("从搜索定位第%s份，避免重新加载当前画布", async (id, another) => {
  const { openWorkspace, triggerLocate } = setup();
  fireEvent.click(await screen.findByRole("button", { name:"搜索画布和内容" }));
  fireEvent.change(screen.getByRole("textbox"), { target: { value: "第" } });
  fireEvent.click(await screen.findByText("第" + id + "份"));
  await waitFor(()=>expect(triggerLocate).toHaveBeenCalledWith({elementId:id}));
  expect(openWorkspace).toHaveBeenCalledTimes(another ? 1 : 0);
});
it("offers direct board switching without a modal, setup forms or administrative controls", async () => {
  const { container, openWorkspace } = setup();
  const board = await screen.findByText("灵感");
  expect(container.querySelector("dialog,input,textarea,select")).toBeNull();
  expect(container.textContent).not.toMatch(/路径|上移|重命名|导入|打开画布/);
  fireEvent.click(board);
  await waitFor(() =>
    expect(openWorkspace).toHaveBeenCalledWith({ action: "board", workspaceId: "space", boardId: "b" }),
  );
});
it("reveals a single name field only on demand", async () => {
  const { container, openWorkspace } = setup();
  fireEvent.click(await screen.findByText("新建画布"));
  expect(container.querySelectorAll("input,textarea,select")).toHaveLength(1);
  const field = screen.getByRole("textbox");
  fireEvent.change(field, { target: { value: "草图" } });
  fireEvent.submit(field.closest("form")!);
  await waitFor(() =>
    expect(openWorkspace).toHaveBeenCalledWith({
      action: "new",
      workspaceId: "space",
      name: "草图",
      parentId: null,
    }),
  );
});

it("手动导入画布时预检并等待确认，不显示项目版本选项", async () => {
  const pickDirectory = vi.fn(async () => "/old");
  const openWorkspace = vi.fn(async () => true);
  const request = vi.fn(async ({ action }: { action: string }) => {
    if (action === "spaces") return [{ name: "设计", id: "space" }];
    if (action === "preview")
      return {
        token: "ok",
        uniqueBytes: 1024,
        reusedBytes: 128,
        boards: [{ name: "老画布", elements: 2, assets: 1 }],
      };
    if (action === "import") return ["newBoard"];
    return { items: [] };
  });
  const ws = {
    snapshot: { meta: { workspaceId: "space" }, projectId: "a" },
    flushPendingSave: async () => true,
    clearError: vi.fn(),
    openWorkspace,
    client: { workspace: request },
    host: { native: { pickDirectory } },
  };
  render(
    <WorkspaceManager
      onPickProject={vi.fn()}
      ws={ws as unknown as ReturnType<typeof useWorkspace>}
      selectedIds={[]}
      onClose={vi.fn()}
      anchor={document.body}
    />,
  );
  fireEvent.click(await screen.findByText("设计"));
  expect(screen.getByRole("dialog").textContent).not.toMatch(/旧项目|旧版|新版|工作空间/);
  fireEvent.click(await screen.findByText(/导入画布到/));
  await screen.findByText(/老画布/);
  expect(pickDirectory).toHaveBeenCalledTimes(1);
  expect(request.mock.calls.some(([x]) => x.action === "import")).toBe(false);
  fireEvent.click(screen.getByText("导入到「设计」"));
  await waitFor(() =>
    expect(openWorkspace).toHaveBeenCalledWith({ action: "board", workspaceId: "space", boardId: "newBoard" }),
  );
});

it("从最近工作空间直接回到上次画布，不弹出文件夹表单", async () => {
  const { openWorkspace } = setup();
  fireEvent.click(await screen.findByText("设计"));
  fireEvent.click(await screen.findByText("旧设计"));
  await waitFor(() => expect(openWorkspace).toHaveBeenCalledWith({ action: "resume", workspaceId: "old" }));
});

it("在列表内用方向键从当前画布切换，中文输入时不抢方向键", async () => {
  const { container } = setup();
  const board = await screen.findByText("灵感");
  const panel = screen.getByRole("dialog");
  fireEvent.keyDown(panel, { key: "ArrowDown" });
  expect(document.activeElement).toBe(board.closest("button"));
  fireEvent.click(screen.getByTitle("搜索画布和内容"));
  const search = screen.getByRole("textbox");
  fireEvent.keyDown(search, { key: "ArrowDown", isComposing: true });
  expect(document.activeElement).toBe(search);
  expect(container.querySelector("dialog")).toBeNull();
});

it("切回画布时保留右侧素材搜索和收藏筛选，不保留比较弹窗", async () => {
  const ws = {
    snapshot: { projectId: "a", meta: { workspaceId: "space" } },
    flushPendingSave: async () => true,
    client: { workspace: async () => [] },
  } as unknown as ReturnType<typeof useWorkspace>;
  const memory = {};
  const renderPanel = () =>
    render(<WorkspaceLibraryPanel {...panelProps} memory={memory} ws={ws} onPlace={vi.fn()} />);
  const panel = renderPanel();
  expect(screen.queryByText("暂无素材")).toBeNull();
  expect(screen.queryByRole("combobox")).toBeNull();
  expect(screen.queryByPlaceholderText("搜索素材")).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "搜索素材" }));
  fireEvent.change(screen.getByPlaceholderText("搜索素材"), { target: { value: "图片" } });
  fireEvent.click(screen.getByRole("button", { name: "筛选素材" }));
  fireEvent.click(screen.getByRole("button", { name: "收藏" }));
  panel.unmount();
  renderPanel();
  expect(screen.getByRole("button", { name: "清除搜索" }).textContent).toContain("图片");
  expect(screen.getByRole("button", { name: "移除筛选：收藏" })).toBeTruthy();
  expect(screen.queryByText("没有符合条件的素材")).toBeNull();
  await screen.findByText("没有符合条件的素材");
  expect(screen.queryByRole("dialog")).toBeNull();
});

it("素材行保留双击放置、更多操作、两份比较和图库切换", async () => {
  const items = ["雾银", "岩灰", "松青"].map((name, i) => ({
    name,
    id: String(i),
    kind: "text",
    text: name + "正文",
  }));
  const request = vi.fn(async ({ action, assetId }: { action: string; assetId: string }) =>
    action === "asset" ? items[Number(assetId)] : items,
  );
  const ws = {
    snapshot: { projectId: "a", meta: { workspaceId: "space" } },
    flushPendingSave: async () => true,
    client: { workspace: request },
  } as unknown as ReturnType<typeof useWorkspace>;
  const place = vi.fn();
  const props = { ...panelProps, ws, memory: {}, onPlace: place };
  const view = render(<WorkspaceLibraryPanel {...props} />);
  const name = await screen.findByText("雾银");
  expect(name.closest(".v2-mat-row")).toBeTruthy();
  const transfer = { setData: vi.fn(), effectAllowed: "" };
  const drag = new Event("dragstart", { bubbles: true });
  Object.defineProperty(drag, "dataTransfer", { value: transfer });
  fireEvent(name.closest(".v2-mat-row")!, drag);
  expect(transfer.setData).toHaveBeenCalledWith("application/x-corestudio-linked-file", "asset:0");
  expect(transfer.effectAllowed).toBe("copy");
  fireEvent.doubleClick(name);
  expect(place).toHaveBeenCalledWith("0");
  fireEvent.click(screen.getByLabelText("雾银 的更多操作"));
  fireEvent.click(screen.getByLabelText("收藏素材"));
  await waitFor(() =>
    expect(request).toHaveBeenCalledWith({ workspaceId: "space", action: "favorite", assetId: "0", value: true }),
  );
  fireEvent.click(screen.getByLabelText("比较 雾银"));
  fireEvent.click(screen.getByLabelText("比较 岩灰"));
  expect((screen.getByLabelText("比较 松青") as HTMLInputElement).disabled).toBe(true);
  expect(screen.getByRole("button", { name: "并排比较" })).toBeTruthy();
  fireEvent.click(screen.getByRole("button", { name: "打开画廊" }));
  expect(props.toggle).toHaveBeenCalled();
  view.rerender(<WorkspaceLibraryPanel {...props} list={false} />);
  expect(screen.getByText("雾银").closest(".v2-mat-tile")).toBeTruthy();
});

it("项目菜单不要求用户选择存储格式", async () => {
  const { container } = setup("");
  await screen.findByText("打开项目…");
  expect(container.textContent).not.toMatch(/旧项目|旧版|新版|工作空间|直接打开|导入为新项目/);
});

it("并排比较固定左侧，右侧可在筛选结果内前后翻页，退出后保留当前两项", async () => {
  const proto = HTMLDialogElement.prototype;
  const original = { showModal: proto.showModal, close: proto.close };
  proto.showModal = function () { this.open = true; };
  proto.close = function () { this.open = false; };
  const assets = Array.from({ length: 50 }, (_, i) => ({
    kind: "text", id: String(i), name: "文档 " + i, text: "正文 " + i,
  }));
  const request = vi.fn(async ({ action, assetId, page }: { action: string; assetId: string; page: number }) =>
    action === "asset" ? assets[Number(assetId)] : assets.slice(page * 48, page * 48 + 49));
  const ws = {
    snapshot: { projectId: "a", meta: { workspaceId: "space" } },
    flushPendingSave: async () => true, client: { workspace: request },
  } as unknown as ReturnType<typeof useWorkspace>;
  const memory = { library: { query: "文档", favorite: true, trash: false, page: 0, scroll: 0 } };
  const view = render(<WorkspaceLibraryPanel {...panelProps} ws={ws} memory={memory} onPlace={vi.fn()} />);
  try {
    fireEvent.click(await screen.findByLabelText("比较 文档 46"));
    fireEvent.click(screen.getByLabelText("比较 文档 47"));
    fireEvent.click(screen.getByRole("button", { name: "并排比较" }));
    const left = await screen.findByText("正文 46");
    const next = () => screen.getByRole("button", { name: "下一份对比素材" });
    const prev = () => screen.getByRole("button", { name: "上一份对比素材" });
    fireEvent.click(prev());
    await screen.findByText("正文 45");
    fireEvent.click(next());
    await screen.findByText("正文 47");
    fireEvent.click(next());
    await screen.findByText("正文 48");
    expect(request).toHaveBeenCalledWith(expect.objectContaining({ action: "assets", page: 1, query: "文档", favorite: true }));
    expect(screen.getByText("正文 46")).toBe(left);
    fireEvent.click(next());
    await screen.findByText("正文 49");
    expect((next() as HTMLButtonElement).disabled).toBe(true);
    fireEvent.click(screen.getByRole("button", { name: "关闭" }));
    expect(screen.queryByRole("dialog")).toBeNull();
    expect((await screen.findByLabelText("比较 文档 49") as HTMLInputElement).checked).toBe(true);
    expect(request.mock.calls.filter(([call]) => call.assetId === "46")).toHaveLength(1);
  } finally {
    view.unmount();
    Object.assign(proto, original);
  }
});
