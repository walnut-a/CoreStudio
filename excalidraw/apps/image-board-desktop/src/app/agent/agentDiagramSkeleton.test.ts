import { describe, expect, it } from "vitest";
import {
  convertDiagramSkeletons,
  parseDiagramSkeleton,
} from "./agentDiagramSkeleton";
import { parsePreviewTarget } from "../../shared/agentDiagramPreview";

describe("diagram skeleton", () => {
  it.each([
    "{",
    JSON.stringify({ elements: [], files: {} }),
    JSON.stringify([{ type: "iframe" }]),
    JSON.stringify([
      { type: "rectangle", label: { dataURL: "data:image/png;base64,test" } },
    ]),
    JSON.stringify([{ type: "image", width: 100, height: 10 }]),
    JSON.stringify(Array.from({ length: 501 }, () => ({ type: "rectangle" }))),
  ])("rejects invalid input", (source) => {
    expect(() => parseDiagramSkeleton(source)).toThrow();
  });
  it("tags bound labels and enforces the native element limit after expansion", () => {
    const input = parseDiagramSkeleton(
      JSON.stringify({
        elements: [
          { type: "rectangle", id: "product", label: { text: "模块" } },
        ],
      }),
    );
    const native = convertDiagramSkeletons(input, "diagram", "skeleton");
    expect(native).toHaveLength(2);
    for (const e of native)
      expect(e.customData?.corestudioDiagram).toMatchObject({
        diagramId: "diagram",
        format: "skeleton",
        semanticId: expect.any(String),
      });
    expect(native[0].id).not.toBe("product");
    expect(() =>
      convertDiagramSkeletons(
        Array.from({ length: 251 }, (_, i) => ({ ...input[0], id: String(i) })),
        "big",
        "skeleton",
      ),
    ).toThrow(/500/);
  });
});
it("rejects ambiguous and unbounded preview targets", () => {
  for (const target of [
    {},
    { selectionOnly: true, diagramId: "a" },
    { elementIds: [] },
    { diagramId: "a", maxDimension: 2049 },
    { selectionOnly: true, maxDimension: 0 },
  ]) {
    expect(() => parsePreviewTarget(target)).toThrow();
  }
});

it.each([null, { type: 1 }, { type: 2, value: 12 }, { type: 3 }])(
  "preserves native roundness %j through conversion",
  (roundness) => {
    const skeleton = parseDiagramSkeleton(
      JSON.stringify([{ type: "rectangle", roundness }]),
    );
    expect(
      convertDiagramSkeletons(skeleton, "round", "skeleton")[0].roundness,
    ).toEqual(roundness);
  },
);

it.each([
  { type: 4 },
  { type: "3" },
  { type: 3, value: "12" },
  { type: 3, url: "image" },
])("rejects invalid roundness %j", (roundness) => {
  expect(() =>
    parseDiagramSkeleton(JSON.stringify([{ type: "rectangle", roundness }])),
  ).toThrow();
});
it("checks the element type of inline arrow endpoints", () => {
  for (const key of ["start", "end"]) {
    expect(() =>
      parseDiagramSkeleton(
        JSON.stringify([{ type: "arrow", [key]: { type: "iframe" } }]),
      ),
    ).toThrow();
  }
});
