import path from "node:path";
import { safeOpenRegularFile } from "../project/safeFileAccess";
import {
  inspectImageDimensions,
  readLocalImagePayload,
} from "../agent/localImagePayload";
import {
  MAX_HTML_ARTIFACT_BYTES,
  MAX_MARKDOWN_ARTIFACT_BYTES,
} from "../agent/agentWriteRequest";

const MAX_IMAGE_ARTIFACT_BYTES = 64 * 1024 * 1024;

const badRequest = (message: string) =>
  Object.assign(new Error(message), { code: "BAD_REQUEST" });

// When CLI/MCP runs on the same host as SyncKernel, deliver-artifact can pass
// a local absolute sourcePath instead of serializing multi-megabyte payloads
// through HTTP JSON / Base64. The kernel reads directly via O_NOFOLLOW.
export async function hydrateLocalArtifactBody(
  body: Record<string, unknown>,
): Promise<Record<string, unknown>> {
  const sourcePath = body.sourcePath;
  if (typeof sourcePath !== "string" || !sourcePath.trim()) {
    return body;
  }
  if (!path.isAbsolute(sourcePath)) {
    throw badRequest("投递的本地文件路径必须为绝对路径。");
  }
  const format = body.format;
  if (format === "html" || format === "markdown") {
    if (typeof body.text === "string") return body;
    const maxBytes =
      format === "html" ? MAX_HTML_ARTIFACT_BYTES : MAX_MARKDOWN_ARTIFACT_BYTES;
    const maxLabel = format === "html" ? "128 MiB" : "16 MiB";
    const { handle, stat } = await safeOpenRegularFile(sourcePath).catch(() => {
      throw badRequest("无法读取待投递的本地文件。");
    });
    try {
      if (Number(stat.size) > maxBytes) {
        throw badRequest(
          `${format === "html" ? "HTML" : "Markdown"} 文件超过 ${maxLabel} 上限。`,
        );
      }
      const bytes = await handle.readFile();
      if (bytes.length > maxBytes) {
        throw badRequest(
          `${format === "html" ? "HTML" : "Markdown"} 文件超过 ${maxLabel} 上限。`,
        );
      }
      let text: string;
      try {
        text = new TextDecoder("utf-8", { fatal: true }).decode(bytes);
      } catch {
        throw badRequest("待投递文本文件必须为有效的 UTF-8 编码。");
      }
      if (!text.trim()) {
        throw badRequest("待投递文件内容不能为空。");
      }
      return {
        ...body,
        text,
        ...(format === "html" && !body.name
          ? { name: path.basename(sourcePath) }
          : {}),
      };
    } finally {
      await handle.close().catch(() => {});
    }
  }

  if (format === "image") {
    if (typeof body.dataBase64 === "string") return body;
    const { handle, stat } = await safeOpenRegularFile(sourcePath).catch(() => {
      throw badRequest("无法读取待投递的本地图片文件。");
    });
    try {
      if (Number(stat.size) > MAX_IMAGE_ARTIFACT_BYTES) {
        throw badRequest("待投递图片文件超过 64 MiB 上限。");
      }
      const buffer = await handle.readFile();
      if (buffer.length > MAX_IMAGE_ARTIFACT_BYTES) {
        throw badRequest("待投递图片文件超过 64 MiB 上限。");
      }
      const imagePayload = await readLocalImagePayload(sourcePath, {
        readFile: async () => buffer,
        inspectImage: inspectImageDimensions,
      }).catch((error) => {
        throw badRequest(
          error instanceof Error ? error.message : "待投递图片格式无效。",
        );
      });
      return {
        ...imagePayload,
        ...body,
      };
    } finally {
      await handle.close().catch(() => {});
    }
  }

  return body;
}
