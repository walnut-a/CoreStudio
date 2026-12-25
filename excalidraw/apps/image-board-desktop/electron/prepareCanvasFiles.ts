import path from "node:path";
import { htmlCard, imageCard, noteCard, textFileKind } from "../kernel/cards";
import { ALLOWED_HTML_EXTS, ALLOWED_MARKDOWN_EXTS, IMAGE_MIME_BY_EXT } from "../kernel/fsSafe";
import type { CoreStudioKernel } from "../kernel/kernel";
import type { ImageRecord, SceneElement } from "../kernel/types";
import { MAX_PATCH_TEXT_BYTES } from "../sceneDocuments";

export interface CanvasFileResult {
  items: { element: SceneElement; record?: ImageRecord }[];
  error?: string;
}

// Prepare only the files the user supplied. The renderer owns placement and undo.
export async function prepareCanvasFiles(
  kernel: CoreStudioKernel, projectId: string, roomId: string, files: string[],
): Promise<CanvasFileResult> {
  const room = kernel.room(projectId);
  if (!room || room.roomId !== roomId) throw new Error("画布已切换，请重新添加文件。");
  if (!Array.isArray(files) || !files.length || files.length > 32) throw new Error("每次最多添加 32 个文件。");
  const entries = files.map(file => {
    if (typeof file !== "string" || !path.isAbsolute(file) || file.startsWith("//") || /[\x00-\x1f]/.test(file)) {
      throw new Error("请提供本地文件的完整路径。");
    }
    const ext = path.extname(file).toLowerCase();
    if (!ALLOWED_HTML_EXTS.has(ext) && !ALLOWED_MARKDOWN_EXTS.has(ext) && !IMAGE_MIME_BY_EXT[ext]) {
      throw new Error("不支持此文件类型。");
    }
    return { file, ext };
  });
  let textBytes = 0;
  const result: CanvasFileResult = { items: [] };
  const failed: string[] = [];
  for (const { file, ext } of entries) {
    await room.assertWritable();
    try {
      if (ALLOWED_HTML_EXTS.has(ext)) {
        result.items.push({ element: htmlCard(await kernel.assets.ingestHtmlFromFile(room, file)) });
      } else if (ALLOWED_MARKDOWN_EXTS.has(ext)) {
        const text = await kernel.delivery.readLocalMarkdownFile(file);
        const size = Buffer.byteLength(text);
        if (textBytes + size > MAX_PATCH_TEXT_BYTES) {
          result.error = "每次最多添加 96 MiB 文本，请拆分后再添加。";
          continue;
        }
        textBytes += size;
        result.items.push({ element: noteCard(text, path.basename(file), textFileKind(file)) });
      } else {
        const record = await kernel.assets.ingestImageFromFile(room, file);
        result.items.push({ element: imageCard(record), record });
      }
    } catch {
      failed.push(path.basename(file));
    }
  }
  await room.assertWritable();
  if (failed.length) {
    const label = failed.length === 1 ? `「${failed[0]}」` : `${failed.length} 个文件`;
    result.error = `无法添加${label}，请检查文件是否存在、大小及读取权限。`;
  }
  return result;
}
