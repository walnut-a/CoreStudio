import { expect, it } from "vitest";
import {
  documentKindForDrop,
  documentAssetFromLink,
  documentLink,
} from "./projectDocumentAsset";
it("preserves native canvas and image drops and round trips project document cards", () => {
  expect(
    [
      "board.excalidraw",
      "library.excalidrawlib",
      "photo.png",
      "diagram.svg",
      "demo.HTML",
    ].map(documentKindForDrop),
  ).toEqual([null, null, null, null, null]);
  expect(
    ["notes.MD", "deck.pdf", "设计.step"].map(documentKindForDrop),
  ).toEqual(["markdown", "attachment", "attachment"]);
  const asset = "files/44444444-4444-4444-8444-444444444444/材料 #1.md";
  expect(documentAssetFromLink(documentLink(asset))).toBe(asset);
  expect(documentAssetFromLink(documentLink("../secret.md"))).toBeNull();
});
