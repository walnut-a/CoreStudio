import { createHmac } from "node:crypto";
import { kernelError } from "./types";

// A separate host per live room, asset and placement. Use a server-only key:
// board clients already know their board token and must not mint host tickets.
export function presentationOrigin(
  secret: string, roomToken: string, pathname: string, placement: string, shared: boolean, port: number,
): string {
  if (!placement || placement.length > 512) throw kernelError("BAD_REQUEST", "Invalid HTML placement.");
  const id = createHmac("sha256", secret)
    .update(JSON.stringify(["origin", roomToken, pathname, placement, shared]))
    .digest("hex").slice(0, 32);
  return `http://cs-${id}.localhost:${port}`;
}

export function previewOrigin(host: string | undefined, port: number): string {
  return host && /^cs-[0-9a-f]{32}\.localhost:\d+$/.test(host) && host.endsWith(":" + port)
    ? "http://" + host : "";
}

export const presentationHeaders = {
  "Content-Security-Policy": [
    "sandbox allow-scripts allow-same-origin",
    "default-src 'none'", "connect-src 'none'", "base-uri 'none'", "form-action 'none'",
    "script-src 'unsafe-inline' blob:", "worker-src blob:",
    "style-src 'self' 'unsafe-inline'", "img-src 'self' data: blob:",
    "font-src 'self' data: blob:", "media-src data: blob:",
  ].join("; "),
  "Permissions-Policy": "camera=(), microphone=(), geolocation=(), display-capture=(), usb=(), serial=(), clipboard-read=(), clipboard-write=()",
  "Origin-Agent-Cluster": "?1",
};
