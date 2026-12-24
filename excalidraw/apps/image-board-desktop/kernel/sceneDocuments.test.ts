import { expect, it } from "vitest";
import { encodeDocumentPatch } from "../sceneDocuments";
import { decodeDocumentPatch } from "./sceneDocuments";
import { noteCard } from "./cards";

it("rejects damaged or trailing document bytes and preserves the full text", () => {
  const change = {
    upsert: [noteCard("\uFEFF正文\n", "note.txt", "text")],
    remove: [],
  };
  const bytes = Buffer.from(encodeDocumentPatch(change));
  expect(decodeDocumentPatch(bytes)).toEqual(change);
  expect(() => decodeDocumentPatch(bytes.subarray(0, -1))).toThrow(
    "文档数据不完整",
  );
  expect(() =>
    decodeDocumentPatch(Buffer.concat([bytes, Buffer.alloc(1)])),
  ).toThrow("文档数据不完整");
});
