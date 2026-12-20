import { fireEvent, render } from "@testing-library/react";
import { expect, it, vi } from "vitest";
import { filterProjectAssets } from "../projectAssetList";
import { buildImageAssetItems } from "../imageAssetViewModel";
import type { ImageRecord } from "../../shared/projectTypes";
import { ImageAssetSidebar } from "./ImageAssetSidebar";

it("keeps the image-only browser for embedded boards without a desktop tab strip", () => {
  const records = buildImageAssetItems({
    imageRecords: {
      img: {
        fileId: "img",
        sourceType: "imported",
        sourceFileName: "收音机.png",
        mimeType: "image/png",
      } as ImageRecord,
    },
    sceneImageFileIds: ["img"],
  });
  const select = vi.fn(),
    visible = vi.fn();
  const view = render(
    <ImageAssetSidebar
      open
      records={records}
      onSelectRecord={select}
      onVisibleFileIdsChange={visible}
      onOpenChange={vi.fn()}
    />,
  );
  expect(view.queryByRole("tablist")).toBeNull();
  expect(visible).toHaveBeenCalledWith(["img"]);
  fireEvent.click(view.getByText("收音机.png"));
  expect(select).toHaveBeenCalledWith("img");
  fireEvent.change(view.getByRole("searchbox"), {
    target: { value: "不存在" },
  });
  expect(view.queryByText("收音机.png")).toBeNull();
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
  expect(
    filterProjectAssets(records, "image", "", "imported").map(
      (file) => file.title,
    ),
  ).toEqual(["image/png"]);
});
