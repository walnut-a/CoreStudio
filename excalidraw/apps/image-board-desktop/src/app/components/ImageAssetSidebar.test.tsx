import { fireEvent, render } from "@testing-library/react";
import { expect, it, vi } from "vitest";
import { buildProjectAssetList } from "../projectAssetList";
import { buildImageAssetItems } from "../imageAssetViewModel";
import type { ImageRecord } from "../../shared/projectTypes";
import { ImageAssetSidebar } from "./ImageAssetSidebar";

it("combines the compact type picker with search and keeps file selection available", () => {
  const records = buildProjectAssetList(
    [],
    [],
    [
      { asset: "demo.html", name: "评审演示.html", size: 25, createdAt: 1 },
      {
        asset: "files/12345678-1234-1234-1234-123456789012/评审.md",
        name: "评审.md",
        size: 12,
        createdAt: 2,
      },
    ],
  );
  const select = vi.fn(),
    alongside = vi.fn(),
    browse = vi.fn(),
    drag = vi.fn(),
    end = vi.fn(),
    preview = vi.fn();
  const view = render(
    <ImageAssetSidebar
      open
      onOpenChange={() => {}}
      records={records}
      onSelectPresentation={select}
      onOpenAlongside={alongside}
      onBrowse={browse}
      onPreview={preview}
      onStartDrag={drag}
      onEndDrag={end}
      contentDrawer={{ tab: "assets", onTabChange: () => {}, generation: null }}
    />,
  );
  fireEvent.change(view.getByRole("searchbox"), { target: { value: "评审" } });
  fireEvent.click(view.getByRole("button", { name: /^素材类型/ }));
  fireEvent.click(view.getByRole("menuitemradio", { name: "Markdown" }));
  expect(view.queryByText("评审演示.html")).toBeNull();
  fireEvent.click(view.getByRole("button", { name: "打开画廊" }));
  expect(browse).toHaveBeenCalledWith({
    filter: "markdown",
    query: "评审",
    imageSource: "all",
  });
  const button = view.getByText("评审.md").closest("button")!;
  fireEvent.keyDown(button, { key: " ", code: "Space" });
  expect(preview).toHaveBeenCalledWith(records[0], [records[0]]);
  fireEvent.dragStart(button, { dataTransfer: new DataTransfer() });
  expect(drag).toHaveBeenCalledWith(expect.anything(), [records[0].id]);
  fireEvent.dragEnd(button);
  expect(end).toHaveBeenCalledOnce();
  fireEvent.click(view.getByRole("button", { name: "在旁边打开" }));
  expect(alongside).toHaveBeenCalledWith(records[0], [records[0]]);
  expect(select).not.toHaveBeenCalled();
  fireEvent.click(view.getByText("评审.md"));
  expect(select).toHaveBeenCalledWith(
    expect.objectContaining({ kind: "markdown" }),
  );
});

it("keeps SVGs out of the image type when narrowing by source", () => {
  const records = buildImageAssetItems({
    imageRecords: Object.fromEntries(
      ["image/png", "image/svg+xml"].map((mimeType) => [
        mimeType,
        {
          fileId: mimeType,
          sourceType: "imported",
          mimeType,
          sourceFileName: mimeType,
        } as ImageRecord,
      ]),
    ),
    sceneImageFileIds: [],
  });
  const view = render(
    <ImageAssetSidebar
      open
      records={records}
      onOpenChange={() => {}}
      contentDrawer={{ tab: "assets", onTabChange: () => {}, generation: null }}
    />,
  );
  fireEvent.click(view.getByRole("button", { name: /^素材类型/ }));
  fireEvent.click(view.getByRole("menuitemradio", { name: "图片" }));
  fireEvent.click(view.getByRole("button", { name: "导入" }));
  expect(view.queryByText("image/svg+xml")).toBeNull();
  expect(view.getByText("image/png")).toBeTruthy();
});

it("dismisses the type picker when the drawer closes from the keyboard", () => {
  const drawer = (open: boolean) => (
    <ImageAssetSidebar
      open={open}
      records={[]}
      onOpenChange={() => {}}
      contentDrawer={{ tab: "assets", onTabChange: () => {}, generation: null }}
    />
  );
  const view = render(drawer(true));
  fireEvent.click(view.getByRole("button", { name: /^素材类型/ }));
  expect(view.getByRole("menu")).toBeTruthy();
  view.rerender(drawer(false));
  view.rerender(drawer(true));
  expect(view.queryByRole("menu")).toBeNull();
});
