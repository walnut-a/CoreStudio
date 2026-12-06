import {
  BaseWindow,
  View,
  WebContentsView,
  type WebContents,
  type NativeImage,
} from "electron";
import { constants } from "node:fs";
import fs from "node:fs/promises";
import path from "node:path";
import { createHash } from "node:crypto";
import {
  bindPresentationDiagnostics,
  isPresentationTicket,
} from "./htmlPresentationProtocol";
import { guardDesktopNavigation } from "./desktopNavigation";
import { resolvePresentationAsset } from "./project/htmlPresentations";
import {
  presentationAccess,
  presentationContentSignature,
  presentationKey,
} from "./project/presentationPermissions";
import { writeJsonAtomic } from "./project/atomicProjectFile";
import { IPC_CHANNELS } from "../src/shared/desktopBridgeTypes";
import {
  suggestedPresentationViewport,
  type PresentationSurfaceAction,
} from "../src/shared/htmlPresentation";

async function coverIdentity(project: string, asset: string, profile: string) {
  const entry = await resolvePresentationAsset(project, asset);
  const [signature, access, grant] = await Promise.all([
    presentationContentSignature(project, asset),
    presentationAccess(profile, project, asset),
    fs
      .stat(
        path.join(
          profile,
          "html-permissions",
          presentationKey(project, asset) + ".json",
        ),
        { bigint: true },
      )
      .catch(() => null),
  ]);
  const key = createHash("sha256")
    .update(signature + String(grant?.ctimeNs) + JSON.stringify(access))
    .digest("hex");
  return {
    file: path.join(path.dirname(entry), "." + asset + ".cover.json"),
    key,
  };
}
export async function readPresentationCover(
  project: string,
  asset: string,
  profile: string,
  discard = false,
) {
  const { file, key } = await coverIdentity(project, asset, profile);
  if (discard) {
    await fs.rm(file, { force: true });
    return "";
  }
  try {
    const fd = await fs.open(file, constants.O_RDONLY | constants.O_NOFOLLOW);
    try {
      if ((await fd.stat()).size > 3 * 1024 * 1024) return "";
      const saved = JSON.parse(await fd.readFile("utf8"));
      return saved.key === key &&
        typeof saved.dataUrl === "string" &&
        saved.dataUrl.startsWith("data:image/png;base64,")
        ? saved.dataUrl
        : "";
    } finally {
      await fd.close();
    }
  } catch (e) {
    if (
      (e as NodeJS.ErrnoException).code === "ENOENT" ||
      e instanceof SyntaxError
    )
      return "";
    throw e;
  }
}
function hasContent(image: NativeImage) {
  if (image.isEmpty()) return false;
  const bitmap = image.resize({ width: 64, height: 48 }).toBitmap();
  for (let i = 4; i < bitmap.length; i += 4)
    for (let c = 0; c < 3; c++)
      if (Math.abs(bitmap[i + c] - bitmap[c]) > 12) return true;
  return false;
}
interface Surface {
  owner: WebContents;
  parent: View;
  clip: View;
  view: WebContentsView;
  asset: string;
  key: string;
  popup: BaseWindow | null;
  ready: boolean;
  capturing?: Promise<void>;
  bounds: Electron.Rectangle;
  crop: Electron.Rectangle;
  logicalSize: { width: number; height: number };
  zoom: number;
  interactive: boolean;
  foreground: boolean;
}
const surfaces = new Map<string, Surface>();
const parents = new WeakMap<WebContents, View>();
export function registerPresentationParent(owner: WebContents, parent: View) {
  parents.set(owner, parent);
  owner.once("destroyed", () => {
    for (const [url, s] of surfaces) if (s.owner === owner) stop(url, s);
  });
}
function stop(url: string, s: Surface) {
  surfaces.delete(url);
  if (s.popup && !s.popup.isDestroyed()) s.popup.destroy();
  if (!s.owner.isDestroyed()) s.parent.removeChildView(s.clip);
  if (!s.view.webContents.isDestroyed()) s.view.webContents.close();
}
// A hidden or fully offscreen macOS view retains its previous frame size.
// Behind the opaque project view the guest can paint without receiving input.
function positionPage(s: Surface, foreground: boolean, size: Electron.Size) {
  if (s.foreground !== foreground) {
    if (foreground) s.parent.addChildView(s.clip);
    else s.parent.addChildView(s.clip, 0);
    s.foreground = foreground;
  }
  const { width, height } = size;
  const clip = foreground ? s.crop : { x: 0, y: 0, width, height };
  s.clip.setBounds(clip);
  s.view.setBounds({
    width,
    height,
    x: foreground ? s.bounds.x - clip.x : 0,
    y: foreground ? s.bounds.y - clip.y : 0,
  });
}
function place(s: Surface) {
  if (s.popup || s.capturing) return;
  positionPage(s, s.interactive, s.bounds);
  s.view.webContents.setZoomFactor(s.zoom);
}
export async function controlSurface(
  owner: WebContents,
  project: string,
  profile: string,
  url: string,
  action: PresentationSurfaceAction,
) {
  if (action.type === "start") {
    if (
      surfaces.has(url) ||
      !isPresentationTicket(owner, project, action.asset, url)
    )
      throw new Error("演示会话已失效");
    const parent = parents.get(owner);
    if (!parent) throw new Error("项目窗口已关闭");
    const { key } = await coverIdentity(project, action.asset, profile);
    if (owner.isDestroyed()) return;
    const view = new WebContentsView({
      webPreferences: {
        sandbox: true,
        contextIsolation: true,
        nodeIntegration: false,
        backgroundThrottling: false,
        session: owner.session,
      },
    });
    view.setBackgroundColor("#ffffff");
    const clip = new View();
    const s: Surface = {
      owner,
      parent,
      clip,
      view,
      asset: action.asset,
      key,
      popup: null,
      ready: false,
      bounds: { x: 0, y: 0, width: 640, height: 400 },
      crop: { x: 0, y: 0, width: 640, height: 400 },
      logicalSize: { width: 640, height: 400 },
      zoom: 1,
      interactive: false,
      foreground: true,
    };
    surfaces.set(url, s);
    parent.addChildView(clip);
    clip.addChildView(view);
    place(s);
    const contents = view.webContents;
    guardDesktopNavigation(contents);
    bindPresentationDiagnostics(contents, owner);
    let lastHoverClear = 0;
    const clearOwnerHover = () => {
      const now = Date.now();
      if (now - lastHoverClear < 120) return;
      lastHoverClear = now;
      if (!owner.isDestroyed()) {
        owner.sendInputEvent({ type: "mouseLeave", x: 0, y: 0 });
      }
    };
    contents.on("focus", clearOwnerHover);
    contents.on("cursor-changed", clearOwnerHover);
    contents.on("before-input-event", (event, input) => {
      if (input.type === "mouseDown") clearOwnerHover();
      if (input.type !== "keyDown") return;
      if (input.key === "Escape") {
        event.preventDefault();
        if (s.popup) s.popup.close();
        else if (!owner.isDestroyed())
          owner.send(IPC_CHANNELS.htmlPresentationEvent, {
            type: "escape",
            url,
          });
        return;
      }
      if (
        (input.meta || input.control) &&
        !input.alt &&
        !input.shift &&
        (input.key === "ArrowLeft" || input.key === "ArrowRight")
      ) {
        event.preventDefault();
        if (!owner.isDestroyed())
          owner.send(IPC_CHANNELS.htmlPresentationEvent, {
            type: "navigate",
            url,
            delta: input.key === "ArrowLeft" ? -1 : 1,
          });
      }
    });
    void contents.loadURL(url).then(
      async () => {
        s.ready = true;
        const meta = await contents
          .executeJavaScriptInIsolatedWorld(1001, [
            {
              code: 'document.querySelector("meta[name=viewport i]")?.content ?? ""',
            },
          ])
          .catch(() => "");
        const mode = suggestedPresentationViewport(String(meta));
        if (mode && !owner.isDestroyed() && surfaces.get(url) === s)
          owner.send(IPC_CHANNELS.htmlPresentationEvent, {
            type: "viewport",
            url,
            mode,
          });
      },
      () => {
        if (surfaces.get(url) === s && !owner.isDestroyed())
          owner.send(IPC_CHANNELS.htmlPresentationEvent, {
            type: "resource",
            url,
            reason: "load",
            resource: action.asset,
          });
      },
    );
    return;
  }
  const s = surfaces.get(url);
  if (!s || s.owner !== owner) {
    if (action.type === "stop") return;
    throw new Error("演示会话已关闭");
  }
  const contents = s.view.webContents;
  if (action.type === "stop") {
    stop(url, s);
    return;
  }
  if (action.type === "layout") {
    const { x, y, width, height, zoom } = action;
    if (![x, y, width, height, zoom].every(Number.isFinite))
      throw new Error("无效的演示视口");
    s.bounds = {
      x: Math.round(x),
      y: Math.round(y),
      width: Math.max(1, Math.min(8192, Math.round(width))),
      height: Math.max(1, Math.min(8192, Math.round(height))),
    };
    const crop = action.clip ?? s.bounds;
    if (![crop.x, crop.y, crop.width, crop.height].every(Number.isFinite))
      throw new Error("无效的演示可见区域");
    s.crop = {
      x: Math.round(crop.x),
      y: Math.round(crop.y),
      width: Math.max(1, Math.min(8192, Math.round(crop.width))),
      height: Math.max(1, Math.min(8192, Math.round(crop.height))),
    };
    s.zoom = Math.min(8, Math.max(0.05, zoom));
    s.logicalSize = {
      width: Math.max(1, Math.min(8192, Math.round(width / s.zoom))),
      height: Math.max(1, Math.min(8192, Math.round(height / s.zoom))),
    };
    // Derive zoom from the actual integer view bounds to avoid a fractional
    // pixel rounding a desktop viewport down across a CSS breakpoint.
    s.zoom = Math.max(
      0.05,
      Math.min(
        8,
        s.bounds.width / s.logicalSize.width,
        s.bounds.height / s.logicalSize.height,
      ),
    );
    s.interactive = action.interactive === true;
    place(s);
    return;
  }
  if (action.type === "popout") {
    if (s.popup) {
      s.popup.focus();
      return;
    }
    const popup = new BaseWindow({
      width: Math.max(480, s.bounds.width),
      height: Math.max(360, s.bounds.height),
      title: "CoreStudio · HTML",
      show: false,
    });
    s.popup = popup;
    s.clip.removeChildView(s.view);
    popup.contentView.addChildView(s.view);
    const resize = () => {
      const [width, height] = popup.getContentSize();
      s.view.setBounds({ x: 0, y: 0, width, height });
    };
    resize();
    s.view.setVisible(true);
    contents.setZoomFactor(1);
    popup.on("resize", resize);
    popup.on("close", () => {
      popup.contentView.removeChildView(s.view);
      s.popup = null;
      if (surfaces.get(url) === s && !owner.isDestroyed()) {
        s.clip.addChildView(s.view);
        place(s);
      }
    });
    popup.show();
    contents.focus();
    return;
  }
  if (!s.ready) return;
  while (s.capturing) {
    if (action.type === "preview") return;
    await s.capturing;
    if (contents.isDestroyed() || surfaces.get(url) !== s) return;
  }
  let complete!: () => void;
  let frame: NativeImage;
  const logical = action.type === "capture" && !s.popup && s.zoom < 1;
  s.capturing = new Promise<void>((resolve) => {
    complete = resolve;
  });
  try {
    if (logical) {
      positionPage(s, false, s.logicalSize);
      contents.setZoomFactor(1);
      await Promise.race([
        contents.executeJavaScriptInIsolatedWorld(1001, [
          {
            code: "new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve(true))))",
          },
        ]),
        new Promise((resolve) => setTimeout(resolve, 250)),
      ]);
    }
    frame = await contents.capturePage(undefined, {
      stayHidden: true,
      stayAwake: true,
    });
  } finally {
    s.capturing = undefined;
    complete();
    if (surfaces.get(url) === s && !contents.isDestroyed()) place(s);
  }
  if (frame.isEmpty() || (action.type === "cover" && !hasContent(frame)))
    return;
  const bitmap =
    action.type === "capture"
      ? frame
      : frame.resize({ width: Math.min(640, frame.getSize().width) });
  const dataUrl = bitmap.toDataURL();
  if (action.type === "capture" && !owner.isDestroyed()) {
    owner.sendInputEvent({ type: "mouseLeave", x: 0, y: 0 });
  }
  if (action.type === "cover") {
    const { key, file } = await coverIdentity(project, s.asset, profile);
    if (key !== s.key || surfaces.get(url) !== s) return;
    await writeJsonAtomic(file, { key, dataUrl });
    owner.send(IPC_CHANNELS.htmlPresentationEvent, {
      type: "cover",
      asset: s.asset,
    });
  }
  return { dataUrl, ...bitmap.getSize() };
}
