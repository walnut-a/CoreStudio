// Scene links identify portable project assets. Only the desktop renderer can
// exchange one for a temporary URL in the project's own Electron session.
export const PRESENTATION_LINK_PREFIX = "https://html.corestudio.invalid/";
export const PRESENTATION_EXIT_MESSAGE =
  "corestudio:exit-presentation-fullscreen";
export const PRESENTATION_SCHEME = "corestudio-demo";
export const PRESENTATION_SANDBOX = "allow-scripts allow-same-origin";
export const isHtmlFile = (name: string) => /\.html?$/i.test(name);
const assetPattern =
  /^[\p{L}\p{N} _.-]+-[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}\.html$/u;
export const isPresentationAsset = (name: unknown): name is string =>
  typeof name === "string" && assetPattern.test(name);

export const presentationAssetFromLink = (link?: string | null) => {
  if (!link?.startsWith(PRESENTATION_LINK_PREFIX)) return null;
  try {
    const name = decodeURIComponent(
      link.slice(PRESENTATION_LINK_PREFIX.length),
    );
    return isPresentationAsset(name) ? name : null;
  } catch {
    return null;
  }
};

export interface PresentationFile {
  name?: string;
  asset: string;
  size: number;
  createdAt: number;
}

export type PresentationPermission = "local" | "network" | "wasm";
export interface PresentationAccess {
  local: boolean;
  network: boolean;
  wasm: boolean;
  bundled: boolean;
  imageIds?: string[];
}
export type PresentationChange =
  | { permission: PresentationPermission; enabled: boolean }
  | { permission: "images"; imageIds: string[] };
export type PresentationEvent =
  | { type: "ready"; url: string }
  | { type: "escape"; url: string }
  | { type: "navigate"; url: string; delta: -1 | 1 }
  | { type: "viewport"; url: string; mode: "desktop" | "slides" | "phone" }
  | { type: "cover"; asset: string }
  | { type: "changed"; asset: string }
  | { type: "access"; asset: string; access: PresentationAccess }
  | {
      type: "resource";
      url: string;
      reason:
        | PresentationPermission
        | "policy"
        | "missing"
        | "load"
        | "script"
        | "image";
      resource: string;
    };

export type PresentationSurfaceAction =
  | { type: "start"; asset: string }
  | { type: "popout"; asset?: string; title?: string }
  | {
      type: "layout";
      x: number;
      y: number;
      width: number;
      height: number;
      zoom: number;
      interactive: boolean;
      clip?: { x: number; y: number; width: number; height: number };
      dock?: { x: number; y: number; width: number; height: number };
      dockHint?: { x: number; y: number; width: number; height: number };
    }
  | { type: "preview" | "cover" | "capture" | "stop" };
export interface PresentationBitmap {
  dataUrl: string;
  width: number;
  height: number;
}

export function suggestedPresentationViewport(meta: string) {
  const read = (key: string) =>
    Number(
      meta
        .split(/[,;]/)
        .map((s) => s.trim().split(/\s*=\s*/))
        .find(([name]) => name.toLowerCase() === key)?.[1],
    );
  const ratio = read("width") / read("height");
  if (!Number.isFinite(ratio) || ratio <= 0) return;
  const presets = [
    ["desktop", 1440 / 900],
    ["slides", 16 / 9],
    ["phone", 390 / 844],
  ] as const;
  return presets.find(([, value]) => Math.abs(ratio / value - 1) < 0.045)?.[0];
}
