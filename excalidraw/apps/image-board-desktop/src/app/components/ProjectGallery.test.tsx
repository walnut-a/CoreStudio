import { fireEvent, render, waitFor } from "@testing-library/react";
import { it, expect, vi } from "vitest";
import type { DesktopBridgeApi } from "../../shared/desktopBridgeTypes";
import type { ImageRecordMap } from "../../shared/projectTypes";
import { createWorkspace } from "../workspace";
import type { AssetView } from "../projectAssetList";
import { buildImageAssetItems } from "../imageAssetViewModel";
import { buildProjectAssetList, initialAssetView } from "../projectAssetList";
import { createImageAssetThumbnailStore } from "../imageAssetThumbnailStore";
import { WorkspaceProvider } from "./Workspace";
import { ProjectGallery } from "./ProjectGallery";
import { ImageBrowseView } from "./ImageBrowseView";
import { copy } from "../copy";

it("presents on-board mixed assets strictly 1:1 with the canvas, excludes unused files, and only requests safe covers", async () => {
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
    unused: {
      fileId: "unused",
      mimeType: "image/png",
      assetPath: "assets/removed.png",
      sourceFileName: "removed.png",
      sourceType: "imported",
      width: 100,
      height: 100,
      createdAt: "2026-12-01",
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
  const cards = files.map((file, i) => ({
    id: `e-${i}`,
    asset: file.asset,
    name: file.name,
    deleted: false,
  }));
  const items = buildProjectAssetList(
    buildImageAssetItems({ imageRecords: records, sceneImageFileIds: ["a"] }),
    cards,
    files,
  );
  const onCanvas = new Set(["a"]);
  const onBoardItems = items.filter((item) =>
    "fileId" in item ? onCanvas.has(item.fileId) : item.elementIds.length > 0,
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
  const clear = vi.fn();
  const renderGallery = (filter: AssetView = initialAssetView, list = true) => (
    <WorkspaceProvider workspace={{ state: createWorkspace(), dispatch }}>
      <ProjectGallery
        view={filter}
        list={list}
        clearFilters={clear}
        project="/p"
        bridge={bridge}
        records={records}
        items={items}
        onCanvas={onCanvas}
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
  const view = render(renderGallery());
  expect(
    view
      .getAllByRole("option")
      .filter((node) => node.hasAttribute("data-source-row"))
      .map((node) => node.getAttribute("aria-label")),
  ).toEqual(onBoardItems.map((item) => item.title));
  expect(view.queryByRole("option", { name: "removed.png" })).toBeNull();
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
    ["memo.md"],
  );
  expect(add).not.toHaveBeenCalled();
  view.rerender(
    renderGallery(
      { ...initialAssetView, filter: "image", query: "photo" },
      false,
    ),
  );
  expect(view.queryByRole("option", { name: "paper.pdf" })).toBeNull();
  const tile = view.getByRole("option", { name: "photo.png" });
  expect(
    parseFloat(tile.style.width) / parseFloat(tile.style.height),
  ).toBeCloseTo(0.5);
  view.rerender(renderGallery({ ...initialAssetView, query: "missing" }));
  fireEvent.click(view.getByRole("button", { name: copy.browse.clearFilters }));
  await waitFor(() => expect(clear).toHaveBeenCalledOnce());
});
