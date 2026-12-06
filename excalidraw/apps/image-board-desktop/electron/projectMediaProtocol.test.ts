import { describe, expect, it } from "vitest";
import { parseByteRange } from "./projectMediaProtocol";
import {
  defaultCardSizeForAsset,
  previewKindForFile,
  previewMimeForFile,
} from "../src/shared/projectDocumentAsset";

describe("projectMediaProtocol & rich media classification", () => {
  it("parses valid and invalid HTTP byte ranges accurately", () => {
    expect(parseByteRange(null, 100)).toBeNull();
    expect(parseByteRange("bytes=0-49", 100)).toEqual({ start: 0, end: 49 });
    expect(parseByteRange("bytes=50-", 100)).toEqual({ start: 50, end: 99 });
    expect(parseByteRange("bytes=-20", 100)).toEqual({ start: 80, end: 99 });
    expect(parseByteRange("bytes=0-999", 100)).toEqual({ start: 0, end: 99 });
    expect(parseByteRange("bytes=-500", 100)).toEqual({ start: 0, end: 99 });
    expect(parseByteRange("bytes=100-120", 100)).toBe("invalid");
    expect(parseByteRange("bytes=60-40", 100)).toBe("invalid");
    expect(parseByteRange("bytes=-", 100)).toBe("invalid");
    expect(parseByteRange("items=0-10", 100)).toBe("invalid");
  });

  it("classifies video, audio, pdf, text, markdown and generic attachments with sensible card sizes", () => {
    const id = "files/00000000-0000-0000-0000-000000000001/";
    expect(previewKindForFile("turntable.mp4")).toBe("video");
    expect(previewMimeForFile("turntable.mp4")).toBe("video/mp4");
    expect(defaultCardSizeForAsset(id + "turntable.mp4", "turntable.mp4")).toEqual({
      width: 640,
      height: 380,
    });

    expect(previewKindForFile("spec.pdf")).toBe("pdf");
    expect(previewMimeForFile("spec.pdf")).toBe("application/pdf");
    expect(defaultCardSizeForAsset(id + "spec.pdf", "spec.pdf")).toEqual({
      width: 520,
      height: 680,
    });

    expect(previewKindForFile("voice.m4a")).toBe("audio");
    expect(previewMimeForFile("voice.m4a")).toBe("audio/mp4");
    expect(defaultCardSizeForAsset(id + "voice.m4a", "voice.m4a")).toEqual({
      width: 380,
      height: 124,
    });

    expect(previewKindForFile("bom.json")).toBe("text");
    expect(previewMimeForFile("bom.json")).toBeNull();
    expect(defaultCardSizeForAsset(id + "bom.json", "bom.json")).toEqual({
      width: 420,
      height: 280,
    });

    expect(previewKindForFile("notes.md")).toBe("markdown");
    expect(previewKindForFile("archive.zip")).toBe("attachment");
  });
});
