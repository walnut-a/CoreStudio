import type { ImageRecordMap, SceneElement } from "./types";

// Use the first visible placement in reading order, not the drawing's z-order.
export function gallerySection(
  id: string,
  name: string,
  elements: readonly SceneElement[],
  records: ImageRecordMap,
) {
  const seen = new Set<string>();
  const images = elements
    .filter((el) => !el.isDeleted && el.type === "image" && el.fileId)
    .sort((a, b) => a.y - b.y || a.x - b.x)
    .flatMap((el) => {
      const fileId = el.fileId!;
      if (seen.has(fileId)) return [];
      seen.add(fileId);
      const record = records[fileId];
      return [
        {
          fileId,
          elementId: el.id,
          boardId: id,
          boardName: name,
          key: JSON.stringify([id, fileId]),
          ratio: record?.width && record.height ? record.width / record.height : el.width / el.height,
          title: record?.fileName || fileId,
          revision: record?.contentHash,
          record,
        },
      ];
    });
  return { id, name, images };
}

export type GallerySection = ReturnType<typeof gallerySection>;
export type GalleryImage = GallerySection["images"][number];
