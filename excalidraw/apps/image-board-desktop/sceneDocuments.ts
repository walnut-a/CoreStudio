import type { ScenePatch } from "./kernel/scenePatch";

export const DOCUMENT_PATCH = "application/x-corestudio-scene-documents";
export const MAX_TEXT_BYTES = 16 * 1024 * 1024;
export const MAX_PATCH_TEXT_BYTES = 96 * 1024 * 1024;
export const MAX_PATCH_JSON_BYTES = 32 * 1024 * 1024;

// Keep document bytes out of JSON escaping, but retain a single revision,
// conflict check and durable acknowledgement for the whole edit.
export function encodeDocumentPatch(change: ScenePatch) {
  const contents: Uint8Array<ArrayBuffer>[] = [];
  const parts: [number, number][] = [];
  const encoder = new TextEncoder();
  let total = 0;
  const upsert = change.upsert.map((el, index) => {
    const text = el.customData?.markdown;
    if (el.type !== "embeddable" || typeof text !== "string" || !text.length)
      return el;
    const data = encoder.encode(text);
    total += data.byteLength;
    if (data.length > MAX_TEXT_BYTES || total > MAX_PATCH_TEXT_BYTES) {
      throw Object.assign(new Error("文档过大，请缩短正文或分批添加。"), {
        status: 413,
      });
    }
    contents.push(data);
    parts.push([index, data.length]);
    return { ...el, customData: { ...el.customData, markdown: "" } };
  });
  const header = encoder.encode(
    JSON.stringify({ change: { ...change, upsert }, parts }),
  );
  const prefix = new Uint8Array(4);
  new DataView(prefix.buffer).setUint32(0, header.length);
  const payload = new Uint8Array(4 + header.length + total);
  let offset = 0;
  for (const bytes of [prefix, header, ...contents]) {
    payload.set(bytes, offset);
    offset += bytes.length;
  }
  return payload;
}
