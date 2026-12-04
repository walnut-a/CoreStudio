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
export type HtmlAssetListItem = Omit<
  ImageAssetListItem,
  "kind" | "fileId" | "sourceType" | "thumbnailDataUrl"
> & {
  kind: "html";
  asset: string;
  elementIds: string[];
};
export type ProjectAssetItem = ImageAssetListItem | HtmlAssetListItem;
export type AssetFilter = "all" | "html" | "image" | "generated" | "imported";

export function collectPresentationCards(
  elements: readonly ExcalidrawElement[],
) {
  const cards: PresentationCard[] = [];
  for (const element of elements) {
    if (element.type !== "embeddable") continue;
    const asset = presentationAssetFromLink(element.link);
    if (!asset) continue;
    const name = element.customData?.presentationName;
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
  const html = Array.from(
    new Set([...metadata.keys(), ...byAsset.keys()]),
  ).flatMap((asset): HtmlAssetListItem[] => {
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
    const sizeLabel = file ? formatFileSize(file.size) : "";
    return [
      {
        kind: "html",
        id: "html:" + asset,
        asset,
        title,
        elementIds,
        createdAt: file?.createdAt ?? 0,
        timeLabel: file
          ? getImageAssetTimeLabel(new Date(file.createdAt).toISOString())
          : "",
        sizeLabel,
        sourceLabel: copy.workbench.presentation,
        providerLabel: null,
        statusLabels: [
          elementIds.length
            ? copy.agentUi.imageAsset.onBoard
            : copy.agentUi.imageAsset.unused,
        ],
        searchText: [title, asset, "HTML"].join(" ").toLocaleLowerCase(),
      },
    ];
  });
  return [...images, ...html].sort(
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
        (item.kind === "image" && item.sourceType === filter)) &&
      item.searchText.includes(query),
  );
}
