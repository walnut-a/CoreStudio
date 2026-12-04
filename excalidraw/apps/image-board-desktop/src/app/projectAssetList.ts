import {
  documentAssetFromLink,
  isDocumentAsset,
  isMarkdownName,
  markdownTitle,
  noteLink,
} from "../shared/projectDocumentAsset";
import type { ExcalidrawElement } from "@excalidraw/element/types";
import {
  presentationAssetFromLink,
  type PresentationFile,
} from "../shared/htmlPresentation";
import { copy, formatFileSize } from "./copy";
import {
  getImageAssetTimeLabel,
  type ImageAssetListItem,
} from "./imageAssetViewModel";

export type PresentationCard = {
  id: string;
  asset: string;
  name: string;
  deleted: boolean;
};
export type FileAssetListItem = Omit<
  ImageAssetListItem,
  "kind" | "fileId" | "sourceType" | "thumbnailDataUrl"
> & {
  kind: "html" | "markdown" | "attachment";
  asset: string;
  elementIds: string[];
};
export type ProjectAssetItem = ImageAssetListItem | FileAssetListItem;
export type AssetFilter =
  | "markdown"
  | "attachment"
  | "svg"
  | "all"
  | "html"
  | "image"
  | "generated"
  | "imported";

export function collectPresentationCards(
  elements: readonly ExcalidrawElement[],
) {
  const cards: PresentationCard[] = [];
  for (const element of elements) {
    if (element.type !== "embeddable") continue;
    const note =
      element.link === noteLink &&
      typeof element.customData?.markdown === "string";
    const asset = note
      ? "notes/" + element.id
      : documentAssetFromLink(element.link) ??
        presentationAssetFromLink(element.link);
    if (!asset) continue;
    const name = note
      ? markdownTitle(String(element.customData?.markdown))
      : element.customData?.presentationName;
    cards.push({
      id: element.id,
      asset,
      name: typeof name === "string" ? name : "",
      deleted: element.isDeleted,
    });
  }
  return cards;
}

export function buildProjectAssetList(
  images: ImageAssetListItem[],
  cards: PresentationCard[],
  files: PresentationFile[],
): ProjectAssetItem[] {
  const byAsset = new Map<string, PresentationCard[]>();
  for (const card of cards) {
    const group = byAsset.get(card.asset);
    if (group) group.push(card);
    else byAsset.set(card.asset, [card]);
  }
  const metadata = new Map(files.map((file) => [file.asset, file]));
  const fileItems = Array.from(
    new Set([...metadata.keys(), ...byAsset.keys()]),
  ).flatMap((asset): FileAssetListItem[] => {
    const group = byAsset.get(asset) ?? [];
    const elementIds = group
      .filter((card) => !card.deleted)
      .map((card) => card.id);
    const file = metadata.get(asset);
    if (!elementIds.length && !file) return [];
    const title =
      file?.name ||
      group.find((card) => card.name)?.name ||
      asset.replace(/-[a-f0-9-]{36}\.html$/, ".html");
    const kind = asset.startsWith("notes/")
      ? "markdown"
      : isDocumentAsset(asset)
      ? isMarkdownName(asset)
        ? "markdown"
        : "attachment"
      : "html";
    const label =
      kind === "html"
        ? copy.workbench.presentation
        : kind === "markdown"
        ? "Markdown"
        : copy.workbench.attachment;
    const sizeLabel = file ? formatFileSize(file.size) : "";
    return [
      {
        kind,
        id: kind + ":" + asset,
        asset,
        title,
        elementIds,
        createdAt: file?.createdAt ?? 0,
        timeLabel: file
          ? getImageAssetTimeLabel(new Date(file.createdAt).toISOString())
          : "",
        sizeLabel,
        sourceLabel: label,
        providerLabel: null,
        statusLabels: [
          elementIds.length
            ? copy.agentUi.imageAsset.onBoard
            : copy.agentUi.imageAsset.unused,
        ],
        searchText: [title, asset, label].join(" ").toLocaleLowerCase(),
      },
    ];
  });
  return [...images, ...fileItems].sort(
    (a, b) => b.createdAt - a.createdAt || a.id.localeCompare(b.id),
  );
}

export function filterProjectAssets(
  items: readonly ProjectAssetItem[],
  filter: AssetFilter,
  search: string,
) {
  const query = search.trim().toLocaleLowerCase();
  return items.filter(
    (item) =>
      (filter === "all" ||
        item.kind === filter ||
        ("fileId" in item && item.sourceType === filter)) &&
      item.searchText.includes(query),
  );
}
