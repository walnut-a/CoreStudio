import React from "react";
import { ProjectNavigation } from "./ProjectNavigation";
import { act, render, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import type { KernelHttpClient } from "../client/kernelClient";
import { ProjectCover, coverKey, projectCoverKey, usePinnedCover } from "./ProjectCover";
import { refreshCover, forgetCover, pinCover } from "./projectCoverCache";

const renderCover = vi.hoisted(() => vi.fn());
vi.mock("../canvas/projectCover", () => ({ renderProjectCover: renderCover }));

const key = coverKey("/design", "project");
const source = { boardId: "first", signature: "v1", elements: [], background: "#ffffff" };
const workspace = vi.fn();
const fetchAssetBlob = vi.fn();
const input = { client: { workspace, fetchAssetBlob } as unknown as KernelHttpClient, projectId: "other" };
const cover = () => <ProjectCover cacheKey={key} fallback="文件夹" />;

beforeEach(() => {
  vi.stubGlobal("URL", class extends URL {
    static createObjectURL = vi.fn((blob: Blob) => "blob:" + blob.type);
    static revokeObjectURL = vi.fn();
  });
  workspace.mockResolvedValue(source);
  renderCover.mockResolvedValue({ type: "drawing" });
  fetchAssetBlob.mockResolvedValue({ blob: { type: "manual", size: 120 }, actualRendition: "thumb" });
});

afterEach(async () => {
  await forgetCover(key);
  vi.unstubAllGlobals();
  vi.resetAllMocks();
});

it("同一项目的所有画布、图片详情与首页使用相同的封面键", () => {
  const board = { workspacePath: "/design", workspaceId: "project", projectPath: "/design/boards/b", projectId: "b" };
  expect(projectCoverKey(board)).toBe(key);
  expect(projectCoverKey({ ...board, projectId: "a" })).toBe(key);
  expect(projectCoverKey({ projectPath: "/design", projectId: "project" })).toBe(key);
});

it("只显示一张画布缩略图，复用未变的缩略图并在清空后恢复文件夹", async () => {
  await refreshCover(key, input, document);
  const card = render(cover());
  await waitFor(() => expect(card.container.querySelector("img")?.src).toBe("blob:drawing"));
  expect(card.container.querySelectorAll("img")).toHaveLength(1);
  workspace.mockResolvedValueOnce({ signature: source.signature });
  await refreshCover(key, input, document);
  expect(workspace).toHaveBeenLastCalledWith({ action: "cover", projectId: "other", token: "v1" }, expect.any(AbortSignal));
  expect(renderCover).toHaveBeenCalledTimes(1);
  workspace.mockResolvedValue(null);
  await act(() => refreshCover(key, input, document));
  await card.findByText("文件夹");
  expect(URL.revokeObjectURL).toHaveBeenCalledWith("blob:drawing");
  card.unmount();
});

it("手动封面优先于在途和后续的自动更新，重新挂载或切换画布后依旧有效", async () => {
  let finish!: (value: unknown) => void;
  renderCover.mockReturnValueOnce(new Promise(resolve => { finish = resolve; }));
  const pending = refreshCover(key, input, document);
  await waitFor(() => expect(renderCover).toHaveBeenCalledOnce());
  await pinCover(key, input, "image");
  finish({ type: "stale" });
  await pending;
  await refreshCover(key, { ...input, projectId: "first" }, document);
  expect(workspace).toHaveBeenCalledTimes(1);
  const tabs = [{ projectPath: "/design", name: "设计", coverKey: key }];
  const nav = render(
    <ProjectNavigation tabs={tabs} activeProjectPath="/design" onCollapse={vi.fn()}
      onActivateProject={vi.fn()} onCloseProject={vi.fn()} onShowHome={vi.fn()} />,
  );
  const card = render(cover());
  await waitFor(() => expect(card.container.querySelector("img")?.src).toBe("blob:manual"));
  expect(nav.container.querySelector(".project-nav__board-icon")).toBeTruthy();
  expect(nav.container.querySelector("img")).toBeNull();
  nav.unmount();
  card.unmount();
});

it("移除项目后不允许迟到的任务重新写入封面", async () => {
  let finish!: (value: unknown) => void;
  fetchAssetBlob.mockReturnValueOnce(new Promise(resolve => { finish = resolve; }));
  const pending = pinCover(key, input, "slow");
  await waitFor(() => expect(fetchAssetBlob).toHaveBeenCalledOnce());
  await forgetCover(key);
  finish({ blob: { type: "stale", size: 100 }, actualRendition: "thumb" });
  await pending;
  await refreshCover(key, input, document);
  expect(renderCover).toHaveBeenCalledOnce();
});

it("指定图片优先读取清晰预览，恢复默认时立即使用当下第一张非空画布", async () => {
  function Selection() {
    return <div>{usePinnedCover(key) ?? "自动"}</div>;
  }
  await pinCover(key, input, "chosen");
  expect(fetchAssetBlob.mock.calls[0].slice(0, 3)).toEqual(["other", "chosen", "preview"]);
  const status = render(<Selection />);
  await status.findByText("chosen");
  workspace.mockRejectedValueOnce(new Error("项目繁忙"));
  await expect(refreshCover(key, input, document, { reset: true })).rejects.toThrow();
  expect(status.getByText("chosen")).toBeTruthy();
  await act(() => refreshCover(key, input, document, { reset: true }));
  await status.findByText("自动");
  expect(renderCover).toHaveBeenCalledOnce();
  status.unmount();
});

it("沿用以前给画布指定过的封面图，不再使用自动拼图", async () => {
  const previousKey = coverKey("/design/boards/other", "other");
  await forgetCover(key);
  const db = await new Promise<IDBDatabase>((resolve) => {
    const req = indexedDB.open("corestudio-local-covers");
    req.onsuccess = () => resolve(req.result);
  });
  const store = db.transaction("covers", "readwrite").objectStore("covers");
  const record = { blobs: [{ type: "old" }], time: 12, signature: JSON.stringify([{ fileId: "existing" }]) };
  store.put({ ...record, pinned: false }, key);
  store.put({ ...record, pinned: true }, previousKey);
  db.close();
  await refreshCover(key, input, document, { previousKey });
  expect(workspace).not.toHaveBeenCalled();
  const card = render(cover());
  await waitFor(() => expect(card.container.querySelector("img")?.src).toBe("blob:old"));
  await act(() => refreshCover(key, input, document, { reset: true }));
  await refreshCover(key, input, document, { previousKey });
  await waitFor(() => expect(card.container.querySelector("img")?.src).toBe("blob:drawing"));
  workspace.mockResolvedValue(null);
  await act(() => refreshCover(key, input, document, { previousKey }));
  await act(() => refreshCover(key, input, document, { previousKey }));
  await card.findByText("文件夹");
  card.unmount();
  await forgetCover(previousKey);
});

it("关闭前刷新优先于首页发起的刷新，超时后放弃迟到的结果", async () => {
  let finish!: (value: unknown) => void;
  workspace.mockReturnValueOnce(new Promise(resolve => { finish = resolve; }));
  const pending = refreshCover(key, input, document, { closing: true });
  await waitFor(() => expect(workspace).toHaveBeenCalledOnce());
  await refreshCover(key, input, document);
  expect(workspace).toHaveBeenCalledOnce();
  await pending;
  finish(source);
  await Promise.resolve();
  expect(renderCover).not.toHaveBeenCalled();
});
