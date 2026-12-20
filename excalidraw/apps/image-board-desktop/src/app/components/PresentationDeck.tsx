import {
  type ButtonHTMLAttributes,
  type ReactNode,
  useCallback,
  useEffect,
  useMemo,
  useImperativeHandle,
  useLayoutEffect,
  type RefObject,
  useRef,
  useState,
} from "react";
import { WorkspacePanel, useWorkspace } from "./Workspace";
import { projectErrorMessage } from "../currentProjectState";
import { sourceStatus } from "../linkedBrowserModel";
import type { FilePane } from "../workspace";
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
import { PresentationToolbar } from "./PresentationToolbar";
import {
  addToCanvasIcon,
  arrangeSlidesIcon,
  browseNextIcon,
  browsePreviousIcon,
  checkIcon,
  closeIcon,
  openAlongsideIcon,
  paneExpandIcon,
  popoutIcon,
  recentProjectIcon,
  refreshIcon,
  snapshotIcon,
} from "./CoreStudioIcons";
import {
  linkedAsset,
  sourceIdFromAsset,
  sourceIdFromLink,
  sourceKind,
  type LinkedFile,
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
  source?: string;
  name: string;
  kind: SlideKind;
  asset: string;
  inline?: string;
  imageZoom?: number;
  viewport?: unknown;
  x?: number;
  y?: number;
}

export type OpenLinkedPreview = (items: Slide[], firstId: string) => void;

export function deckSlides(
  elements: readonly ExcalidrawElement[],
  imageName: (id: string) => string,
  linkedLabel?: (id: string) => Pick<Slide, "name" | "source"> | undefined,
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
      const label = linkedLabel?.(sourceId);
      const name = label?.name ?? String(el.customData?.presentationName ?? "");
      const kind = sourceKind(name);
      if (kind !== "attachment")
        result.push({
          id: el.id,
          kind,
          name,
          asset: linkedAsset(sourceId),
          source: label?.source ?? copy.linked.external + " / " + name,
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

export function sortSpatially(items: readonly Slide[]) {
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
  files?: ReadonlyMap<string, LinkedFile>;
  manage?: (id?: string) => void;
  add: (ids: string[]) => Promise<boolean>;
  placements: ReadonlyMap<string, readonly string[]>;
};

function useSlideSource(
  slide: Slide,
  project: string,
  bridge: DesktopBridgeApi,
  original: (id: string) => Promise<ProjectAssetPayload | undefined>,
  hidden: boolean,
  onSourcePreview?: OnSourcePreview,
) {
  // The stage is keyed by slide and reload. Only acknowledge the revision
  // that was visible at the start of this load, and only after it succeeded.
  const dispatch = useWorkspace()?.dispatch;
  const onLoaded = useRef(onSourcePreview);
  const [loaded, setLoaded] = useState(false);
  const ready = useCallback(() => setLoaded(true), []);
  useEffect(() => {
    if (!loaded || hidden) return;
    dispatch?.({ type: "viewed", file: slide });
    const id = sourceIdFromAsset(slide.asset);
    if (id) onLoaded.current?.([id]);
    onLoaded.current = undefined;
  }, [dispatch, slide, loaded, hidden]);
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
        if (live)
          setError(projectErrorMessage(e, copy.workbench.fileUnavailable));
      },
    );
    return () => {
      live = false;
    };
  }, [slide, project, bridge, original, ready]);
  return {
    content,
    error,
    ready,
    failed: () => setError(copy.workbench.fileUnavailable),
  };
}

function StageImage({
  src,
  name,
  initialZoom = 1,
  ready,
  failed,
}: {
  src: string;
  name: string;
  initialZoom?: number;
  ready: () => void;
  failed: () => void;
}) {
  const [scale, zoom] = useState(initialZoom);
  const image = useRef<HTMLImageElement>(null);
  const anchor = useRef<{ x: number; y: number } | null>(null);
  const drag = useRef<{ x: number; y: number } | null>(null);
  useLayoutEffect(() => {
    const stage = image.current?.parentElement;
    if (stage && initialZoom > 1) {
      stage.scrollLeft = (stage.scrollWidth - stage.clientWidth) / 2;
      stage.scrollTop = (stage.scrollHeight - stage.clientHeight) / 2;
    }
  }, [initialZoom]);
  const setScale = (next: number, x: number, y: number) => {
    const img = image.current;
    if (!img) return;
    const stage = img.parentElement!;
    const rect = stage.getBoundingClientRect();
    const left = x - rect.left,
      top = y - rect.top;
    anchor.current = {
      x: ((stage.scrollLeft + left) * next) / scale - left,
      y: ((stage.scrollTop + top) * next) / scale - top,
    };
    zoom(next);
  };
  useLayoutEffect(() => {
    const node = image.current;
    if (!node) return;
    const stage = node.parentElement!;
    if (anchor.current) {
      stage.scrollLeft = anchor.current.x;
      stage.scrollTop = anchor.current.y;
      anchor.current = null;
    }
    const wheel = (event: WheelEvent) => {
      if (!event.ctrlKey && !event.metaKey) return;
      event.preventDefault();
      event.stopPropagation();
      setScale(
        Math.min(8, Math.max(1, scale * Math.exp(-event.deltaY / 150))),
        event.clientX,
        event.clientY,
      );
    };
    node.addEventListener("wheel", wheel, { passive: false });
    return () => node.removeEventListener("wheel", wheel);
  }, [scale]);
  return (
    <img
      src={src}
      alt={name}
      ref={image}
      onLoad={ready}
      onError={failed}
      draggable={false}
      style={{
        flexShrink: 0,
        width: scale * 100 + "%",
        height: scale * 100 + "%",
        cursor: scale === 1 ? "zoom-in" : "grab",
      }}
      onDoubleClick={(e) => setScale(scale === 1 ? 2 : 1, e.clientX, e.clientY)}
      onPointerDown={(e) => {
        if (scale === 1 || e.button !== 0) return;
        e.currentTarget.setPointerCapture(e.pointerId);
        const stage = e.currentTarget.parentElement!;
        drag.current = {
          x: stage.scrollLeft + e.clientX,
          y: stage.scrollTop + e.clientY,
        };
      }}
      onPointerMove={(e) => {
        if (!drag.current) return;
        const stage = e.currentTarget.parentElement!;
        stage.scrollLeft = drag.current.x - e.clientX;
        stage.scrollTop = drag.current.y - e.clientY;
      }}
      onLostPointerCapture={() => {
        drag.current = null;
      }}
    />
  );
}

function SlideContent({
  hidden,
  retry,
  onSourceChanged,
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
  hidden: boolean;
  retry: () => void;
  onSourceChanged: () => void;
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
  const { content, error, ready, failed } = useSlideSource(
    slide,
    project,
    bridge,
    original,
    hidden,
    onSourcePreview,
  );
  if (error)
    return (
      <div className="workspace-file-error">
        <p role="alert">{error}</p>
        <button type="button" onClick={retry}>
          {copy.browse.retry}
        </button>
      </div>
    );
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
        onSourceChanged={onSourceChanged}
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
      <StageImage
        src={content}
        name={slide.name}
        initialZoom={slide.imageZoom}
        failed={failed}
        ready={ready}
      />
    ) : null;
  if (slide.kind === "video")
    return content ? (
      <video
        className="presentation-deck__video"
        src={content}
        crossOrigin="anonymous"
        onError={failed}
        onLoadedMetadata={ready}
        controls
        controlsList="nofullscreen"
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
            onError={failed}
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
    <button type="button" aria-label={label} aria-busy={busy} {...props}>
      {busy ? refreshIcon : icon}
      {children}
    </button>
  );
}

function AddPreviewToCanvas({
  id,
  actions,
  embedded,
}: {
  id: string;
  embedded: boolean;
  actions: DirectoryActions;
}) {
  const [adding, setAdding] = useState(false);
  const [failed, setFailed] = useState(false);
  const done = !!actions.placements.get(id)?.length;
  const labels = copy.linked;
  const label = done
    ? labels.onCanvas
    : adding
    ? labels.busy
    : failed
    ? labels.retryPlace
    : labels.place;
  return (
    <DockButton
      label={label}
      icon={done ? checkIcon : failed ? refreshIcon : addToCanvasIcon}
      title={embedded ? label : undefined}
      className="presentation-deck__add-preview"
      busy={adding}
      data-added={done}
      data-error={failed}
      disabled={adding || done}
      onClick={async () => {
        setFailed(false);
        setAdding(true);
        try {
          setFailed(!(await actions.add([id])));
        } catch {
          setFailed(true);
        } finally {
          setAdding(false);
        }
      }}
    />
  );
}

export function PresentationDeck({
  images,
  project,
  bridge,
  getSlides,
  getSelectedIds,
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
  const workspace = useWorkspace();
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const labels = copy.htmlPresentation.deck;
  const browserFocus = useRef<{
    row: HTMLElement | null;
    browser: HTMLElement;
  } | null>(null);
  const ordered = useMemo(() => {
    const byId = new Map(slides.map((slide) => [slide.id, slide]));
    return ids.map((id) => byId.get(id)).filter((s): s is Slide => !!s);
  }, [ids, slides]);

  const openArrange = useCallback(async () => {
    browserFocus.current = null;
    setBusy(true);
    setError("");
    setQuickLook(false);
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
    (selectedIds: string[]) => {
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
      browserFocus.current = null;
      setQuickLook(true);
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
  }, []);

  const close = useCallback(
    (exitTo?: "popout") => {
      dialog.current?.close();
      setIndex(null);
      setSlides([]);
      setIds([]);
      setQuickLook(false);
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
        event.target.closest(
          ".linked-browser, .workspace-panel:not([data-kind=canvas]), .workspace-picker, .workspace-heading, button, video, audio, .side-dock",
        )
      )
        return;
      if (
        win.document.querySelector(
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
    if (!registerOpen) return;
    registerOpen(() => {
      void openArrange();
    });
    return () => registerOpen(null);
  }, [registerOpen, openArrange]);

  useEffect(() => {
    if (!registerQuickLook) return;
    registerQuickLook((id: string) => {
      openQuickLook([id]);
    });
    return () => registerQuickLook(null);
  }, [registerQuickLook, openQuickLook]);

  useEffect(() => {
    if (!registerLinkedPreview) return;
    registerLinkedPreview((items, firstId) => {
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
      setError("");
      setQuickLook(false);
      setSlides(items);
      setIds(items.map((item) => item.id));
      setIndex(start);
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

  const options = {
    project,
    bridge,
    images,
    onSnapshot,
    onSourcePreview,
    directoryActions,
    original,
  };
  // The last seat hosts quick look. Pinning it to the workspace retains its key,
  // live HTML guest, video/PDF element and current reading position.
  const sessions =
    workspace?.state.panes.filter((p): p is FilePane => p.kind === "file") ??
    [];
  const nextId = "file-" + (workspace?.state.nextFile ?? 1);
  return (
    <>
      {!hideTrigger && (
        <PresentationDeckTrigger
          disabled={busy}
          onClick={() => void openArrange()}
        />
      )}
      {error && !dialog.current?.open && <span role="alert">{error}</span>}
      {[...sessions, undefined].map((pane) => (
        <FileStage
          key={pane?.id ?? nextId}
          {...options}
          pane={pane}
          launcher={pane ? undefined : dialog}
          ordered={pane?.files ?? ordered}
          index={pane?.index ?? index}
          closePreview={close}
          stepPreview={step}
          arrange={!pane && quickLook ? openArrange : undefined}
        >
          {!pane && index === null && (
            <>
              {error && <p role="alert">{error}</p>}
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
          )}
        </FileStage>
      ))}
    </>
  );
}

function FileStage({
  pane,
  launcher,
  ordered,
  index,
  closePreview,
  stepPreview,
  arrange,
  project,
  bridge,
  images,
  onSnapshot,
  onSourcePreview,
  directoryActions,
  original,
  children,
}: Pick<
  Parameters<typeof PresentationDeck>[0],
  | "project"
  | "bridge"
  | "images"
  | "onSnapshot"
  | "onSourcePreview"
  | "directoryActions"
  | "original"
> & {
  pane?: FilePane;
  launcher?: RefObject<HTMLDialogElement | null>;
  ordered: readonly Slide[];
  index: number | null;
  closePreview: (exitTo?: "popout") => void;
  stepPreview: (delta: -1 | 1) => void;
  arrange?: () => Promise<void>;
  children: ReactNode;
}) {
  const workspace = useWorkspace();
  const dialog = useRef<HTMLDialogElement>(null);
  useImperativeHandle(launcher, () => dialog.current!, [launcher]);
  const [fullscreen, setFullscreen] = useState(false);
  const expandButton = useRef<HTMLButtonElement>(null);
  const wasFullscreen = useRef(false);
  useLayoutEffect(() => {
    if (wasFullscreen.current && !fullscreen)
      expandButton.current?.focus({ preventScroll: true });
    wasFullscreen.current = fullscreen;
  }, [fullscreen]);
  const [error, setError] = useState("");
  const [htmlStage, setHtmlStage] = useState<HtmlStageControls | null>(null);
  const exitTarget = useRef<"popout" | undefined>(undefined);
  const labels = copy.htmlPresentation.deck;
  const activeSlide = index === null ? null : ordered[index];
  const playing = !!activeSlide && (!pane || fullscreen);
  const hasSequence = ordered.length > 1;
  useEffect(() => {
    if (pane?.hidden) {
      dialog.current
        ?.querySelectorAll<HTMLMediaElement>("audio, video")
        .forEach((media) => {
          if (!media.paused) media.pause();
        });
    }
  }, [pane?.hidden]);
  const dispatch = workspace?.dispatch;
  const step = useCallback(
    (delta: -1 | 1) => {
      if (pane) dispatch?.({ type: "step", id: pane.id, delta });
      else stepPreview(delta);
    },
    [dispatch, pane, stepPreview],
  );
  const close = useCallback(
    (exitTo?: "popout") => {
      exitTarget.current = exitTo;
      if (!pane) return closePreview(exitTo);
      if (dialog.current?.open) dialog.current.close();
      setFullscreen(false);
      if (exitTo === "popout") dispatch?.({ type: "close", id: pane.id });
    },
    [closePreview, pane, dispatch],
  );
  useEffect(() => {
    if (!playing) return;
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
  }, [playing, close]);

  const [showTitlebar, setShowTitlebar] = useState(false);
  useEffect(() => {
    if (!playing) return;
    exitTarget.current = undefined;
    let live = true;
    const unsubscribe = bridge.onPresentationTitlebar?.(setShowTitlebar);
    void bridge.setPresentationFullscreen?.(true).catch((e) => {
      if (live) setError(String(e));
    });
    return () => {
      live = false;
      unsubscribe?.();
      void bridge
        .setPresentationFullscreen?.(false, exitTarget.current)
        .catch(() => {});
    };
  }, [playing, bridge]);

  const kind = activeSlide?.kind;
  // Opening the viewer replaces the focused arrangement form. At either
  // end of a sequence a newly disabled button can also return focus to body.
  useEffect(() => {
    const root = dialog.current;
    if (!root) return;
    const doc = root.ownerDocument;
    const win = doc.defaultView!;
    const keyDown = (event: KeyboardEvent) => {
      if (!root.open || event.isComposing || event.defaultPrevented) return;
      if (event.key === "Escape") {
        event.preventDefault();
        event.stopImmediatePropagation();
        close();
        return;
      }
      const target = event.target;
      if (
        !playing ||
        event.altKey ||
        event.ctrlKey ||
        event.metaKey ||
        event.shiftKey ||
        !(target instanceof win.Element) ||
        (target !== doc.body && !root.contains(target)) ||
        target.closest(
          "input, textarea, select, video, audio, [contenteditable=true]",
        )
      )
        return;
      if (event.key === "ArrowRight") step(1);
      else if (event.key === "ArrowLeft") step(-1);
      else if (
        event.code === "Space" &&
        kind !== "html" &&
        kind !== "video" &&
        kind !== "audio" &&
        !target.closest("button")
      )
        close();
      else return;
      event.preventDefault();
      event.stopPropagation();
    };
    win.addEventListener("keydown", keyDown, true);
    return () => win.removeEventListener("keydown", keyDown, true);
  }, [playing, kind, close, step]);

  const visibleSources = sourceIdFromAsset(activeSlide?.asset ?? "");
  const [pendingUpdate, setPendingUpdate] = useState<
    "prompt" | "later" | false
  >(false);
  const [refreshEpoch, refresh] = useState(0);
  useEffect(() => {
    setPendingUpdate(false);
  }, [activeSlide, refreshEpoch]);
  const onSourceChanged = useCallback(() => {
    setPendingUpdate((state) => (state === "later" ? state : "prompt"));
  }, []);

  const sourceFile = visibleSources
    ? directoryActions?.files?.get(visibleSources)
    : undefined;
  const problem =
    visibleSources && directoryActions?.files
      ? sourceStatus(sourceFile?.status ?? "missing")
      : "";
  const add =
    directoryActions && visibleSources && !problem ? (
      <AddPreviewToCanvas
        key={visibleSources}
        id={visibleSources}
        embedded={!playing}
        actions={directoryActions}
      />
    ) : null;
  const paneControls =
    pane && index !== null && !playing ? (
      <>
        {problem && (
          <button
            className="workspace-problem"
            title={problem + " · " + copy.linked.controls}
            type="button"
            onClick={() => directoryActions?.manage?.(sourceFile?.rootId)}
          >
            <span role="status">{problem}</span>
          </button>
        )}
        {pendingUpdate && !problem && (
          <button
            type="button"
            title={copy.linked.refresh}
            aria-label={copy.linked.refresh}
            onClick={() => refresh((n) => n + 1)}
          >
            {refreshIcon}
          </button>
        )}
        {pendingUpdate === "prompt" && !problem && (
          <button
            type="button"
            title={copy.linked.later}
            aria-label={copy.linked.later}
            onClick={() => setPendingUpdate("later")}
          >
            {recentProjectIcon}
          </button>
        )}
        {hasSequence && (
          <>
            <button
              type="button"
              title={labels.prev}
              aria-label={labels.prev}
              disabled={!index}
              onClick={() => step(-1)}
            >
              {browsePreviousIcon}
            </button>
            <button
              type="button"
              title={labels.next}
              aria-label={labels.next}
              disabled={index + 1 >= ordered.length}
              onClick={() => step(1)}
            >
              {browseNextIcon}
            </button>
          </>
        )}
        {add}
        <button
          ref={expandButton}
          type="button"
          title={copy.htmlPresentation.fullScreen}
          aria-label={copy.htmlPresentation.fullScreen}
          onClick={() => {
            dialog.current?.showModal();
            setFullscreen(true);
          }}
        >
          {paneExpandIcon}
        </button>
      </>
    ) : null;

  return (
    <WorkspacePanel pane={pane} actions={paneControls}>
      <dialog
        className="presentation-deck"
        ref={dialog}
        data-playing={playing}
        data-embedded={!!pane && !playing}
        onKeyDown={(event) => {
          if (
            !playing &&
            pane &&
            !event.defaultPrevented &&
            !event.altKey &&
            !event.ctrlKey &&
            !event.metaKey &&
            !(event.target as Element).closest(
              "button,input,textarea,select,video,audio,[contenteditable=true]",
            ) &&
            (event.key === "ArrowRight" || event.key === "ArrowLeft")
          ) {
            event.preventDefault();
            step(event.key === "ArrowRight" ? 1 : -1);
          }
          if (activeSlide) event.stopPropagation();
        }}
        onCancel={(e) => {
          e.preventDefault();
          close();
        }}
        onClose={(e) => {
          if (e.currentTarget.open) return;
          if (pane) setFullscreen(false);
          else if (activeSlide) closePreview(exitTarget.current);
        }}
      >
        {error && <p role="alert">{error}</p>}
        {!activeSlide || index === null ? (
          children
        ) : (
          <>
            {playing && showTitlebar && (
              <header className="presentation-deck__window-title">
                <span title={activeSlide.name}>{activeSlide.name}</span>
              </header>
            )}
            <main
              className="presentation-deck__stage"
              tabIndex={pane ? 0 : undefined}
            >
              <SlideContent
                images={images}
                key={activeSlide.id + ":" + refreshEpoch}
                retry={() => refresh((n) => n + 1)}
                onSourceChanged={onSourceChanged}
                hidden={!!pane?.hidden}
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
            </main>
            {playing && (
              <PresentationToolbar
                bridge={bridge}
                autoHide={
                  activeSlide.kind === "html" &&
                  !problem &&
                  pendingUpdate !== "prompt"
                }
              >
                {problem && (
                  <span
                    className="presentation-deck__dock-status"
                    role="status"
                  >
                    {problem}
                  </span>
                )}
                {pendingUpdate && !problem && (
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
                {(hasSequence || !showTitlebar) && (
                  <div
                    className="presentation-deck__dock-group"
                    data-navigation={hasSequence}
                  >
                    {hasSequence && (
                      <DockButton
                        label={labels.prev}
                        icon={browsePreviousIcon}
                        aria-keyshortcuts="ArrowLeft"
                        disabled={!index}
                        onClick={() => step(-1)}
                      />
                    )}
                    {!showTitlebar && (
                      <span
                        className="presentation-deck__dock-title"
                        title={activeSlide.name}
                      >
                        {activeSlide.name}
                      </span>
                    )}
                    {hasSequence && (
                      <>
                        <span className="presentation-deck__dock-counter">
                          {index + 1} / {ordered.length}
                        </span>
                        <DockButton
                          label={labels.next}
                          icon={browseNextIcon}
                          aria-keyshortcuts="ArrowRight"
                          disabled={index + 1 >= ordered.length}
                          onClick={() => step(1)}
                        />
                      </>
                    )}
                  </div>
                )}

                {activeSlide.kind === "html" &&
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
                  {add}
                  {!pane && workspace && (
                    <DockButton
                      label={copy.workspace.add}
                      icon={openAlongsideIcon}
                      onClick={() => {
                        closePreview();
                        workspace.dispatch({
                          type: "open",
                          files: ordered,
                          ids: [activeSlide.id],
                        });
                      }}
                    />
                  )}
                  {arrange && (
                    <DockButton
                      label={labels.arrange}
                      icon={arrangeSlidesIcon}
                      onClick={() => void arrange()}
                    />
                  )}
                  <DockButton
                    label={labels.exit}
                    aria-keyshortcuts="Escape"
                    icon={closeIcon}
                    onClick={() => close()}
                  />
                </div>
              </PresentationToolbar>
            )}
          </>
        )}
      </dialog>
    </WorkspacePanel>
  );
}
