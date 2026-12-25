export { createResourceMapper, localResourcePath } from "./resources";
export { PREVIEW_PREFIX_BYTES, withPreviewStorage } from "./previewStorage";
export { embeddedScript, exitScript } from "./runtime";

export const presentationHeaders = {
  "Content-Security-Policy": [
    "sandbox allow-scripts allow-same-origin",
    "default-src 'none'",
    "connect-src 'none'",
    "base-uri 'none'",
    "form-action 'none'",
    "script-src 'unsafe-inline' blob:",
    "worker-src blob:",
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' data: blob:",
    "font-src 'self' data: blob:",
    "media-src data: blob:",
  ].join("; "),
  "Permissions-Policy":
    "camera=(), microphone=(), geolocation=(), display-capture=(), usb=(), serial=(), clipboard-read=(), clipboard-write=()",
  "Origin-Agent-Cluster": "?1",
};
