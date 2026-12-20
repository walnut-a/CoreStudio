import { expect, it } from "vitest";
import {
  collectPresentationCards,
  buildProjectAssetList,
  filterProjectAssets,
} from "./projectAssetList";
import { PRESENTATION_LINK_PREFIX } from "../shared/htmlPresentation";
import type { ExcalidrawElement } from "@excalidraw/element/types";
import { buildImageAssetItems } from "./imageAssetViewModel";
import type { ImageRecord } from "../shared/projectTypes";

it("distinguishes same-name imports, shared card copies and files removed from the canvas", () => {
  const asset = (n: number) =>
    "Demo-00000000-0000-0000-0000-00000000000" + n + ".html";
  const element = (id: string, n: number, deleted = false) =>
    ({
      id,
      type: "embeddable",
      link: PRESENTATION_LINK_PREFIX + asset(n),
      customData: { presentationName: "Demo.HTML" },
      isDeleted: deleted,
    } as unknown as ExcalidrawElement);
  const cards = collectPresentationCards([
    element("one", 1),
    element("copy", 1),
    element("two", 2),
    element("gone", 3, true),
    { ...element("url", 1), link: "https://example.org" },
  ]);
  const images = buildImageAssetItems({
    imageRecords: {
      photo: {
        fileId: "photo",
        sourceType: "imported",
        sourceFileName: "Demo.png",
        createdAt: "2026-12-04",
        width: 2,
        height: 3,
      } as ImageRecord,
    },
    sceneImageFileIds: ["photo"],
  });
  const list = buildProjectAssetList(
    images,
    cards,
    [1, 2, 3].map((n) => ({ asset: asset(n), size: 1024, createdAt: n })),
  );
  expect(filterProjectAssets(list, "all", " demo ")).toHaveLength(4);
  expect(filterProjectAssets(list, "image", "PNG").map((i) => i.id)).toEqual([
    "photo",
  ]);
  expect(filterProjectAssets(list, "image", "", "generated")).toHaveLength(0);
  expect(filterProjectAssets(list, "all", "", "generated")).toEqual(list);
  const html = filterProjectAssets(list, "html", "Demo").filter(
    (i) => "elementIds" in i,
  );
  expect(html.map((i) => i.elementIds)).toEqual([[], ["two"], ["one", "copy"]]);
});
