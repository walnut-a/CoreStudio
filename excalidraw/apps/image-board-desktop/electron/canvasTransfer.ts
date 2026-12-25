import { isDocumentFile } from "../documentEntry";

// This module runs in the sandboxed preload. Keep paths out of the page.
function localPath(value: string) {
  let file = value.trim().replace(/^(["'])(.*)\1$/, "$2");
  if (/^file:\/\//i.test(file)) {
    try {
      const url = new URL(file);
      if (url.hostname || /%2f/i.test(url.pathname)) return null;
      file = decodeURIComponent(url.pathname);
    } catch {
      return null;
    }
  }
  if (!/^\/(?!\/)/.test(file) || /[\x00-\x1f]/.test(file)) return null;
  return isDocumentFile(file) || /\.(png|jpe?g|jfif|webp|gif|bmp|svg|avif|ico)$/i.test(file)
    ? file : null;
}

export function localFilePaths(data: DataTransfer) {
  if (data.files.length) return null;
  const urls = data.getData("text/uri-list").trim();
  return pathsFromText(urls || data.getData("text/plain"), !!urls);
}

export function pathsFromText(value: string, urls = false) {
  const text = value.trim();
  if (!text || text.length > 131072) return null;
  const paths = new Set<string>();
  for (const line of text.split(/\r\n?|\n/)) {
    if (urls && (!line.trim() || line.startsWith("#"))) continue;
    const file = localPath(line);
    if (!file) return null;
    paths.add(file);
  }
  return paths.size ? [...paths] : null;
}

// Capture before React handles the event. Only a synchronous call made during
// the original trusted dispatch may consume it, never an arbitrary path argument.
export function captureCanvasTransfer() {
  let current: ClipboardEvent | DragEvent | null = null;
  return {
    capture(event: ClipboardEvent | DragEvent) {
      current = event.isTrusted ? event : null;
      if (current) setTimeout(() => { if (current === event) current = null; }, 0);
    },
    take() {
      const event = current;
      current = null;
      if (!event?.eventPhase) return null;
      const data = "clipboardData" in event ? event.clipboardData : event.dataTransfer;
      return data && localFilePaths(data);
    },
  };
}
