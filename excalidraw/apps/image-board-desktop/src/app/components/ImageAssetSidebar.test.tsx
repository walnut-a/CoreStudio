import { fireEvent, render } from "@testing-library/react";
import { expect, it, vi } from "vitest";
import { buildProjectAssetList } from "../projectAssetList";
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
  const select = vi.fn();
  const view = render(
    <ImageAssetSidebar
      open
      onOpenChange={() => {}}
      records={records}
      onSelectPresentation={select}
      contentDrawer={{ tab: "assets", onTabChange: () => {}, generation: null }}
    />,
  );
  fireEvent.change(view.getByRole("searchbox"), { target: { value: "评审" } });
  fireEvent.click(view.getByRole("button", { name: "Markdown" }));
  expect(view.queryByText("评审演示.html")).toBeNull();
  fireEvent.click(view.getByText("评审.md"));
  expect(select).toHaveBeenCalledWith(
    expect.objectContaining({ kind: "markdown" }),
  );
});
