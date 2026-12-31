import ImmersiveGallery from "./ImmersiveGallery";
import React from "react";
import { act, fireEvent, render, screen } from "@testing-library/react";
import { expect, it, vi } from "vitest";
import { gallerySection } from "../../kernel/gallery";
import { WorkbenchTopbar } from "../ui/WorkbenchTopbar";
import { copy } from "../ui/copy";
import { layoutGallery, galleryAnchor, restoreGalleryTop } from "./galleryWall";
import { adjacentTile, getBrowseWindow, buildBrowseLayout } from "./browseLayout";

it("opens the current canvas from a single gallery menu entry", () => {
  const open = vi.fn();
  render(<WorkbenchTopbar projectName="A" onFit={vi.fn()} onSettings={vi.fn()} onGallery={open} />);
  expect(screen.queryByRole("button", { name: copy.gallery.canvas })).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: /^A ·/ }));
  expect(screen.queryByText(copy.gallery.project)).toBeNull();
  fireEvent.click(screen.getByRole("menuitem", { name: copy.gallery.title }));
  expect(open).toHaveBeenCalledWith("canvas");
  expect(screen.queryByRole("menu")).toBeNull();
});

it("orders by location and excludes deleted images and non-image elements before deduplication", () => {
  const image = { id: "a", fileId: "a", type: "image", x: 10, y: 0, width: 10, height: 20 };
  const elements = [
    { ...image, id: "below", y: 40 },
    { ...image, id: "deleted", isDeleted: true, y: -20 },
    image,
    { ...image, id: "left", fileId: "b", x: 0 },
    { ...image, type: "rectangle", fileId: "c" },
  ];
  const section = gallerySection("board", "A", elements, {});
  expect(section.images.map((i) => i.elementId)).toEqual(["left", "a"]);
  expect(elements[0].id).toBe("below");
});

it("preserves panoramic image ratios and leaves short final rows unscaled", () => {
  const { tiles } = buildBrowseLayout([6, 0.2, 1], 1200, 1, true);
  expect(tiles.map((t) => t.width / t.height)).toEqual([6, 0.2, 1]);
  expect(tiles[2].height).toBe(360);
});

function withWall(elements: unknown[], check: (container: HTMLElement) => void) {
  const ws = {
    snapshot: { projectId: "a", meta: { name: "Study" }, scene: { elements }, imageRecords: {} },
    getLocalScene: () => undefined,
    client: { fetchAssetBlob: () => new Promise(() => {}) },
  } as unknown as React.ComponentProps<typeof ImmersiveGallery>["ws"];
  const dialog = HTMLDialogElement.prototype;
  const original: PropertyDescriptorMap = Object.getOwnPropertyDescriptors(dialog);
  Object.assign(dialog, {
    showModal(this: HTMLDialogElement) {
      this.open = true;
    },
    close(this: HTMLDialogElement) {
      this.open = false;
    },
  });
  let view: ReturnType<typeof render> | undefined;
  try {
    view = render(
      <ImmersiveGallery
        ws={ws}
        initial="canvas"
        memory={new Map()}
        onCopyText={vi.fn()}
        onClose={vi.fn()}
      />,
    );
    check(view.container);
  } finally {
    view?.unmount();
    for (const key of ["showModal", "close"]) {
      if (original[key]) Object.defineProperty(dialog, key, original[key]);
      else Reflect.deleteProperty(dialog, key);
    }
  }
}

it("keeps the wall free of zoom controls while retaining project navigation", () => {
  withWall([], (container) => {
    expect(container.querySelector('input[type="range"]')).toBeNull();
    const bar = container.querySelector(".cs-gallery-bar")!;
    expect(bar.querySelectorAll("button")).toHaveLength(2);
    expect(bar.textContent).toBe("");
    const more = screen.getByRole("button", { name: copy.assetLibrary.more });
    fireEvent.click(more);
    expect(screen.getByRole("menuitemradio", { name: copy.workspace.currentCanvas })).toHaveAttribute(
      "aria-checked",
      "true",
    );
    fireEvent.keyDown(document.activeElement!, { key: "Escape" });
    expect(more).toHaveFocus();
    expect(screen.queryByRole("menu")).toBeNull();
    fireEvent.click(more);
    fireEvent.click(screen.getByRole("menuitemradio", { name: copy.gallery.all }));
    expect(screen.queryByRole("menu")).toBeNull();
    expect(screen.getByText(copy.gallery.none)).toBeInTheDocument();
    expect(container.querySelector(".cs-gallery-empty button")).toHaveTextContent(copy.gallery.back);
  });
});

it("keeps gallery navigation and the toolbar visible after inactivity", () => {
  vi.useFakeTimers();
  try {
    const elements = ["a", "b"].map((id, x) => ({
      id,
      type: "image",
      fileId: id,
      width: 100,
      height: 100,
      x,
      y: 0,
    }));
    withWall(elements, (container) => {
      const check = () => {
        act(() => {
          vi.advanceTimersByTime(3500);
        });
        expect(container.querySelector('[data-idle="true"], .is-idle')).toBeNull();
      };
      check();
      const tile = container.querySelector<HTMLElement>(".cs-gallery-tile")!;
      tile.scrollIntoView = vi.fn();
      fireEvent.click(tile);
      expect(container.querySelector(".v2-ql-nav")).toBeTruthy();
      expect(container.querySelector(".cs-gallery-count")).toHaveTextContent("01 / 02");
      check();
    });
  } finally {
    vi.useRealTimers();
  }
});

it("returns to the wall only for a stationary backdrop click, even with pointer capture", () => {
  withWall([{ id: "a", type: "image", fileId: "a", width: 100, height: 100, x: 0, y: 0 }], (container) => {
    const tile = container.querySelector<HTMLElement>(".cs-gallery-tile")!;
    tile.scrollIntoView = vi.fn();
    fireEvent.click(tile);
    expect(container.querySelector(".cs-gallery-bar")).toBeNull();
    expect(container.querySelector(".cs-gallery-count")).toHaveTextContent("01 / 01");
    expect(screen.getByRole("button", { name: copy.inspector.title })).toBeDisabled();
    const stage = container.querySelector(".image-browse-detail__stage")!;
    const frame = container.querySelector(".image-browse-original__frame")!;
    expect(frame).toHaveStyle("--image-aspect-ratio: 1");
    const press = (target: Element, x = 20) => {
      const event = new MouseEvent("pointerdown", { bubbles: true, clientX: x, clientY: 20 });
      Object.defineProperty(event, "isPrimary", { value: true });
      fireEvent(target, event);
    };
    press(frame);
    fireEvent.click(stage, { clientX: 20, clientY: 20 });
    press(stage);
    fireEvent(stage, new MouseEvent("pointermove", { bubbles: true, clientX: 90, clientY: 20 }));
    fireEvent.click(stage, { clientX: 20, clientY: 20 });
    expect(stage).toBeInTheDocument();
    press(stage);
    fireEvent.click(stage, { clientX: 20, clientY: 20 });
    expect(stage).not.toBeInTheDocument();
    expect(tile).toHaveFocus();
  });
});

it("bounds a project wall and restores the visible image after reflow across sections", () => {
  const elements = Array.from({ length: 500 }, (_, i) => ({
    id: String(i),
    fileId: String(i),
    type: "image",
    x: i,
    y: 0,
    width: 600,
    height: 400,
  }));
  const sections = ["a", "b"].map((id) => gallerySection(id, id, elements, {}));
  const wide = layoutGallery(sections, 1200, true);
  const previous = wide.tiles[499];
  expect(wide.headings[1].top - (previous.top + previous.height)).toBe(24);
  expect(wide.tiles[500].top - wide.headings[1].top).toBe(52);
  const top = wide.tiles[600].top + 38;
  const range = getBrowseWindow(wide, 720, top);
  expect(wide.tiles[range.start].top).toBeLessThanOrEqual(top - 576);
  expect(wide.tiles[range.end - 1].top + wide.tiles[range.end - 1].height).toBeGreaterThanOrEqual(
    top + 720 + 576,
  );
  expect(range.end - range.start).toBeLessThan(45);
  const anchor = galleryAnchor(wide, top);
  const narrow = layoutGallery(sections, 580, true);
  const restored = restoreGalleryTop(narrow, anchor);
  expect(restored).toBe(narrow.tiles[wide.byKey.get(anchor.key!)!].top + 38);
  expect(adjacentTile(wide, 499, "ArrowDown")).toBeGreaterThanOrEqual(500);
  expect(adjacentTile(wide, 500, "ArrowUp")).toBeLessThan(500);
});

it("keeps the original 24px gallery gutters without changing the materials pane", () => {
  const wall = buildBrowseLayout([1, 1, 1, 1, 1], 440, 1, true);
  expect(wall.tiles[1].left - wall.tiles[0].width).toBe(24);
  expect(wall.rows[1].top - wall.rows[0].height).toBe(24);
  expect(wall.tiles[4].height).toBe(208);
  const pane = buildBrowseLayout([1, 1], 440);
  expect(pane.tiles[1].left - pane.tiles[0].width).toBe(8);
});

it("keeps a bounded filmstrip and returns to the selected wall tile", () => {
  const elements = Array.from({ length: 100 }, (_, x) => ({
    id: String(x),
    fileId: String(x),
    type: "image",
    x,
    y: 0,
    width: 100,
    height: 100,
  }));
  withWall(elements, (container) => {
    const tile = container.querySelector<HTMLElement>(".cs-gallery-tile")!;
    tile.scrollIntoView = vi.fn();
    fireEvent.click(tile);
    const strip = container.querySelector(".cs-gallery-strip")!;
    expect(strip.querySelectorAll("button")).toHaveLength(5);
    expect(screen.getByRole("button", { name: copy.gallery.prev })).toBeDisabled();
    expect(strip.querySelector("button")).toHaveAttribute("aria-current", "true");
    expect(container.querySelector(".cs-gallery-backdrop canvas")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: copy.gallery.wall }));
    expect(tile).toHaveFocus();
  });
});

it("shows three portfolio images across a desktop wall, retaining their proportions", () => {
  const layout = buildBrowseLayout([1.38, 0.79, 1, 1, 1.08, 1.29], 1320, 1, true);
  expect(layout.rows.map((row) => row.end)).toEqual([3, 6]);
  expect(layout.tiles[0].width / layout.tiles[0].height).toBeCloseTo(1.38);
});

it("keeps wall sizing inside More and supports keyboard reset", () => {
  withWall([], (container) => {
    const dialog = container.querySelector("dialog")!;
    const more = screen.getByRole("button", { name: copy.assetLibrary.more });
    const slider = () => screen.getByRole("slider", { name: copy.workspace.thumbnailSize });
    fireEvent.click(more);
    expect(slider()).toHaveValue("75");
    fireEvent.change(slider(), { target: { value: "100" } });
    fireEvent.keyDown(slider(), { key: "ArrowLeft" });
    expect(slider()).toHaveValue("100");
    fireEvent.keyDown(slider(), { key: "Escape" });
    expect(more).toHaveFocus();
    fireEvent.keyDown(dialog, { key: "-" });
    fireEvent.click(more);
    expect(slider()).toHaveValue("95");
    fireEvent.keyDown(slider(), { key: "Escape" });
    fireEvent.keyDown(dialog, { key: "0" });
    fireEvent.click(more);
    expect(slider()).toHaveValue("75");
  });
});

it("fits more images by default and keeps the anchored photo visible across zoom levels", () => {
  const images = Array.from({ length: 100 }, (_, i) => ({
    type: "image",
    id: String(i),
    fileId: String(i),
    x: i,
    y: 0,
    width: 100,
    height: 100,
  }));
  const board = gallerySection("a", "A", images, {});
  const compact = layoutGallery([board], 1320, false);
  const original = layoutGallery([board], 1320, false, 100);
  expect(compact.rows[0].end).toBe(4);
  expect(original.rows[0].end).toBe(3);
  const pos = galleryAnchor(original, original.tiles[36].top + 24);
  expect(restoreGalleryTop(compact, pos)).toBe(compact.tiles[36].top + 24);
  const point = { key: pos.key, offset: 215, fraction: 0.4 };
  for (const wall of [compact, original]) {
    const tile = wall.tiles[36];
    expect(tile.top + tile.height * 0.4 - restoreGalleryTop(wall, point)).toBeCloseTo(215);
  }
});

it("consumes pinch zoom on the wall without taking over ordinary scrolling", () => {
  vi.useFakeTimers();
  try {
    withWall(
      [{ id: "a", fileId: "a", type: "image", width: 100, height: 100, x: 0, y: 0 }],
      (container) => {
        const tile = container.querySelector(".cs-gallery-tile")!;
        const wheel = (ctrlKey: boolean, deltaY: number) =>
          fireEvent.wheel(tile, { ctrlKey, deltaY, cancelable: true });
        expect(wheel(false, 42)).toBe(true);
        const content = tile.parentElement!;
        expect(wheel(true, -1)).toBe(false);
        act(() => {
          vi.advanceTimersByTime(25);
        });
        expect(content.style.transform).toContain("scale(1.01");
        wheel(true, -23);
        act(() => {
          vi.advanceTimersByTime(180);
        });
        expect(content.style.transform).toBe("");
        const more = screen.getByRole("button", { name: copy.assetLibrary.more });
        fireEvent.click(more);
        const slider = () =>
          screen.getByRole("slider", { name: copy.workspace.thumbnailSize }) as HTMLInputElement;
        expect(slider().valueAsNumber).toBeGreaterThan(85);
        fireEvent.keyDown(slider(), { key: "Escape" });
        wheel(true, 300);
        act(() => {
          vi.advanceTimersByTime(180);
        });
        fireEvent.click(more);
        expect(slider().valueAsNumber).toBe(30);
        fireEvent.keyDown(slider(), { key: "Escape" });
        wheel(true, -300);
        act(() => {
          vi.advanceTimersByTime(180);
        });
        fireEvent.click(more);
        expect(slider().valueAsNumber).toBe(200);
      },
    );
  } finally {
    vi.useRealTimers();
  }
});
