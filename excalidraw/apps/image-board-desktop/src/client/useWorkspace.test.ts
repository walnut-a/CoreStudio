import { act, renderHook, waitFor } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { createEmptyScene } from "../../kernel/projectStore";
import { KernelHttpClient } from "./kernelClient";
import * as types from "./types";
import { useWorkspace, tabLabel } from "./useWorkspace";

function snapshot(id: string): types.ProjectSnapshotPayload {
  return {
    projectId: id, roomId: `room-${id}`, projectPath: id, boardUrl: "",
    meta: { name: id } as types.ProjectSnapshotPayload["meta"],
    seq: 0, scene: createEmptyScene(), imageRecords: {},
  };
}

const box = { id: "box", type: "rectangle", version: 1, x: 1, y: 0, width: 20, height: 20 };

afterEach(() => { vi.restoreAllMocks(); });

async function workspace() {
  vi.spyOn(types, "resolveHostContext").mockResolvedValue({
    mode: "desktop", kernelBaseUrl: "", token: "", runtimeLabel: "test",
    buildId: "test", appVersion: "test", platform: "test", native: null,
  });
  const api = KernelHttpClient.prototype;
  vi.spyOn(api, "listProjects").mockResolvedValue({ projects: [] });
  vi.spyOn(api, "getGenerationProviders").mockResolvedValue({ defaultProvider: null, providers: [] });
  vi.spyOn(api, "listGenerationJobs").mockResolvedValue({ jobs: [] });
  vi.spyOn(api, "getLinkedDirectories").mockResolvedValue({ roots: [], files: [] });
  vi.spyOn(api, "connectActivity").mockReturnValue({ watch:vi.fn(), close:vi.fn() });
  vi.spyOn(api, "connectRoomWs").mockImplementation(() => ({ close: vi.fn(), sendViewport: vi.fn() }));
  vi.spyOn(api, "closeProject").mockResolvedValue({ closed: true });
  const open = vi.spyOn(api, "openProject").mockImplementation(async id => snapshot(id));
  const save = vi.spyOn(api, "updateScene").mockImplementation(async (_, change) => ({ seq: change.baseSeq + 1 }));
  const { result, unmount } = renderHook(useWorkspace);
  await waitFor(() => expect(result.current.client).not.toBeNull());
  await act(async () => { await result.current.openProjectPath("A"); });
  let finish!: () => void;
  const delayed = new Promise<types.ProjectSnapshotPayload>(resolve => { finish = () => resolve(snapshot("B")); });
  open.mockReturnValueOnce(delayed);
  let switching!: Promise<void>;
  await act(async () => { switching = result.current.openProjectPath("B"); });
  expect(open).toHaveBeenLastCalledWith("B", expect.any(String));
  return { result, save, unmount, finish: async () => { finish(); await switching; } };
}

it("只在用户主动定位时请求展开画布，远端定位不会切走当前分屏", async () => {
  const { result, finish, unmount } = await workspace();
  await act(finish);
  act(() => result.current.triggerLocate({ elementId: "target" }));
  expect(result.current.locateSignal).toMatchObject({ elementId: "target", revealCanvas: true });
  const notify = vi.mocked(KernelHttpClient.prototype.connectRoomWs).mock.calls.at(-1)![2];
  act(() => notify({ type: "viewport.locate", projectId: "B", elementId: "other" }));
  expect(result.current.locateSignal?.elementId).toBe("other");
  expect(result.current.locateSignal?.revealCanvas).toBeFalsy();
  unmount();
});

it("releases a superseded open without closing the active project", async () => {
  const { result, finish, unmount } = await workspace();
  await act(async () => { await result.current.selectTab("A"); await finish(); });
  expect(result.current.client?.closeProject).toHaveBeenCalledWith("B", expect.any(String), "room-B", expect.any(String));
  expect(result.current.tabs.map(tab => tab.projectId)).toEqual(["A"]);
  unmount();
});

it("reloads only after the original room closes and keeps edits if shared", async () => {
  const { result, save, finish, unmount } = await workspace();
  save.mockRejectedValue(Object.assign(new Error("changed"), { status: 409 }));
  act(() => result.current.scheduleSceneSave({ kind: "complete", elements: [box] }));
  await act(finish);
  vi.mocked(result.current.client!.closeProject).mockResolvedValueOnce({ closed: false });
  await act(async () => { await result.current.discardAndLeave(true); });
  expect(result.current.getLocalScene()?.elements).toEqual([box]);
  expect(result.current.hasPendingSave()).toBe(true);
  await act(async () => { await result.current.discardAndLeave(true); });
  expect(result.current.activeProjectId).toBe("A");
  expect(result.current.getLocalScene()?.elements).toEqual([]);
  expect(result.current.hasPendingSave()).toBe(false);
  unmount();
});

it("keeps failed edits until explicit discard, then allows leaving the project", async () => {
  const { result, save, finish, unmount } = await workspace();
  save.mockRejectedValue(Object.assign(new Error("moved"), { status: 409 }));
  act(() => result.current.scheduleSceneSave({ kind: "complete", elements: [box] }));
  await act(finish);
  expect(result.current.hasPendingSave()).toBe(true);
  await act(async () => { await result.current.discardAndLeave(false); });
  expect(result.current.hasPendingSave()).toBe(false);
  expect(result.current.activeProjectId).toBeNull();
  expect(result.current.tabs).toHaveLength(0);
  unmount();
});

it("saves edits made while opening B to A and rejects late canvas callbacks from A", async () => {
  const { result, save, finish, unmount } = await workspace();
  const editA = result.current.scheduleSceneSave;
  act(() => editA({ kind: "complete", elements: [box] }));
  await act(finish);
  expect(save).toHaveBeenCalledWith("A", expect.objectContaining({ roomId: "room-A", upsert: [box] }));
  expect(result.current.activeProjectId).toBe("B");
  act(() => editA({ kind: "complete", elements: [{ ...box, version: 2 }] }));
  expect(result.current.hasPendingSave()).toBe(false);
  unmount();
});

it("keeps the source project editable when its second save guard fails", async () => {
  const { result, save, finish, unmount } = await workspace();
  save.mockRejectedValueOnce(Object.assign(new Error("save blocked"), { status: 409 }));
  act(() => result.current.scheduleSceneSave({ kind: "complete", elements: [box] }));
  await act(finish);
  expect(result.current.activeProjectId).toBe("A");
  expect(result.current.saveError).toBe("save blocked");
  expect(result.current.hasPendingSave()).toBe(true);
  await act(async () => { await result.current.openProjectPath("B"); });
  expect(save).toHaveBeenLastCalledWith("A", expect.objectContaining({ upsert: [box] }));
  expect(result.current.activeProjectId).toBe("B");
  unmount();
});

it("ignores an older navigation result after C is active", async () => {
  const { result, finish, unmount } = await workspace();
  await act(async () => { await result.current.openProjectPath("C"); });
  await act(finish);
  expect(result.current.activeProjectId).toBe("C");
  expect(result.current.snapshot?.roomId).toBe("room-C");
  unmount();
});

it("restores only the returning workspace board's local viewport and live selection", async () => {
  const { result, finish, unmount } = await workspace();
  await act(finish);
  vi.mocked(KernelHttpClient.prototype.openProject).mockImplementation(async (id) => {
    const snap = snapshot(id);
    snap.meta.workspaceId = "space";
    snap.scene.elements = [box];
    return snap;
  });
  await act(async () => result.current.openProjectPath("C"));
  act(() =>
    result.current.reportViewport({
      scrollX: 33,
      scrollY: 22,
      zoom: 0.6,
      width: 800,
      height: 600,
      selectedElementIds: ["box", "gone"],
    })
  );
  await act(async () => result.current.openProjectPath("D"));
  expect(result.current.snapshot?.scene.appState.scrollX).not.toBe(33);
  await act(async () => result.current.openProjectPath("C"));
  expect(result.current.snapshot?.scene.appState).toMatchObject({
    scrollX: 33,
    scrollY: 22,
    zoom: { value: 0.6 },
    selectedElementIds: { box: true },
  });
  unmount();
});

it("多目录关联逐个写入且跳过重复路径，只刷新一次列表", async () => {
  const { result, finish, unmount } = await workspace();
  await act(finish);
  const client = result.current.client!;
  const calls: string[] = [];
  const link = vi.spyOn(client, "linkDirectory").mockImplementation(async (_, dir) => {
    calls.push("start " + dir);
    await Promise.resolve();
    calls.push("end " + dir);
    return { root: { id: dir, name: dir, status: "ready", linked: true, fileCount: 0 }, added: true };
  });
  vi.mocked(client.getLinkedDirectories).mockClear();
  await act(async () => {
    expect(await result.current.linkDirectories(["/a", "/b", "/a"])).toEqual(["/a", "/b"]);
  });
  expect(calls).toEqual(["start /a", "end /a", "start /b", "end /b"]);
  expect(link).toHaveBeenCalledTimes(2);
  expect(client.getLinkedDirectories).toHaveBeenCalledTimes(1);
  unmount();
});

it("重复打开占用项目会重新计时，其他冲突仍保留错误", async () => {
  const { result, finish, unmount } = await workspace();
  await act(finish);
  vi.useFakeTimers();
  try {
    const open = vi.mocked(result.current.client!.openProject);
    const message = "此项目已在另一个 CoreStudio 中打开。";
    open.mockRejectedValue(Object.assign(new Error(message), { status: 409, reason: "PROJECT_IN_USE" }));
    const retry = async () => { await result.current.openProjectPath("C", "recent"); };
    await act(retry);
    expect(result.current.error).toBeNull();
    expect(result.current.notice).toBe(message);
    expect(result.current.activeProjectId).toBe("B");
    act(() => { vi.advanceTimersByTime(2000); });
    await act(retry);
    act(() => { vi.advanceTimersByTime(2000); });
    expect(result.current.notice).toBe(message);
    act(() => { vi.advanceTimersByTime(1200); });
    expect(result.current.notice).toBeNull();
    open.mockRejectedValueOnce(Object.assign(new Error("项目文件已被替换"), { status: 409 }));
    await act(retry);
    act(() => { vi.advanceTimersByTime(4000); });
    expect(result.current.error).toBe("项目文件已被替换");
    await act(retry);
    expect(result.current.error).toBeNull();
    expect(result.current.notice).toBe(message);
  } finally {
    unmount();
    vi.useRealTimers();
  }
});

it("新建项目直接创建多画布项目，最近列表按项目根目录恢复", async () => {
  const { result, finish, unmount } = await workspace();
  await act(finish);
  const snap = { ...snapshot("board"), workspacePath: "/设计" };
  snap.meta.workspaceId = "new-id";
  const client = result.current.client!;
  const create = vi.spyOn(client, "createProject").mockResolvedValue(snapshot("old"));
  const request = vi.spyOn(client, "workspace").mockResolvedValue(snap);
  vi.mocked(client.listProjects).mockResolvedValue({ projects: [], recent: [{
    workspaceId: "new-id", projectPath: "/设计", name: "设计", projectId: "new-id", lastOpenedAt: ""
  }] });
  await act(async () => { await result.current.createProjectAtPath("/设计"); });
  expect(create).not.toHaveBeenCalled();
  expect(request).toHaveBeenCalledWith(expect.objectContaining({action:"create",path:"/设计"}));
  expect(result.current.projects[0]?.selectionAvailability).toBe("available");
  expect(result.current.tabs.at(-1)?.workspacePath).toBe("/设计");
  await act(async () => { await result.current.openProjectPath("/设计", "recent"); });
  expect(request).toHaveBeenLastCalledWith({ action: "resume", workspaceId: "new-id", attempt: expect.any(String) });
  unmount();
});

it("仅在跨项目重名时补充项目名称", () => {
  const a = { projectId: "1", roomId: "1", name: "画布 1", workspacePath: "/甲", workspaceName: "甲项目" };
  const b = { ...a, projectId: "2", workspacePath: "/乙", workspaceName: "乙项目" };
  expect(tabLabel(a, [a])).toBe("画布 1");
  expect(tabLabel(a, [a, b])).toBe("甲项目 · 画布 1");
  expect(tabLabel(b, [a, b])).toBe("乙项目 · 画布 1");
});

it("并发关联期间的其他窗口通知不能让最后一次刷新停在旧清单", async () => {
  const { result, finish, unmount } = await workspace();
  await act(finish);
  const client = result.current.client!;
  const listener = vi.mocked(client.connectRoomWs).mock.calls.at(-1)![2];
  const root = { id: "a", name: "甲", status: "ready" as const, linked: true, fileCount: 0 };
  vi.spyOn(client, "linkDirectory").mockResolvedValue({ root, added: true });
  const refresh = vi.mocked(client.getLinkedDirectories);
  refresh
    .mockImplementationOnce(async () => {
      listener({ type: "linked.updated", projectId: "B" });
      return { roots: [root], files: [] };
    })
    .mockResolvedValue({ roots: [root, { ...root, id: "b", name: "乙" }], files: [] });
  await act(async () => {
    await result.current.linkDirectories(["/a"]);
  });
  expect(result.current.linked.roots.map((r) => r.id)).toEqual(["a", "b"]);
  unmount();
});

it("后台按画布累计未读，重复推送不累加，切回成功才清除，运行中仍保留", async () => {
  const { result, finish, unmount } = await workspace();
  await act(finish);
  const sub = vi.mocked(result.current.client!.connectActivity);
  expect(sub).toHaveBeenCalledTimes(1);
  const notify = sub.mock.calls[0][0];
  const counts = { version: 1, agent: 0, generating: 1, delivered: 2, completed: 1, failed: 0 };
  const send = (roomId: string, activity: typeof counts) => act(() => notify({ roomId, activity }));
  const a = () => result.current.tabs.find((t) => t.projectId === "A")!.activity;
  send("room-A", counts);
  send("room-A", counts);
  expect(a()).toMatchObject({ delivered: 2, completed: 1, generating: 1 });
  send("room-B", counts);
  expect(result.current.tabs[1].activity).toMatchObject({ delivered: 0, completed: 0, generating: 1 });
  vi.mocked(result.current.client!.openProject).mockRejectedValueOnce(new Error("无法打开"));
  await act(async () => {
    await result.current.selectTab("A");
  });
  expect(a()?.delivered).toBe(2);
  await act(async () => {
    await result.current.selectTab("A");
  });
  expect(a()).toMatchObject({ delivered: 0, completed: 0, generating: 1 });
  await act(async () => {
    await result.current.selectTab(null);
  });
  send("room-A", { ...counts, version: 2, failed: 1, generating: 0 });
  send("room-A", counts);
  expect(a()).toMatchObject({ failed: 1, delivered: 0, generating: 0 });
  await act(async () => {
    await result.current.closeTab("A");
  });
  send("room-A", counts);
  expect(result.current.tabs.map((t) => t.projectId)).toEqual(["B"]);
  unmount();
  expect(sub.mock.results[0].value.close).toHaveBeenCalled();
});

it("侧栏保留工作空间封面标识，切换仍使用画布本身的路径和 ID", async () => {
  const { result, finish, unmount } = await workspace();
  await act(finish);
  const board = snapshot("C");
  board.workspacePath = "/design";
  board.meta.workspaceId = "design";
  vi.mocked(result.current.client!.openProject).mockResolvedValueOnce(board);
  await act(async () => { await result.current.openProjectPath("C"); });
  expect(result.current.tabs.at(-1)).toMatchObject({
    projectPath: "C", projectId: "C", workspacePath: "/design", workspaceId: "design",
  });
  unmount();
});

it("快速关标签先保存再更新封面，封面失败不阻止关闭项目", async () => {
  const { result, finish, save, unmount } = await workspace();
  await act(finish);
  const close = vi.mocked(result.current.client!.closeProject);
  act(() => result.current.scheduleSceneSave({ kind: "complete", elements: [box] }));
  const prepare = vi.fn().mockRejectedValue(new Error("无法读取封面"));
  await act(() => result.current.closeTab("B", prepare));
  expect(prepare).toHaveBeenCalledWith(expect.objectContaining({ projectId: "B", roomId: "room-B" }));
  expect(save.mock.invocationCallOrder[0]).toBeLessThan(prepare.mock.invocationCallOrder[0]);
  expect(prepare.mock.invocationCallOrder[0]).toBeLessThan(close.mock.invocationCallOrder[0]);
  expect(result.current.activeProjectId).toBe("A");
  expect(result.current.tabs.map(t => t.projectId)).toEqual(["A"]);
  unmount();
});

it("关闭中的标签不再参与首页刷新，关闭失败后仍可重试", async () => {
  const { result, finish, unmount } = await workspace();
  await act(finish);
  const close = vi.mocked(result.current.client!.closeProject);
  close.mockRejectedValueOnce(new Error("保存失败"));
  let resolve!: () => void;
  let closing!: Promise<void>;
  const wait = new Promise<void>(done => { resolve = done; });
  await act(async () => { closing = result.current.closeTab("B", () => wait); });
  expect(result.current.tabs.find(t => t.projectId === "B")?.closing).toBe(true);
  await act(async () => { resolve(); await closing; });
  expect(result.current.tabs.find(t => t.projectId === "B")?.closing).toBeFalsy();
  expect(result.current.tabs).toHaveLength(2);
  await act(() => result.current.closeTab("B"));
  expect(result.current.tabs).toHaveLength(1);
  unmount();
});
