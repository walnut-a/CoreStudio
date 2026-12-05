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
}
export interface PresentationChange {
  permission: PresentationPermission;
  enabled: boolean;
}
export type PresentationEvent =
  | { type: "access"; asset: string; access: PresentationAccess }
  | {
      type: "resource";
      url: string;
      reason: PresentationPermission | "policy" | "missing" | "load";
      resource: string;
    };
