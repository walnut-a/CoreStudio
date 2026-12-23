import { expect, it } from "vitest";
import { partsToPromptText } from "./GenerationComposer";

it("only submits references and crops that are present in the edited prompt", () => {
  const crop = { x: 12, y: 16, width: 120, height: 80, naturalWidth: 640, naturalHeight: 480 };
  const ref = { enabled: true, label: "图", elementCount: 1, textCount: 0 };
  const refs = [
    { ...ref, id: "pending", source: { fileIds: ["a"] } },
    { ...ref, id: "active", source: { fileIds: ["b"], crop } },
    { ...ref, id: "removed", source: { fileIds: ["b"], crop: { ...crop, x: 200 } } },
  ];
  const text = { type: "text" as const, text: "只看这里" };
  expect(partsToPromptText([text], refs)).toEqual({ text: text.text, fileIds: [], referenceCrops: {}, active: [] });
  expect(partsToPromptText([text, { type: "reference", referenceId: "active" }], refs)).toEqual({
    text: "只看这里图1", fileIds: ["b"], referenceCrops: { b: crop }, active: [refs[1]],
  });
});
