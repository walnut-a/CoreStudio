import { createResourceMapper } from "@corestudio/artifact-engine/server";
export { localResourcePath } from "@corestudio/artifact-engine/server";
import { IMAGE_MIME_BY_EXT } from "./fsSafe";
import { kernelError } from "./types";

export const MAX_DOCUMENT_REWRITE = 1024 * 1024;
export const MAX_STYLE_BYTES = 512 * 1024;
export const MAX_FONT_BYTES = 12 * 1024 * 1024;
export const STYLE_MIME_BY_EXT: Record<string, string> = {
  ".css": "text/css", ".woff2": "font/woff2", ".woff": "font/woff",
  ".ttf": "font/ttf", ".otf": "font/otf",
};

export const { mapStyleUrls, mapHtmlResources } = createResourceMapper({
  image: ext => !!IMAGE_MIME_BY_EXT[ext],
  font: ext => !!STYLE_MIME_BY_EXT[ext]?.startsWith("font/"),
  maxStyleBytes: MAX_STYLE_BYTES,
  error(code) {
    switch (code) {
      case "style-size": return kernelError("PAYLOAD_TOO_LARGE", "样式表超过 512 KiB。");
      case "invalid-style": return kernelError("BAD_REQUEST", "无法解析文档样式表，请检查 CSS 语法。");
      case "style-count": return kernelError("PAYLOAD_TOO_LARGE", "单份样式表最多支持 256 个本地资源引用。");
      case "document-count": return kernelError("PAYLOAD_TOO_LARGE", "单份文档最多支持 256 个本地资源引用。");
    }
  },
});
