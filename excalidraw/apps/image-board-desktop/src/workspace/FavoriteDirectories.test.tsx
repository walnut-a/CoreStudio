import React from "react";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { expect, it, vi } from "vitest";
import { DESKTOP_LANG_CODE, setActiveDesktopLocale } from "../ui/copy";
import { FavoriteSettings } from "../ui/FavoriteDirectories";
import { MaterialSources } from "./MaterialsHeader";
import { KernelHttpClient } from "../client/kernelClient";

it("筛选单个目录时仍显示关联总数，可直接追加文件夹", () => {
  const pick = vi.fn();
  const sources = [
    { id: "all", label: "全部目录", count: 54 },
    { id: "recent", label: "最近更新" },
    { id: "a", label: "草图" },
    { id: "b", label: "渲染" },
  ];
  render(<MaterialSources sources={sources} source="a" linkedSource="a" choose={vi.fn()} pick={pick} />);
  expect(screen.getByText("已关联 2 个目录")).toBeTruthy();
  expect(screen.getByLabelText("关联目录菜单").textContent).toBe("草图");
  fireEvent.click(screen.getByRole("button", { name: "添加文件夹" }));
  expect(pick).toHaveBeenCalledOnce();
  expect(screen.queryByRole("menu")).toBeNull();
});

it("offers available unlinked favorites only on menu open and waits for confirmation", async () => {
  const client = new KernelHttpClient("http://localhost", "desktop");
  const item = { name: "我的素材", path: "/art", id: "1", available: true, preset: false, modified: false, hidden: false };
  const list = vi.spyOn(client, "favoriteDirectories").mockResolvedValue([
    item, { ...item, name: "隐藏", id: "2", path: "/hidden", hidden: true },
    { ...item, name: "离线", id: "3", path: "/offline", available: false },
    { ...item, name: "Cursor", id: "cursor", preset: true, path: null, available: false },
    { ...item, name: "已关联", id: "4", path: "/linked" },
  ]);
  const choose = vi.fn(), link = vi.fn(async () => ["ok"]);
  const sources = (source: string) => <MaterialSources client={client} sources={[{ id: "root", label: "现有目录", path: "/linked" }]}
    source={source} linkedSource="all" choose={choose} link={link} />;
  const view = render(sources("project"));
  fireEvent.click(screen.getByText("关联目录"));
  expect(choose).toHaveBeenCalledWith("all");
  view.rerender(sources("all"));
  expect(list).not.toHaveBeenCalled();
  fireEvent.click(screen.getByLabelText("关联目录菜单"));
  const favorite = await screen.findByText("我的素材");
  expect(within(screen.getByRole("menu")).queryByText(/隐藏|离线|已关联|Cursor/)).toBeNull();
  fireEvent.click(favorite);
  expect(screen.getByDisplayValue("/art")).toBeTruthy();
  expect(link).not.toHaveBeenCalled();
  fireEvent.click(screen.getByText("添加"));
  await waitFor(() => expect(link).toHaveBeenCalledWith(["/art"]));
});

it("removes a bookmark without suggesting that the project will be unlinked", () => {
  const update = vi.fn(async () => true);
  render(<FavoriteSettings back={vi.fn()} favorites={{
    items: [{ id: "custom", name: "设计", path: "/work", available: true, preset: false, modified: false, hidden: false }],
    update, busy: false, error: "", setError: vi.fn(),
  }} />);
  expect(screen.queryByText("解除关联")).toBeNull();
  fireEvent.click(screen.getByText("移除"));
  expect(update).toHaveBeenCalledWith({ action: "remove", id: "custom" });
});

it("offers a folder setup action instead of offline or hide controls for an unconfigured preset", async () => {
  const update = vi.fn(async () => true);
  render(<FavoriteSettings back={vi.fn()} favorites={{
    items: [{ id: "claude", name: "Claude", path: null, available: false, preset: true, modified: false, hidden: false }],
    update, busy: false, error: "", setError: vi.fn(),
  }} />);
  expect(screen.getByText("待指定")).toBeTruthy();
  expect(screen.queryByText(/暂不可用|隐藏/)).toBeNull();
  fireEvent.click(screen.getByText("指定目录"));
  expect(screen.getByDisplayValue("Claude")).toBeTruthy();
  expect(screen.getByText("保存")).toBeDisabled();
  fireEvent.change(screen.getByLabelText("文件夹路径"), { target: { value: "/design" } });
  fireEvent.click(screen.getByText("保存"));
  await waitFor(() => expect(update).toHaveBeenCalledWith({
    action: "save", id: "claude", name: "Claude", path: "/design",
  }));
});

it("uses the active language when the favorite folder settings open", async () => {
  const before = DESKTOP_LANG_CODE;
  try {
    await setActiveDesktopLocale("en");
    render(<FavoriteSettings back={vi.fn()} favorites={{
      items: [{ id: "cursor", name: "Cursor", path: null, available: false, preset: true, modified: false, hidden: false }],
      update: vi.fn(), busy: false, error: "", setError: vi.fn(),
    }} />);
    fireEvent.click(screen.getByText("Set folder"));
    expect(screen.getByLabelText("Folder name")).toHaveValue("Cursor");
    expect(screen.getByLabelText("Folder path")).toHaveValue("");
    expect(screen.getByText("Save")).toBeDisabled();
  } finally {
    await setActiveDesktopLocale(before);
  }
});
