import {
  MAX_PATCH_JSON_BYTES,
  MAX_PATCH_TEXT_BYTES,
  MAX_TEXT_BYTES,
} from "../sceneDocuments";
import { kernelError } from "./types";

export function decodeDocumentPatch(bytes: Buffer) {
  try {
    const size = bytes.readUInt32BE(0);
    let offset = size + 4;
    if (
      size > MAX_PATCH_JSON_BYTES ||
      bytes.length - offset > MAX_PATCH_TEXT_BYTES
    )
      throw new Error();
    const decode = new TextDecoder("utf-8", { fatal: true, ignoreBOM: true });
    const { change, parts } = JSON.parse(
      decode.decode(bytes.subarray(4, offset)),
    );
    if (!Array.isArray(change?.upsert) || !Array.isArray(parts))
      throw new Error();
    for (const [index, length] of parts) {
      const el = change.upsert[index];
      if (
        !Number.isSafeInteger(index) ||
        !Number.isSafeInteger(length) ||
        length <= 0 ||
        length > MAX_TEXT_BYTES ||
        el?.type !== "embeddable" ||
        el.customData?.markdown !== ""
      )
        throw new Error();
      el.customData.markdown = decode.decode(
        bytes.subarray(offset, offset + length),
      );
      offset += length;
    }
    if (offset !== bytes.length) throw new Error();
    return change;
  } catch {
    throw kernelError("BAD_REQUEST", "文档数据不完整，未保存。");
  }
}
