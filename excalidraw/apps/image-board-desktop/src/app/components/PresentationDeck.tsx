import {
  type ButtonHTMLAttributes,
  type ReactNode,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import type { ExcalidrawElement } from "@excalidraw/element/types";
import type {
  DesktopBridgeApi,
  ProjectAssetPayload,
} from "../../shared/desktopBridgeTypes";
import {
  presentationAssetFromLink,
  type PresentationBitmap,
} from "../../shared/htmlPresentation";
import {
  documentAssetFromLink,
  noteLink,
  previewKindForFile,
} from "../../shared/projectDocumentAsset";
import { renderMarkdown } from "./ProjectFileCard";
import {
  HtmlPresentationCard,
  type HtmlStageControls,
} from "./HtmlPresentationCard";
import { copy } from "../copy";
import {
  addToCanvasIcon,
  arrangeSlidesIcon,
  browseNextIcon,
  browsePreviousIcon,
  checkIcon,
  closeIcon,
  compareCurtainIcon,
  compareSideBySideIcon,
  popoutIcon,
  recentProjectIcon,
  refreshIcon,
  snapshotIcon,
  toolRectangleIcon,
} from "./CoreStudioIcons";
import {
  linkedAsset,
  sourceIdFromAsset,
  sourceIdFromLink,
  sourceKind,
} from "../../shared/linkedDirectories";

export type SlideKind =
  | "image"
  | "html"
  | "markdown"
  | "video"
  | "audio"
  | "pdf"
  | "text";

export interface Slide {
  id: string;
  name: string;
  kind: SlideKind;
  asset: string;
  inline?: string;
  viewport?: unknown;
  x?: number;
  y?: number;
}

export type OpenLinkedPreview = (
  items: Slide[],
  firstId: string,
  compare?: boolean,
) => void;

type CompareViewMode = "single" | "split" | "curtain";

export function deckSlides(
  elements: readonly ExcalidrawElement[],
  imageName: (id: string) => string,
  linkedName?: (id: string) => string | undefined,
): Slide[] {
  const result: Slide[] = [];
  for (const el of elements) {
    if (el.isDeleted) continue;
    if (el.type === "image" && el.fileId) {
      result.push({
        id: el.id,
        kind: "image",
        asset: el.fileId,
        name: imageName(el.fileId),
        x: el.x,
        y: el.y,
      });
      continue;
    }
    const sourceId = sourceIdFromLink(el.link);
    if (sourceId) {
      const name =
        linkedName?.(sourceId) ?? String(el.customData?.presentationName ?? "");
      const kind = sourceKind(name);
      if (kind !== "attachment")
        result.push({
          id: el.id,
          kind,
          name,
          asset: linkedAsset(sourceId),
          x: el.x,
          y: el.y,
          viewport: el.customData?.presentationViewport,
        });
      continue;
    }
    const html = presentationAssetFromLink(el.link);
    const doc = documentAssetFromLink(el.link);
    const name = String(
      el.customData?.presentationName ?? doc?.split("/").pop() ?? html ?? "",
    );
    if (html) {
      result.push({
        id: el.id,
        kind: "html",
        asset: html,
        name,
        viewport: el.customData?.presentationViewport,
        x: el.x,
        y: el.y,
      });
    } else if (doc) {
      const kind = previewKindForFile(name);
      if (kind !== "attachment") {
        result.push({
          id: el.id,
          kind,
          asset: doc,
          name,
          x: el.x,
          y: el.y,
        });
      }
    } else if (el.link === noteLink) {
      const inline = String(el.customData?.markdown ?? "");
      result.push({
        id: el.id,
        kind: "markdown",
        asset: "",
        inline,
        name: inline.split("\n")[0].replace(/^#+\s*/, "") || "Markdown",
        x: el.x,
        y: el.y,
      });
    }
  }
  return result;
}

function sortSpatially(items: readonly Slide[]) {
  return [...items].sort((a, b) => {
    const ay = a.y ?? 0;
    const by = b.y ?? 0;
    if (Math.abs(ay - by) > 120) return ay - by;
    return (a.x ?? 0) - (b.x ?? 0);
  });
}

function isEditableTarget(target: EventTarget | null) {
  if (!(target instanceof HTMLElement)) return false;
  if (target.isContentEditable) return true;
  const tag = target.tagName;
  return tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT";
}

function slideKindLabel(kind: SlideKind) {
  switch (kind) {
    case "image":
      return "IMG";
    case "html":
      return "HTML";
    case "markdown":
      return "MD";
    case "video":
      return "VID";
    case "audio":
      return "AUD";
    case "pdf":
      return "PDF";
    case "text":
      return "TXT";
  }
}

type OnSourcePreview = (ids: string[]) => void;
type DirectoryActions = {
  add: (ids: string[]) => Promise<boolean>;
  placements: ReadonlyMap<string, readonly string[]>;
};

function useSlideSource(
  slide: Slide,
  project: string,
  bridge: DesktopBridgeApi,
  original: (id: string) => Promise<ProjectAssetPayload | undefined>,
  onSourcePreview?: OnSourcePreview,
) {
  // The stage is keyed by slide and reload. Only acknowledge the revision
  // that was visible at the start of this load, and only after it succeeded.
  const onLoaded = useRef(onSourcePreview);
  const ready = useCallback(() => {
    const id = sourceIdFromAsset(slide.asset);
    if (!id) return;
    onLoaded.current?.([id]);
    onLoaded.current = undefined;
  }, [slide.asset]);
  const [content, setContent] = useState("");
  const [error, setError] = useState("");
  useEffect(() => {
    let live = true;
    setContent("");
    setError("");
    const load = async () => {
      if (slide.kind === "image") {
        const sourceId = sourceIdFromAsset(slide.asset);
        if (sourceId && bridge.linkedPreview)
          return bridge.linkedPreview(project, sourceId, true);
        const file = await original(slide.asset);
        if (!file) throw new Error(copy.workbench.fileUnavailable);
        return "data:" + file.mimeType + ";base64," + file.dataBase64;
      }
      if (slide.kind === "markdown") {
        return renderMarkdown(
          slide.inline ??
            (await bridge.accessDocument!(project, slide.asset, "read")),
        );
      }
      if (slide.kind === "text") {
        return await bridge.accessDocument!(project, slide.asset, "read-text");
      }
      if (
        slide.kind === "video" ||
        slide.kind === "audio" ||
        slide.kind === "pdf"
      ) {
        return await bridge.accessDocument!(project, slide.asset, "url");
      }
      return "";
    };
    void load().then(
      (value) => {
        if (!live) return;
        setContent(value);
        if (slide.kind === "markdown" || slide.kind === "text") ready();
      },
      (e) => {
        if (live) setError(String(e));
      },
    );
    return () => {
      live = false;
    };
  }, [slide, project, bridge, original, ready]);
  return { content, error, ready };
}

function SlideContent({
  images,
  slide,
  project,
  bridge,
  original,
  onExit,
  onNavigate,
  onSnapshot,
  onStageControls,
  onSourcePreview,
}: {
  onSourcePreview?: OnSourcePreview;
  onExit: (exitTo?: "popout") => void;
  onNavigate: (delta: -1 | 1) => void;
  onSnapshot?: (bitmap: PresentationBitmap) => Promise<void>;
  onStageControls?: (controls: HtmlStageControls | null) => void;
  images?: { id: string; name: string }[];
  slide: Slide;
  project: string;
  bridge: DesktopBridgeApi;
  original: (id: string) => Promise<ProjectAssetPayload | undefined>;
}) {
  const { content, error, ready } = useSlideSource(
    slide,
    project,
    bridge,
    original,
    onSourcePreview,
  );
  if (error) return <p role="alert">{error}</p>;
  if (slide.kind === "html")
    return (
      <HtmlPresentationCard
        autoRun
        hideChrome
        images={images}
        viewport={slide.viewport}
        onSnapshot={onSnapshot}
        onStageControls={onStageControls}
        onPlaybackReady={ready}
        onExit={onExit}
        onNavigate={onNavigate}
        name={slide.name}
        projectPath={project}
        asset={slide.asset}
        permissions={bridge}
        open={bridge.openHtmlPresentation}
      />
    );
  if (slide.kind === "image")
    return content ? (
      <img src={content} alt={slide.name} onLoad={ready} />
    ) : null;
  if (slide.kind === "video")
    return content ? (
      <video
        className="presentation-deck__video"
        src={content}
        crossOrigin="anonymous"
        onLoadedMetadata={ready}
        controls
        playsInline
      />
    ) : null;
  if (slide.kind === "audio")
    return (
      <div className="presentation-deck__audio-stage">
        <span className="presentation-deck__kind" data-kind="audio">
          AUDIO
        </span>
        <strong>{slide.name}</strong>
        {content && (
          <audio
            src={content}
            onLoadedMetadata={ready}
            controls
            autoPlay={false}
          />
        )}
      </div>
    );
  if (slide.kind === "pdf")
    return content ? (
      <iframe
        title={slide.name}
        className="presentation-deck__pdf"
        onLoad={ready}
        src={`${content}#view=FitH`}
      />
    ) : null;
  if (slide.kind === "text")
    return (
      <article className="presentation-deck__text">
        <pre>{content}</pre>
      </article>
    );
  return <article dangerouslySetInnerHTML={{ __html: content }} />;
}

function CurtainImageCompare({
  left,
  right,
  project,
  bridge,
  original,
  onSourcePreview,
}: {
  onSourcePreview?: OnSourcePreview;
  left: Slide;
  right: Slide;
  project: string;
  bridge: DesktopBridgeApi;
  original: (id: string) => Promise<ProjectAssetPayload | undefined>;
}) {
  const [percent, setPercent] = useState(50);
  const a = useSlideSource(left, project, bridge, original, onSourcePreview);
  const b = useSlideSource(right, project, bridge, original, onSourcePreview);
  if (a.error || b.error) return <p role="alert">{a.error || b.error}</p>;
  return (
    <div
      className="presentation-deck__curtain"
      style={{ "--curtain-pos": `${percent}%` } as React.CSSProperties}
    >
      <div className="presentation-deck__curtain-frame">
        {b.content && (
          <img
            className="presentation-deck__curtain-img"
            src={b.content}
            alt={right.name}
            onLoad={b.ready}
          />
        )}
        {a.content && (
          <div className="presentation-deck__curtain-clip">
            <img
              className="presentation-deck__curtain-img"
              src={a.content}
              alt={left.name}
              onLoad={a.ready}
            />
          </div>
        )}
        <div className="presentation-deck__curtain-line" aria-hidden="true">
          <span className="presentation-deck__curtain-handle">⇄</span>
        </div>
        <span className="presentation-deck__pane-label presentation-deck__pane-label--left">
          {left.name}
        </span>
        <span className="presentation-deck__pane-label presentation-deck__pane-label--right">
          {right.name}
        </span>
        <input
          type="range"
          min={0}
          max={100}
          value={percent}
          aria-label={copy.htmlPresentation.deck.curtainSlider}
          className="presentation-deck__curtain-range"
          onChange={(e) => setPercent(Number(e.target.value))}
        />
      </div>
    </div>
  );
}

const presentIcon = (
  <svg viewBox="0 0 16 16" fill="none" aria-hidden="true">
    <rect
      x="1.75"
      y="2.75"
      width="12.5"
      height="9"
      rx="1.75"
      stroke="currentColor"
      strokeWidth="1.3"
    />
    <path d="M6.75 5.4 10.25 7.25 6.75 9.1V5.4Z" fill="currentColor" />
    <path
      d="M5.5 13.5h5"
      stroke="currentColor"
      strokeWidth="1.3"
      strokeLinecap="round"
    />
  </svg>
);

export function PresentationDeckTrigger({
  onClick,
  disabled = false,
}: {
  onClick: () => void;
  disabled?: boolean;
}) {
  const labels = copy.htmlPresentation.deck;
  return (
    <button
      type="button"
      className="presentation-deck__trigger"
      disabled={disabled}
      aria-label={labels.open}
      title={labels.open}
      onClick={onClick}
    >
      {presentIcon}
    </button>
  );
}

export interface SelectedComparePair {
  ids: [string, string];
  bothImages: boolean;
}

function DockButton({
  label,
  icon,
  busy,
  children,
  ...props
}: ButtonHTMLAttributes<HTMLButtonElement> & {
  label: string;
  icon: ReactNode;
  busy?: boolean;
}) {
  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      aria-busy={busy}
      {...props}
    >
      {busy ? refreshIcon : icon}
      {children}
    </button>
  );
}

function AddPreviewToCanvas({
  ids,
  actions,
}: {
  ids: string[];
  actions: DirectoryActions;
}) {
  const [adding, setAdding] = useState(false);
  const [failed, setFailed] = useState(false);
  const wanted = ids.filter((id) => !actions.placements.get(id)?.length);
  const done = !wanted.length;
  const labels = copy.linked;
  const multiple = wanted.length > 1;
  const label = done
    ? labels.onCanvas
    : adding
    ? labels.busy
    : failed
    ? labels.retryPlace
    : labels.place + (multiple ? " × " + wanted.length : "");
  return (
    <DockButton
      label={label}
      icon={done ? checkIcon : failed ? refreshIcon : addToCanvasIcon}
      className="presentation-deck__add-preview"
      busy={adding}
      disabled={adding || done}
      onClick={async () => {
        setFailed(false);
        setAdding(true);
        try {
          setFailed(!(await actions.add(wanted)));
        } catch {
          setFailed(true);
        } finally {
          setAdding(false);
        }
      }}
    >
      {multiple && !adding && !failed && (
        <span aria-hidden="true">×{wanted.length}</span>
      )}
    </DockButton>
  );
}

export function PresentationDeck({
  images,
  project,
  bridge,
  getSlides,
  getSelectedIds,
  selectedComparePair = null,
  disabled = false,
  hideTrigger = false,
  registerOpen,
  registerQuickLook,
  registerLinkedPreview,
  onSourcePreview,
  directoryActions,
  onSnapshot,
  original,
}: {
  project: string;
  bridge: DesktopBridgeApi;
  images?: { id: string; name: string }[];
  getSlides: () => Slide[];
  getSelectedIds?: () => string[];
  selectedComparePair?: SelectedComparePair | null;
  disabled?: boolean;
  hideTrigger?: boolean;
  registerOpen?: (fn: (() => void) | null) => void;
  registerQuickLook?: (fn: ((id: string) => void) | null) => void;
  registerLinkedPreview?: (fn: OpenLinkedPreview | null) => void;
  onSourcePreview?: OnSourcePreview;
  directoryActions?: DirectoryActions;
  onSnapshot?: (slide: Slide, bitmap: PresentationBitmap) => Promise<void>;
  original: (id: string) => Promise<ProjectAssetPayload | undefined>;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [slides, setSlides] = useState<Slide[]>([]);
  const [ids, setIds] = useState<string[]>([]);
  const [index, setIndex] = useState<number | null>(null);
  const [quickLook, setQuickLook] = useState(false);
  const [compareMode, setCompareMode] = useState<CompareViewMode>("single");
  const [htmlStage, setHtmlStage] = useState<HtmlStageControls | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const labels = copy.htmlPresentation.deck;
  const [fromDirectory, setFromDirectory] = useState(false);
  const browserFocus = useRef<{
    row: HTMLElement | null;
    browser: HTMLElement;
  } | null>(null);
  const ordered = useMemo(() => {
    const byId = new Map(slides.map((slide) => [slide.id, slide]));
    return ids.map((id) => byId.get(id)).filter((s): s is Slide => !!s);
  }, [ids, slides]);

  const openArrange = useCallback(async () => {
    setFromDirectory(false);
    browserFocus.current = null;
    setBusy(true);
    setError("");
    setQuickLook(false);
    setCompareMode("single");
    try {
      const choices = sortSpatially(getSlides());
      const saved = await bridge.presentationDeck?.(project);
      setSlides(choices);
      setIds(
        (saved ?? choices.map((s) => s.id)).filter((id) =>
          choices.some((s) => s.id === id),
        ),
      );
      setIndex(null);
      if (!dialog.current?.open) dialog.current?.showModal();
    } catch (e) {
      setError(String(e));
    } finally {
      setBusy(false);
    }
  }, [bridge, getSlides, project]);

  const openQuickLook = useCallback(
    (selectedIds: string[], initialMode?: CompareViewMode) => {
      const choices = sortSpatially(getSlides());
      if (!choices.length) return false;
      const selectedSlides = choices.filter((s) => selectedIds.includes(s.id));
      if (!selectedSlides.length) return false;
      const list = selectedSlides.length > 1 ? selectedSlides : choices;
      const startAt =
        selectedSlides.length === 1
          ? Math.max(
              0,
              list.findIndex((s) => s.id === selectedSlides[0].id),
            )
          : 0;
      setError("");
      setFromDirectory(false);
      browserFocus.current = null;
      setQuickLook(true);
      setCompareMode(
        initialMode ?? (selectedSlides.length === 2 ? "split" : "single"),
      );
      setSlides(choices);
      setIds(list.map((s) => s.id));
      setIndex(startAt);
      if (!dialog.current?.open) dialog.current?.showModal();
      return true;
    },
    [getSlides],
  );

  const restoreCanvasFocus = useCallback(() => {
    const doc = dialog.current?.ownerDocument;
    if (!doc) return;
    const origin = browserFocus.current;
    if (origin?.browser.isConnected) {
      const target = origin.row?.isConnected
        ? origin.row
        : origin.browser.querySelector<HTMLElement>("[data-source-row]") ??
          origin.browser.querySelector<HTMLElement>("input[type=search]");
      target?.focus({ preventScroll: true });
      return;
    }
    const container = doc.querySelector<HTMLElement>(".excalidraw-container");
    if (container) container.focus({ preventScroll: true });
    else doc.defaultView?.focus();
  }, []);

  const exitTarget = useRef<"popout" | undefined>(undefined);
  const close = useCallback(
    (exitTo?: "popout") => {
      exitTarget.current = exitTo;
      dialog.current?.close();
      setIndex(null);
      setSlides([]);
      setIds([]);
      setFromDirectory(false);
      setQuickLook(false);
      setCompareMode("single");
      setHtmlStage(null);
      if (!exitTo) restoreCanvasFocus();
    },
    [restoreCanvasFocus],
  );

  const step = useCallback(
    (delta: -1 | 1) => {
      setIndex((current) => {
        if (current === null || !ordered.length) return current;
        return Math.max(0, Math.min(ordered.length - 1, current + delta));
      });
    },
    [ordered.length],
  );

  // Intercept Escape in capture phase while Quick Look / Deck is open so
  // Excalidraw does not also receive Escape and clear the canvas selection.
  useEffect(() => {
    const win = dialog.current?.ownerDocument.defaultView ?? window;
    const onEscape = (event: KeyboardEvent) => {
      if (event.key === "Escape" && dialog.current?.open) {
        event.preventDefault();
        event.stopPropagation();
        event.stopImmediatePropagation();
        close();
      }
    };
    win.addEventListener("keydown", onEscape, true);
    return () => win.removeEventListener("keydown", onEscape, true);
  }, [close]);

  // Tap Space on selected media (without panning drag) to launch instant Quick Look.
  useEffect(() => {
    if (disabled || !getSelectedIds) return;
    const win = dialog.current?.ownerDocument.defaultView ?? window;
    let tap: { time: number; moved: boolean } | null = null;
    const onKeyDown = (event: KeyboardEvent) => {
      if (
        event.code !== "Space" ||
        event.repeat ||
        event.metaKey ||
        event.ctrlKey ||
        event.altKey ||
        event.shiftKey
      )
        return;
      if (dialog.current?.open) return;
      if (isEditableTarget(event.target)) return;
      if (
        event.target instanceof win.Element &&
        event.target.closest(".linked-browser")
      )
        return;
      if (
        document.querySelector(
          ".html-presentation[data-interacting='true'], .project-file-card[data-interacting='true']",
        )
      )
        return;
      if (!getSelectedIds().length) return;
      tap = { time: performance.now(), moved: false };
    };
    const markMoved = () => {
      if (tap) tap.moved = true;
    };
    const onKeyUp = (event: KeyboardEvent) => {
      if (event.code !== "Space" || !tap) return;
      const current = tap;
      tap = null;
      if (current.moved || performance.now() - current.time > 320) return;
      if (dialog.current?.open || isEditableTarget(event.target)) return;
      const selected = getSelectedIds();
      if (selected.length && openQuickLook(selected)) {
        event.preventDefault();
      }
    };
    const clearTap = () => {
      tap = null;
    };
    win.addEventListener("keydown", onKeyDown, true);
    win.addEventListener("keyup", onKeyUp, true);
    win.addEventListener("pointerdown", markMoved, true);
    win.addEventListener("wheel", markMoved, true);
    win.addEventListener("blur", clearTap);
    return () => {
      win.removeEventListener("keydown", onKeyDown, true);
      win.removeEventListener("keyup", onKeyUp, true);
      win.removeEventListener("pointerdown", markMoved, true);
      win.removeEventListener("wheel", markMoved, true);
      win.removeEventListener("blur", clearTap);
    };
  }, [disabled, getSelectedIds, openQuickLook]);

  useEffect(() => {
    if (index === null) return;
    const win = dialog.current?.ownerDocument.defaultView;
    const message = (e: MessageEvent) => {
      if (
        e.source === dialog.current?.querySelector("iframe")?.contentWindow &&
        e.data === "corestudio:exit-presentation-fullscreen"
      )
        close();
    };
    win?.addEventListener("message", message);
    return () => win?.removeEventListener("message", message);
  }, [index, close]);

  const playing = index !== null && index < ordered.length;
  const dock = useRef<HTMLDivElement>(null);
  const [dockRevealed, setDockRevealed] = useState(false);
  useEffect(() => {
    const bar = dock.current;
    if (!playing || !bar || !bridge.onPresentationPointer) return;
    const win = bar.ownerDocument.defaultView!;
    let current: HTMLButtonElement | null = null;
    const off = bridge.onPresentationPointer((point) => {
      // Native HTML receives mouse events. Use the desktop pointer feed to
      // reveal at bottom center and keep the dock open across its tracking band.
      if (!point) {
        setDockRevealed(false);
      } else if (
        point.y >= win.innerHeight - 10 &&
        Math.abs(point.x - win.innerWidth / 2) <= win.innerWidth / 4
      ) {
        setDockRevealed(true);
      }
      const hit = point && bar.ownerDocument.elementFromPoint(point.x, point.y);
      const button = hit?.closest("button");
      const next =
        button && bar.contains(button) && !button.disabled ? button : null;
      if (current === next) return;
      current?.removeAttribute("data-pointer-hover");
      next?.setAttribute("data-pointer-hover", "");
      current = next;
    });
    return () => {
      off();
      setDockRevealed(false);
      current?.removeAttribute("data-pointer-hover");
    };
  }, [playing, bridge]);

  useEffect(() => {
    if (!playing) return;
    exitTarget.current = undefined;
    let live = true;
    void bridge.setPresentationFullscreen?.(true).catch((e) => {
      if (live) setError(String(e));
    });
    return () => {
      live = false;
      void bridge
        .setPresentationFullscreen?.(false, exitTarget.current)
        .catch(() => {});
    };
  }, [playing, bridge]);

  useEffect(() => {
    if (!registerOpen) return;
    registerOpen(() => {
      void openArrange();
    });
    return () => registerOpen(null);
  }, [registerOpen, openArrange]);

  useEffect(() => {
    if (!registerQuickLook) return;
    registerQuickLook((id: string) => {
      openQuickLook([id], "single");
    });
    return () => registerQuickLook(null);
  }, [registerQuickLook, openQuickLook]);

  useEffect(() => {
    if (!registerLinkedPreview) return;
    registerLinkedPreview((items, firstId, compare = false) => {
      const start = items.findIndex((item) => item.id === firstId);
      if (start < 0) return;
      const active = dialog.current?.ownerDocument.activeElement;
      const browser = active?.closest<HTMLElement>(".linked-browser");
      browserFocus.current = browser
        ? {
            browser,
            row: active?.closest<HTMLElement>("[data-source-row]") ?? null,
          }
        : null;
      setFromDirectory(true);
      setError("");
      setQuickLook(false);
      setSlides(items);
      setIds(items.map((item) => item.id));
      setIndex(start);
      setCompareMode(compare ? "split" : "single");
      if (!dialog.current?.open) dialog.current?.showModal();
    });
    return () => registerLinkedPreview(null);
  }, [registerLinkedPreview]);

  const move = (id: string, offset: number) => {
    const next = [...ids],
      at = next.indexOf(id),
      to = at + offset;
    if (at < 0 || to < 0 || to >= next.length) return;
    [next[to], next[at]] = [next[at], next[to]];
    setIds(next);
  };

  const activeSlide = playing && index !== null ? ordered[index] : null;
  const canSplit = ordered.length >= 2;
  const pairLeft =
    canSplit && index !== null
      ? ordered[Math.min(index, ordered.length - 2)]
      : null;
  const pairRight =
    canSplit && index !== null
      ? ordered[Math.min(index, ordered.length - 2) + 1]
      : null;
  const canCurtain = pairLeft?.kind === "image" && pairRight?.kind === "image";
  const effectiveCompare: CompareViewMode =
    compareMode === "curtain" && canCurtain
      ? "curtain"
      : compareMode === "split" && canSplit
      ? "split"
      : "single";

  const visibleSources = [
    ...new Set(
      (effectiveCompare === "single"
        ? [activeSlide]
        : [pairLeft, pairRight]
      ).flatMap((slide) => sourceIdFromAsset(slide?.asset ?? "") ?? []),
    ),
  ].join(",");
  const [pendingUpdate, setPendingUpdate] = useState<
    "prompt" | "later" | false
  >(false);
  const [refreshEpoch, refresh] = useState(0);
  useEffect(() => {
    setPendingUpdate(false);
    if (!visibleSources) return;
    const activeIds = visibleSources.split(",");
    return bridge.onHtmlPresentationEvent?.((event) => {
      if (
        event.type === "changed" &&
        activeIds.includes(sourceIdFromAsset(event.asset) ?? "")
      )
        setPendingUpdate((state) => (state === "later" ? state : "prompt"));
    });
  }, [visibleSources, bridge, refreshEpoch]);

  return (
    <>
      {!hideTrigger && (
        <PresentationDeckTrigger
          disabled={busy}
          onClick={() => void openArrange()}
        />
      )}
      {!playing && !disabled && selectedComparePair && (
        <div
          className="presentation-deck__selection-bar"
          role="toolbar"
          aria-label={labels.splitCompare}
        >
          <button
            type="button"
            className="presentation-deck__selection-action"
            onClick={() => openQuickLook(selectedComparePair.ids, "split")}
          >
            {labels.splitCompare}
          </button>
          {selectedComparePair.bothImages && (
            <button
              type="button"
              className="presentation-deck__selection-action"
              onClick={() => openQuickLook(selectedComparePair.ids, "curtain")}
            >
              {labels.curtainCompare}
            </button>
          )}
          <kbd className="presentation-deck__kbd">Space</kbd>
        </div>
      )}
      {error && !dialog.current?.open && <span role="alert">{error}</span>}
      <dialog
        className="presentation-deck"
        ref={dialog}
        data-playing={playing}
        onCancel={(e) => {
          e.preventDefault();
          close();
        }}
        onClose={(event) => {
          // A queued close from the previous session can arrive after showModal.
          if (event.currentTarget.open) return;
          setIndex(null);
          setQuickLook(false);
          setCompareMode("single");
          if (!exitTarget.current) restoreCanvasFocus();
        }}
        onKeyDown={(e) => {
          if (!playing || index === null) return;
          if (e.key === "ArrowRight") {
            e.preventDefault();
            step(1);
          } else if (e.key === "ArrowLeft") {
            e.preventDefault();
            step(-1);
          } else if (
            e.code === "Space" &&
            activeSlide?.kind !== "html" &&
            activeSlide?.kind !== "video" &&
            activeSlide?.kind !== "audio" &&
            !isEditableTarget(e.target)
          ) {
            e.preventDefault();
            close();
          }
        }}
      >
        {error && <p role="alert">{error}</p>}
        {!playing || !activeSlide || index === null ? (
          <>
            <header className="presentation-deck__header">
              <h2>{labels.order}</h2>
            </header>
            <ol className="presentation-deck__list">
              {[...ordered, ...slides.filter((s) => !ids.includes(s.id))].map(
                (s) => (
                  <li key={s.id} className="presentation-deck__item">
                    <label>
                      <input
                        type="checkbox"
                        checked={ids.includes(s.id)}
                        onChange={(e) =>
                          setIds(
                            e.target.checked
                              ? [...ids, s.id]
                              : ids.filter((id) => id !== s.id),
                          )
                        }
                      />
                      <span
                        className="presentation-deck__kind"
                        data-kind={s.kind}
                      >
                        {slideKindLabel(s.kind)}
                      </span>
                      <span className="presentation-deck__item-name">
                        {s.name}
                      </span>
                    </label>
                    {ids.includes(s.id) && (
                      <div className="presentation-deck__reorder">
                        <button
                          type="button"
                          aria-label={labels.up + " " + s.name}
                          disabled={ids[0] === s.id}
                          onClick={() => move(s.id, -1)}
                        >
                          ↑
                        </button>
                        <button
                          type="button"
                          aria-label={labels.down + " " + s.name}
                          disabled={ids.at(-1) === s.id}
                          onClick={() => move(s.id, 1)}
                        >
                          ↓
                        </button>
                      </div>
                    )}
                  </li>
                ),
              )}
            </ol>
            <footer className="presentation-deck__footer">
              <button type="button" onClick={() => close()}>
                {labels.close}
              </button>
              <button
                type="button"
                className="presentation-deck__primary"
                disabled={!ordered.length || busy}
                onClick={async () => {
                  setBusy(true);
                  try {
                    await bridge.presentationDeck?.(project, ids);
                    setQuickLook(false);
                    setCompareMode("single");
                    setIndex(0);
                  } catch (e) {
                    setError(String(e));
                  } finally {
                    setBusy(false);
                  }
                }}
              >
                {labels.play}
              </button>
            </footer>
          </>
        ) : (
          <>
            <main
              className="presentation-deck__stage"
              data-compare={effectiveCompare}
            >
              {effectiveCompare === "curtain" && pairLeft && pairRight ? (
                <CurtainImageCompare
                  key={pairLeft.id + ":" + pairRight.id + ":" + refreshEpoch}
                  onSourcePreview={onSourcePreview}
                  left={pairLeft}
                  right={pairRight}
                  project={project}
                  bridge={bridge}
                  original={original}
                />
              ) : effectiveCompare === "split" && pairLeft && pairRight ? (
                <div className="presentation-deck__split">
                  <section className="presentation-deck__split-pane">
                    <span
                      className="presentation-deck__pane-label"
                      title={pairLeft.name}
                    >
                      {pairLeft.name}
                    </span>
                    <SlideContent
                      images={images}
                      key={pairLeft.id + ":" + refreshEpoch}
                      slide={pairLeft}
                      onSourcePreview={onSourcePreview}
                      project={project}
                      bridge={bridge}
                      original={original}
                      onExit={close}
                      onNavigate={step}
                    />
                  </section>
                  <section className="presentation-deck__split-pane">
                    <span
                      className="presentation-deck__pane-label"
                      title={pairRight.name}
                    >
                      {pairRight.name}
                    </span>
                    <SlideContent
                      images={images}
                      key={pairRight.id + ":" + refreshEpoch}
                      slide={pairRight}
                      onSourcePreview={onSourcePreview}
                      project={project}
                      bridge={bridge}
                      original={original}
                      onExit={close}
                      onNavigate={step}
                    />
                  </section>
                </div>
              ) : (
                <SlideContent
                  images={images}
                  key={activeSlide.id + ":" + refreshEpoch}
                  slide={activeSlide}
                  onSourcePreview={onSourcePreview}
                  project={project}
                  bridge={bridge}
                  original={original}
                  onSnapshot={
                    onSnapshot
                      ? (bitmap) => onSnapshot(activeSlide, bitmap)
                      : undefined
                  }
                  onStageControls={
                    activeSlide.kind === "html" ? setHtmlStage : undefined
                  }
                  onExit={close}
                  onNavigate={step}
                />
              )}
            </main>
            <footer
              className="presentation-deck__stage-footer"
              data-collapsed={
                effectiveCompare === "single" &&
                activeSlide.kind === "html" &&
                !!bridge.onPresentationPointer &&
                pendingUpdate !== "prompt" &&
                !dockRevealed
              }
            >
              <div ref={dock} className="presentation-deck__dock">
                {pendingUpdate && (
                  <div className="presentation-deck__dock-group">
                    {pendingUpdate === "prompt" && (
                      <span className="presentation-deck__dock-status">
                        {copy.linked.sourceUpdated}
                      </span>
                    )}
                    <DockButton
                      label={copy.linked.refresh}
                      icon={refreshIcon}
                      onClick={() => refresh((n) => n + 1)}
                    />
                    {pendingUpdate === "prompt" && (
                      <DockButton
                        label={copy.linked.later}
                        icon={recentProjectIcon}
                        onClick={() => setPendingUpdate("later")}
                      />
                    )}
                  </div>
                )}
                {effectiveCompare === "single" && (
                  <div className="presentation-deck__dock-group">
                    <DockButton
                      label={labels.prev}
                      icon={browsePreviousIcon}
                      disabled={!index}
                      onClick={() => step(-1)}
                    />
                    <span
                      className="presentation-deck__dock-title"
                      title={activeSlide.name}
                    >
                      {activeSlide.name}
                    </span>
                    <span className="presentation-deck__dock-counter">
                      {index + 1} / {ordered.length}
                    </span>
                    <DockButton
                      label={labels.next}
                      icon={browseNextIcon}
                      disabled={index + 1 >= ordered.length}
                      onClick={() => step(1)}
                    />
                  </div>
                )}
                {canSplit && (
                  <div className="presentation-deck__dock-group">
                    <DockButton
                      label={labels.single}
                      icon={toolRectangleIcon}
                      aria-pressed={effectiveCompare === "single"}
                      onClick={() => setCompareMode("single")}
                    />
                    <DockButton
                      label={labels.splitCompare}
                      icon={compareSideBySideIcon}
                      aria-pressed={effectiveCompare === "split"}
                      onClick={() => setCompareMode("split")}
                    />
                    {canCurtain && (
                      <DockButton
                        label={labels.curtainCompare}
                        icon={compareCurtainIcon}
                        aria-pressed={effectiveCompare === "curtain"}
                        onClick={() => setCompareMode("curtain")}
                      />
                    )}
                  </div>
                )}
                {effectiveCompare === "single" &&
                  activeSlide.kind === "html" &&
                  htmlStage &&
                  (htmlStage.capture || htmlStage.popout) && (
                    <div className="presentation-deck__dock-group">
                      {htmlStage.capture && (
                        <DockButton
                          label={
                            htmlStage.snapshotState === "capturing"
                              ? copy.htmlPresentation.snapshotting
                              : htmlStage.snapshotState === "saved"
                              ? copy.htmlPresentation.snapshotted
                              : copy.htmlPresentation.snapshot
                          }
                          icon={
                            htmlStage.snapshotState === "saved"
                              ? checkIcon
                              : snapshotIcon
                          }
                          data-snapshot-state={htmlStage.snapshotState}
                          disabled={htmlStage.snapshotState === "capturing"}
                          busy={htmlStage.snapshotState === "capturing"}
                          onClick={(e) => {
                            e.currentTarget.blur();
                            htmlStage.capture?.();
                          }}
                        />
                      )}
                      {htmlStage.popout && (
                        <DockButton
                          label={copy.htmlPresentation.popout}
                          icon={popoutIcon}
                          onClick={(e) => {
                            e.currentTarget.blur();
                            htmlStage.popout?.();
                          }}
                        />
                      )}
                    </div>
                  )}
                <div className="presentation-deck__dock-group">
                  {fromDirectory && directoryActions && visibleSources && (
                    <AddPreviewToCanvas
                      key={visibleSources}
                      ids={visibleSources.split(",")}
                      actions={directoryActions}
                    />
                  )}
                  {quickLook && (
                    <DockButton
                      label={labels.arrange}
                      icon={arrangeSlidesIcon}
                      onClick={() => void openArrange()}
                    />
                  )}
                  <DockButton
                    label={labels.exit}
                    icon={closeIcon}
                    onClick={() => close()}
                  />
                </div>
              </div>
            </footer>
          </>
        )}
      </dialog>
    </>
  );
}
