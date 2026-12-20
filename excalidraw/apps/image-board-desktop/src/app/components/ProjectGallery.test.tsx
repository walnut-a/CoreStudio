import { fireEvent, render, waitFor } from "@testing-library/react";
import { it, expect, vi } from "vitest";
import type { DesktopBridgeApi } from "../../shared/desktopBridgeTypes";
import type { ImageRecordMap } from "../../shared/projectTypes";
import { createWorkspace, type GridPane } from "../workspace";
import { buildImageAssetItems } from "../imageAssetViewModel";
import { buildProjectAssetList, initialAssetView } from "../projectAssetList";
import { createImageAssetThumbnailStore } from "../imageAssetThumbnailStore";
import { WorkspaceProvider } from "./Workspace";
import { ProjectGallery } from "./ProjectGallery";
import { ImageBrowseView } from "./ImageBrowseView";
import { copy } from "../copy";

it("presents the same mixed and unused assets as the drawer and only requests safe covers", async () => {
  const records = {
    a: {
      fileId: "a",
      mimeType: "image/png",
      assetPath: "assets/photo.png",
      sourceFileName: "photo.png",
      sourceType: "imported",
      width: 100,
      height: 200,
      createdAt: "2026-12-02",
    },
  } as ImageRecordMap;
  const doc = (name: string) =>
    "files/12345678-0000-0000-0000-000000000003/" + name;
  const files = [
    "demo.html",
    doc("memo.md"),
    doc("paper.pdf"),
    doc("film.mp4"),
    doc("sound.mp3"),
    doc("part.zip"),
  ].map((asset, i) => ({
    asset,
    name: asset.split("/").pop()!,
    createdAt: 10 - i,
    size: 20,
  }));
  const items = buildProjectAssetList(
    buildImageAssetItems({ imageRecords: records, sceneImageFileIds: [] }),
    [],
    files,
  );
  const bridge = {
    accessDocument: vi.fn(async () => "摘要"),
    presentationCover: vi.fn(async () => ""),
    openHtmlPresentation: vi.fn(),
  } as unknown as DesktopBridgeApi;
  const dispatch = vi.fn(),
    load = vi.fn(),
    preview = vi.fn(),
    add = vi.fn();
  const store = createImageAssetThumbnailStore();
  const renderGallery = (pane: GridPane) => (
    <WorkspaceProvider
      workspace={{ state: createWorkspace(), dispatch }}
      roots={[]}
    >
      <ProjectGallery
        pane={pane}
        project="/p"
        bridge={bridge}
        records={records}
        items={items}
        onCanvas={new Set()}
        getSlides={() => []}
        preview={preview}
        actions={{
          add,
          locate: vi.fn(),
          startDrag: vi.fn(),
          cancelDrag: vi.fn(),
        }}
        notify={vi.fn()}
        renderGrid={(tiles, collection) => (
          <ImageBrowseView
            items={tiles}
            projectPath="/p"
            collection={collection}
            imageRecords={records}
            onCopyColor={vi.fn()}
            onCopyText={vi.fn()}
            thumbnailStore={store}
            onVisibleFileIdsChange={load}
            readOriginal={vi.fn()}
            onBackToCanvas={vi.fn()}
            onLocateImage={vi.fn()}
          />
        )}
      />
    </WorkspaceProvider>
  );
  const pane: GridPane = {
    id: "grid-4",
    kind: "grid",
    weight: 1,
    hidden: false,
  };
  const view = render(renderGallery(pane));
  expect(
    view
      .getAllByRole("option")
      .filter((node) => node.hasAttribute("data-source-row"))
      .map((node) => node.getAttribute("aria-label")),
  ).toEqual(items.map((item) => item.title));
  const documentTile = view.getByRole("option", { name: "paper.pdf" });
  expect(documentTile.title).toContain(doc("paper.pdf"));
  expect(documentTile.textContent).not.toContain("files/");
  expect(documentTile.querySelector("small")?.textContent).toContain("PDF");
  expect(load).toHaveBeenCalledWith(["a"]);
  expect(await view.findByText("摘要")).toBeTruthy();
  expect(bridge.accessDocument).toHaveBeenCalledWith(
    "/p",
    doc("memo.md"),
    "read-text",
  );
  expect(bridge.accessDocument).toHaveBeenCalledWith(
    "/p",
    doc("paper.pdf"),
    "thumbnail",
  );
  expect(bridge.accessDocument).toHaveBeenCalledWith(
    "/p",
    doc("film.mp4"),
    "thumbnail",
  );
  expect(bridge.accessDocument).toHaveBeenCalledTimes(3);
  expect(bridge.presentationCover).toHaveBeenCalledWith("/p", "demo.html");
  expect(bridge.openHtmlPresentation).not.toHaveBeenCalled();
  fireEvent.doubleClick(view.getByRole("option", { name: "memo.md" }));
  expect(preview.mock.calls[0][0].map((s: { name: string }) => s.name)).toEqual(
    ["photo.png", "demo.html", "memo.md", "paper.pdf", "film.mp4", "sound.mp3"],
  );
  expect(add).not.toHaveBeenCalled();
  view.rerender(
    renderGallery({
      ...pane,
      assets: { ...initialAssetView, filter: "image", query: "photo" },
    }),
  );
  expect(view.queryByRole("option", { name: "paper.pdf" })).toBeNull();
  const tile = view.getByRole("option", { name: "photo.png" });
  expect(
    parseFloat(tile.style.width) / parseFloat(tile.style.height),
  ).toBeCloseTo(0.5);
  fireEvent.change(view.getByRole("searchbox"), {
    target: { value: "missing" },
  });
  expect(dispatch).toHaveBeenCalledWith({
    type: "assets",
    id: pane.id,
    assets: { filter: "image", imageSource: "all", query: "missing" },
  });
  view.rerender(
    renderGallery({
      ...pane,
      assets: { ...initialAssetView, query: "missing" },
    }),
  );
  fireEvent.click(view.getByRole("button", { name: copy.browse.clearFilters }));
  await waitFor(() =>
    expect(dispatch).toHaveBeenLastCalledWith({
      type: "assets",
      id: pane.id,
      assets: initialAssetView,
    }),
  );
});
