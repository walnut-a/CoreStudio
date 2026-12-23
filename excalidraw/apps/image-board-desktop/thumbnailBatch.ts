// Request order is also response order. Each big-endian uint32 header packs
// a MIME index in the high byte and payload length below it. Zero = retry singly.
export const MAX_THUMBS = 24;
export const MAX_THUMB_BYTES = 256 * 1024;
export const THUMB_TYPES = ["image/jpeg", "image/png", "image/webp"];
export const THUMB_BATCH_TYPE = "application/vnd.corestudio.thumbnails-v1";
export type ThumbKey = [fileId: string, hash: string | null];
