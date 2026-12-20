import { useEffect, useRef, useState } from "react";
import type { DesktopBridgeApi } from "../../shared/desktopBridgeTypes";
type Control = NonNullable<DesktopBridgeApi["presentationSurface"]>;
type LayoutSnapshot = {
  x: number;
  y: number;
  width: number;
  height: number;
  zoom: number;
  interactive: boolean;
  clipX: number;
  clipY: number;
  clipWidth: number;
  clipHeight: number;
  dock?: { x: number; y: number; width: number; height: number };
};

function sameLayout(a: LayoutSnapshot | null, b: LayoutSnapshot) {
  return (
    a !== null &&
    a.x === b.x &&
    a.y === b.y &&
    a.width === b.width &&
    a.height === b.height &&
    a.zoom === b.zoom &&
    a.interactive === b.interactive &&
    a.clipX === b.clipX &&
    a.clipY === b.clipY &&
    a.clipWidth === b.clipWidth &&
    a.clipHeight === b.clipHeight &&
    a.dock?.x === b.dock?.x &&
    a.dock?.y === b.dock?.y &&
    a.dock?.width === b.dock?.width &&
    a.dock?.height === b.dock?.height
  );
}

export function NativePresentationPage({
  mode,
  project,
  asset,
  url,
  control,
  interacting,
  allowCover,
  onError,
}: {
  mode: string;
  project: string;
  asset: string;
  url: string;
  control: Control;
  interacting: boolean;
  allowCover: boolean;
  onError: (s: string) => void;
}) {
  const page = useRef<HTMLDivElement>(null),
    state = useRef({ interacting, allowCover });
  state.current = { interacting, allowCover };
  const [preview, setPreview] = useState("");
  useEffect(() => {
    const node = page.current!;
    const win = node.ownerDocument.defaultView!;
    let live = true,
      raf = 0,
      previous: LayoutSnapshot | "hidden" | null = null,
      wasInteracting = state.current.interacting,
      busy = false,
      nextPreview = 0,
      stableFrames = 0,
      lastDataUrl = "",
      coverTries = 0,
      covered = false,
      // Let the guest paint its new viewport before caching the first frame.
      nextCover = win.performance.now() + 300;
    // A running view moves between a pane and the modal without reloading.
    // Observe the persistent host, since the floating toolbar only exists in the modal.
    const deck = node.closest<HTMLElement>(".presentation-deck");
    const rail = node.closest<HTMLElement>(".workspace-rail");
    let toolbar = deck?.querySelector(".presentation-deck__dock");
    let dockChanged = false;
    const invalidateDock = () => {
      toolbar = deck?.querySelector(".presentation-deck__dock");
      dockChanged = true;
    };
    const observer = deck && new win.MutationObserver(invalidateDock);
    if (deck && observer) {
      observer.observe(deck, {
        attributes: true,
        childList: true,
        characterData: true,
        subtree: true,
      });
      deck.addEventListener("transitionend", invalidateDock);
      deck.addEventListener("focusin", invalidateDock);
      deck.addEventListener("focusout", invalidateDock);
    }
    const wakePreview = (now: number) => {
      stableFrames = 0;
      nextPreview = now;
    };
    const tick = (now: number) => {
      if (!live) return;
      const rect = node.getBoundingClientRect(),
        w = node.offsetWidth;
      const x = Math.round(rect.left),
        y = Math.round(rect.top),
        width = Math.max(1, Math.round(rect.width)),
        height = Math.max(1, Math.round(rect.height));
      const embedded = deck?.dataset.embedded === "true";
      const area = embedded ? rail?.getBoundingClientRect() : undefined;
      const left = Math.max(0, x, Math.ceil(area?.left ?? 0)),
        top = Math.max(0, y, Math.ceil(area?.top ?? 0)),
        right = Math.min(
          win.innerWidth,
          x + width,
          Math.floor(area?.right ?? win.innerWidth),
        ),
        bottom = Math.min(
          win.innerHeight,
          y + height,
          Math.floor(area?.bottom ?? win.innerHeight),
        );
      const onScreen =
        right - left > 1 && bottom - top > 1 && !node.closest("[inert]");
      const visible = onScreen && !node.ownerDocument.hidden;
      const clip = {
        x: left,
        y: top,
        width: Math.max(1, right - left),
        height: Math.max(1, bottom - top),
      };
      // Only run expensive hit-tests while the user is actively interacting.
      // Inset corner probes past the card's border-radius arc so rounded full-bleed
      // cards still attach cleanly while detecting real occlusion by panels/dialogs.
      let canAttach = false;
      if (
        visible &&
        state.current.interacting &&
        !(
          embedded &&
          node.ownerDocument.querySelector(
            '.workspace-list, dialog[open], [aria-modal="true"]',
          )
        )
      ) {
        const insetX = Math.min(
          18,
          Math.max(2, Math.floor((right - left) / 6)),
        );
        const insetY = Math.min(
          18,
          Math.max(2, Math.floor((bottom - top) / 6)),
        );
        const hit = (px: number, py: number) => {
          const target = node.ownerDocument.elementFromPoint(px, py);
          // The native dock is composited separately, above both live panes.
          return node.contains(target) || toolbar?.contains(target);
        };
        canAttach = [
          [left + insetX, top + insetY],
          [right - insetX, top + insetY],
          [(left + right) / 2, (top + bottom) / 2],
          [left + insetX, bottom - insetY],
          [right - insetX, bottom - insetY],
        ].every(([px, py]) => hit(px, py));
      }
      if (wasInteracting && !state.current.interacting) {
        // Exiting interaction: immediately capture the latest live state.
        wakePreview(now);
      }
      wasInteracting = state.current.interacting;
      const zoom = w && rect.width ? Number((rect.width / w).toFixed(4)) : 1;
      const bar = canAttach && toolbar?.getBoundingClientRect();
      const dock =
        bar &&
        bar.width &&
        bar.height &&
        bar.left < right &&
        bar.right > left &&
        bar.top < bottom &&
        bar.bottom > top
          ? {
              x: Math.round(bar.left),
              y: Math.round(bar.top),
              width: Math.round(bar.width),
              height: Math.round(bar.height),
            }
          : undefined;
      const snapshot: LayoutSnapshot = {
        x,
        y,
        width,
        height,
        zoom,
        interactive: canAttach,
        clipX: clip.x,
        clipY: clip.y,
        clipWidth: clip.width,
        clipHeight: clip.height,
        dock,
      };
      const layout = {
        type: "layout" as const,
        x,
        y,
        width,
        height,
        zoom,
        interactive: canAttach,
        clip,
        dock,
      };
      if (
        onScreen &&
        (previous === "hidden" ||
          !sameLayout(previous, snapshot) ||
          (dock && dockChanged))
      ) {
        const sizeChanged =
          previous === null ||
          previous === "hidden" ||
          previous.width !== snapshot.width ||
          previous.height !== snapshot.height ||
          previous.zoom !== snapshot.zoom;
        dockChanged = false;
        previous = snapshot;
        if (sizeChanged) wakePreview(now + 120);
        const hint =
          dock &&
          toolbar?.querySelector('[role="tooltip"]')?.getBoundingClientRect();
        const dockHint =
          hint &&
          hint.top >= 0 &&
          hint.left >= 0 &&
          hint.width > 0 &&
          hint.height > 0
            ? {
                x: Math.round(hint.left),
                y: Math.round(hint.top),
                width: Math.round(hint.width),
                height: Math.round(hint.height),
              }
            : undefined;
        void control(project, url, { ...layout, dockHint }).catch((e) => {
          if (live) onError(String(e));
        });
      } else if (!onScreen && previous !== "hidden") {
        previous = "hidden";
        void control(project, url, { ...layout, interactive: false }).catch(
          () => {},
        );
      }
      const wantCover =
        visible && state.current.allowCover && !covered && now >= nextCover;
      const wantPreview =
        visible && !canAttach && stableFrames < 4 && now >= nextPreview;
      if (visible && !busy && (wantCover || wantPreview)) {
        busy = true;
        if (wantCover) {
          coverTries++;
          nextCover = now + Math.min(15000, 1200 * coverTries);
        }
        void control(project, url, { type: wantCover ? "cover" : "preview" })
          .then((frame) => {
            if (!live) return;
            if (frame) {
              if (frame.dataUrl === lastDataUrl) {
                stableFrames++;
              } else {
                lastDataUrl = frame.dataUrl;
                stableFrames = 0;
                setPreview(frame.dataUrl);
              }
              if (wantCover) covered = true;
            } else {
              stableFrames++;
            }
            const backoff = [500, 1100, 2400, 5000][Math.min(stableFrames, 3)];
            nextPreview = win.performance.now() + backoff;
          })
          .catch(() => {
            // Background cover/preview capture can transiently fail during macOS
            // fullscreen Space transitions; back off quietly instead of showing a red error.
            nextPreview = win.performance.now() + 2000;
          })
          .finally(() => {
            busy = false;
          });
      }
      raf = win.requestAnimationFrame(tick);
    };
    raf = win.requestAnimationFrame(tick);
    return () => {
      live = false;
      observer?.disconnect();
      deck?.removeEventListener("transitionend", invalidateDock);
      deck?.removeEventListener("focusin", invalidateDock);
      deck?.removeEventListener("focusout", invalidateDock);
      win.cancelAnimationFrame(raf);
    };
  }, [asset, project, url, control, onError, mode]);
  return (
    <div
      className="html-presentation__native"
      ref={page}
      style={{ pointerEvents: interacting ? "auto" : "none" }}
    >
      {preview && <img src={preview} alt="" />}
    </div>
  );
}

export function usePresentationCover(
  bridge:
    | Pick<DesktopBridgeApi, "presentationCover" | "onHtmlPresentationEvent">
    | undefined,
  project: string,
  asset: string,
) {
  const [cover, setCover] = useState("");
  useEffect(() => {
    let live = true,
      sequence = 0;
    const refresh = () => {
      const id = ++sequence;
      void bridge?.presentationCover?.(project, asset).then(
        (url) => {
          if (live && id === sequence) setCover(url);
        },
        () => {
          if (live && id === sequence) setCover("");
        },
      );
    };
    refresh();
    const off = bridge?.onHtmlPresentationEvent?.((e) => {
      if ("asset" in e && e.asset === asset) refresh();
    });
    return () => {
      live = false;
      off?.();
    };
  }, [bridge, project, asset]);
  return cover;
}
export function PresentationThumbnail({
  bridge,
  project,
  asset,
}: {
  bridge: DesktopBridgeApi;
  project: string;
  asset: string;
}) {
  const src = usePresentationCover(bridge, project, asset);
  return src ? (
    <img className="image-asset-sidebar__thumbnail" src={src} alt="" />
  ) : (
    <span
      className="image-asset-sidebar__thumbnail image-asset-sidebar__file"
      data-kind="html"
    >
      HTML
    </span>
  );
}
