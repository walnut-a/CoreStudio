import { randomUUID } from "node:crypto";

import { readFile as fsReadFile } from "node:fs/promises";

import path from "node:path";

import { IMAGE_MIME_TYPE_BY_EXTENSION } from "../../src/shared/imageFormatProtocol";
import { validateExternalImageHeader } from "../project/externalImageHeader";

import { Buffer } from "node:buffer";

import type { ImportedImagePayload } from "../../src/shared/desktopBridgeTypes";

export interface LocalImagePayloadOptions {
  readFile?: (filePath: string) => Promise<Buffer>;
  inspectImage?: (input: {
    filePath: string;
    buffer: Buffer;
    mimeType: string;
  }) => { width: number; height: number; mimeType?: string };
  now?: () => Date;
  randomId?: () => string;
}

const inferMimeType = (filePath: string): string => {
  const extension = path.extname(filePath).toLowerCase();
  const mimeType =
    IMAGE_MIME_TYPE_BY_EXTENSION[
      extension.slice(1) as keyof typeof IMAGE_MIME_TYPE_BY_EXTENSION
    ];
  if (!mimeType) {
    throw new Error(`Unsupported image file type: ${extension}`);
  }
  return mimeType;
};

export const readLocalImagePayload = async (
  filePath: string,
  options: LocalImagePayloadOptions = {},
): Promise<ImportedImagePayload> => {
  const inferredMimeType = inferMimeType(filePath);
  const readFile = options.readFile ?? fsReadFile;
  const inspectImage = options.inspectImage;
  if (!inspectImage) {
    throw new Error("inspectImage option is required");
  }

  const buffer = await readFile(filePath);
  const inspection = inspectImage({
    filePath,
    buffer,
    mimeType: inferredMimeType,
  });

  return {
    fileId: (options.randomId ?? randomUUID)(),
    fileName: path.basename(filePath),
    mimeType: inspection.mimeType ?? inferredMimeType,
    dataBase64: buffer.toString("base64"),
    width: inspection.width,
    height: inspection.height,
    createdAt: (options.now ?? (() => new Date()))().toISOString(),
  };
};

const assertDimensions = (width: number, height: number, format: string) => {
  if (
    !Number.isFinite(width) ||
    !Number.isFinite(height) ||
    width <= 0 ||
    height <= 0
  ) {
    throw new Error(`Unable to inspect ${format} dimensions.`);
  }

  return { width, height };
};

const inspectPngDimensions = (buffer: Buffer) => {
  const signature = Buffer.from([
    0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a,
  ]);
  if (
    buffer.length < 24 ||
    !buffer.subarray(0, 8).equals(signature) ||
    buffer.toString("ascii", 12, 16) !== "IHDR"
  ) {
    throw new Error("Unable to inspect PNG dimensions.");
  }

  return assertDimensions(
    buffer.readUInt32BE(16),
    buffer.readUInt32BE(20),
    "PNG",
  );
};

const isJpegStartOfFrameMarker = (marker: number) =>
  (marker >= 0xc0 && marker <= 0xc3) ||
  (marker >= 0xc5 && marker <= 0xc7) ||
  (marker >= 0xc9 && marker <= 0xcb) ||
  (marker >= 0xcd && marker <= 0xcf);

const isJpegStandaloneMarker = (marker: number) =>
  marker === 0xd8 || marker === 0xd9 || (marker >= 0xd0 && marker <= 0xd7);

const inspectJpegDimensions = (buffer: Buffer) => {
  if (buffer.length < 4 || buffer[0] !== 0xff || buffer[1] !== 0xd8) {
    throw new Error("Unable to inspect JPEG dimensions.");
  }

  let offset = 2;
  while (offset < buffer.length) {
    while (offset < buffer.length && buffer[offset] === 0xff) {
      offset++;
    }

    if (offset >= buffer.length) {
      break;
    }

    const marker = buffer[offset++];
    if (isJpegStandaloneMarker(marker)) {
      continue;
    }

    if (offset + 2 > buffer.length) {
      break;
    }

    const segmentLength = buffer.readUInt16BE(offset);
    if (segmentLength < 2 || offset + segmentLength > buffer.length) {
      break;
    }

    const payloadOffset = offset + 2;
    if (isJpegStartOfFrameMarker(marker)) {
      if (segmentLength < 7 || payloadOffset + 5 > buffer.length) {
        break;
      }
      return assertDimensions(
        buffer.readUInt16BE(payloadOffset + 3),
        buffer.readUInt16BE(payloadOffset + 1),
        "JPEG",
      );
    }

    offset += segmentLength;
  }

  throw new Error("Unable to inspect JPEG dimensions.");
};

const inspectWebpDimensions = (buffer: Buffer) => {
  if (
    buffer.length < 20 ||
    buffer.toString("ascii", 0, 4) !== "RIFF" ||
    buffer.toString("ascii", 8, 12) !== "WEBP"
  ) {
    throw new Error("Unable to inspect WebP dimensions.");
  }

  const chunkType = buffer.toString("ascii", 12, 16);
  if (chunkType === "VP8X" && buffer.length >= 30) {
    return assertDimensions(
      buffer.readUIntLE(24, 3) + 1,
      buffer.readUIntLE(27, 3) + 1,
      "WebP",
    );
  }

  if (chunkType === "VP8L" && buffer.length >= 25 && buffer[20] === 0x2f) {
    const bits = buffer.readUInt32LE(21);
    return assertDimensions(
      (bits & 0x3fff) + 1,
      ((bits >>> 14) & 0x3fff) + 1,
      "WebP",
    );
  }

  if (
    chunkType === "VP8 " &&
    buffer.length >= 30 &&
    buffer[23] === 0x9d &&
    buffer[24] === 0x01 &&
    buffer[25] === 0x2a
  ) {
    return assertDimensions(
      buffer.readUInt16LE(26) & 0x3fff,
      buffer.readUInt16LE(28) & 0x3fff,
      "WebP",
    );
  }

  throw new Error("Unable to inspect WebP dimensions.");
};

const getSvgAttribute = (source: string, attribute: string) => {
  const match = source.match(
    new RegExp(`${attribute}\\s*=\\s*(?:"([^"]+)"|'([^']+)'|([^\\s>]+))`, "i"),
  );
  return match?.[1] ?? match?.[2] ?? match?.[3] ?? null;
};

const parseSvgNumber = (value: string | null) => {
  if (!value || value.trim().endsWith("%")) {
    return null;
  }
  const match = value
    .trim()
    .match(/^([+-]?(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?)/i);
  if (!match) {
    return null;
  }
  const number = Number(match[1]);
  return Number.isFinite(number) && number > 0 ? number : null;
};

const inspectSvgDimensions = (buffer: Buffer) => {
  const source = buffer.toString("utf8");
  const svgMatch = source.match(/<svg\b([^>]*)>/i);
  if (!svgMatch) {
    throw new Error("Unable to inspect SVG dimensions.");
  }

  const svgAttributes = svgMatch[1];
  const width = parseSvgNumber(getSvgAttribute(svgAttributes, "width"));
  const height = parseSvgNumber(getSvgAttribute(svgAttributes, "height"));
  if (width && height) {
    return assertDimensions(width, height, "SVG");
  }

  const viewBox = getSvgAttribute(svgAttributes, "viewBox");
  const viewBoxValues = viewBox
    ?.trim()
    .split(/[\s,]+/)
    .map((value) => Number(value));
  if (
    viewBoxValues?.length === 4 &&
    viewBoxValues.every((value) => Number.isFinite(value))
  ) {
    return assertDimensions(viewBoxValues[2], viewBoxValues[3], "SVG");
  }

  throw new Error("Unable to inspect SVG dimensions.");
};

export const inspectImageDimensions: NonNullable<
  LocalImagePayloadOptions["inspectImage"]
> = ({ buffer, mimeType }) => {
  switch (mimeType) {
    case "image/png":
      return inspectPngDimensions(buffer);
    case "image/jpeg":
    case "image/jfif":
      return inspectJpegDimensions(buffer);
    case "image/webp":
      return inspectWebpDimensions(buffer);
    case "image/svg+xml":
      return inspectSvgDimensions(buffer);
    case "image/avif":
    case "image/gif":
    case "image/bmp":
    case "image/x-icon": {
      const dimensions = validateExternalImageHeader(buffer, mimeType);
      if (!dimensions) {
        throw new Error(`Unable to inspect ${mimeType} dimensions.`);
      }
      return dimensions;
    }
    default:
      throw new Error(`Unsupported image mime type: ${mimeType}`);
  }
};
