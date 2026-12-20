import {
  type ButtonHTMLAttributes,
  type ReactNode,
  useCallback,
  useEffect,
  useImperativeHandle,
  useLayoutEffect,
  type RefObject,
  useRef,
  useState,
} from "react";
import { ImageDetail } from "./ImageDetail";
import {
  CanvasPlacementButton,
  type CanvasPlacement,
} from "./CanvasPlacementButton";
import type { ImageRecordMap } from "../../shared/projectTypes";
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
type Preview = Pick<FilePane, "files" | "index">;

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

type DirectoryActions = {
  files?: ReadonlyMap<string, LinkedFile>;
  manage?: (id?: string) => void;
  locate?: (id: string) => void;
  add: (ids: string[]) => Promise<boolean>;
  placements: ReadonlyMap<string, readonly string[]>;
};

function useSlideSource(
  slide: Slide,
  project: string,
  bridge: DesktopBridgeApi,
  hidden: boolean,
) {
  const dispatch = useWorkspace()?.dispatch;
  const [loaded, setLoaded] = useState(false);
  const ready = useCallback(() => setLoaded(true), []);
  useEffect(() => {
    if (!loaded || hidden) return;
    dispatch?.({ type: "viewed", file: slide });
  }, [dispatch, slide, loaded, hidden]);
  const [content, setContent] = useState("");
  const [error, setError] = useState("");
  useEffect(() => {
    let live = true;
    setContent("");
    setError("");
    const load = async () => {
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
  }, [slide, project, bridge, ready]);
  return {
    content,
    error,
    ready,
    failed: () => setError(copy.workbench.fileUnavailable),
  };
}

function SlideContent({
  hidden,
  retry,
  onSourceChanged,
  images,
  slide,
  project,
  bridge,
  onExit,
  onNavigate,
  onSnapshot,
  onStageControls,
}: {
  hidden: boolean;
  retry: () => void;
  onSourceChanged: () => void;
  onExit: (exitTo?: "popout") => void;
  onNavigate: (delta: -1 | 1) => void;
  onSnapshot?: (bitmap: PresentationBitmap) => Promise<void>;
  onStageControls?: (controls: HtmlStageControls | null) => void;
  images?: { id: string; name: string }[];
  slide: Slide;
  project: string;
  bridge: DesktopBridgeApi;
}) {
  const { content, error, ready, failed } = useSlideSource(
    slide,
    project,
    bridge,
    hidden,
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
        <span className="presentation-deck__audio-label">AUDIO</span>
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

export function PresentationDeck({
  images,
  project,
  bridge,
  getSlides,
  getSelectedIds,
  disabled = false,
  registerQuickLook,
  registerLinkedPreview,
  directoryActions,
  onSnapshot,
  imageTools,
  placement,
  original,
}: {
  project: string;
  bridge: DesktopBridgeApi;
  images?: { id: string; name: string }[];
  getSlides: () => Slide[];
  getSelectedIds?: () => string[];
  disabled?: boolean;
  registerQuickLook?: (fn: ((ids: string[]) => void) | null) => void;
  registerLinkedPreview?: (fn: OpenLinkedPreview | null) => void;
  directoryActions?: DirectoryActions;
  imageTools?: {
    records: ImageRecordMap;
    onCopyColor: (color: string) => void;
    onCopyText: (text: string) => void;
  };
  placement?: (file: Slide) => CanvasPlacement | undefined;
  onSnapshot?: (slide: Slide, bitmap: PresentationBitmap) => Promise<void>;
  original: (id: string) => Promise<ProjectAssetPayload | undefined>;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [preview, setPreview] = useState<Preview | null>(null);
  const workspace = useWorkspace();
  const browserFocus = useRef<{
    row: HTMLElement | null;
    browser: HTMLElement;
  } | null>(null);

  const openQuickLook = useCallback(
    (selectedIds: string[]) => {
      const files = sortSpatially(getSlides());
      const ids = new Set(selectedIds);
      const selected = files.filter((file) => ids.has(file.id));
      if (!selected.length) return false;
      browserFocus.current = null;
      setPreview(
        selected.length === 1
          ? { files, index: files.indexOf(selected[0]) }
          : { files: selected, index: 0 },
      );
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
      setPreview(null);
      if (!exitTo) restoreCanvasFocus();
    },
    [restoreCanvasFocus],
  );

  const step = useCallback((delta: -1 | 1) => {
    setPreview((current) => {
      if (!current) return current;
      const index = current.index + delta;
      return index >= 0 && index < current.files.length
        ? { ...current, index }
        : current;
    });
  }, []);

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
    if (!registerQuickLook) return;
    registerQuickLook(openQuickLook);
    return () => registerQuickLook(null);
  }, [registerQuickLook, openQuickLook]);

  useEffect(() => {
    if (!registerLinkedPreview) return;
    registerLinkedPreview((items, firstId) => {
      const start = items.findIndex((item) => item.id === firstId);
      if (start < 0) return;
      const active = dialog.current?.ownerDocument.activeElement;
      const browser = active?.closest<HTMLElement>(
        ".linked-browser, .image-asset-sidebar__list",
      );
      browserFocus.current = browser
        ? {
            browser,
            row:
              active?.closest<HTMLElement>(
                ".image-asset-sidebar__item, [data-source-row]",
              ) ?? null,
          }
        : null;
      setPreview({ files: items, index: start });
      if (!dialog.current?.open) dialog.current?.showModal();
    });
    return () => registerLinkedPreview(null);
  }, [registerLinkedPreview]);

  const options = {
    project,
    bridge,
    images,
    onSnapshot,
    directoryActions,
    imageTools,
    placement,
    original,
  };
  // Reuse the preview's key when opening it in a pane so HTML, video and PDF
  // keep their current state.
  const sessions =
    workspace?.state.panes.filter((p): p is FilePane => p.kind === "file") ??
    [];
  const nextId = "file-" + (workspace?.state.nextFile ?? 1);
  return [...sessions, undefined].map((pane) => (
    <FileStage
      key={pane?.id ?? nextId}
      {...options}
      pane={pane}
      launcher={pane ? undefined : dialog}
      files={pane?.files ?? preview?.files ?? []}
      index={pane?.index ?? preview?.index ?? 0}
      closePreview={close}
      stepPreview={step}
    />
  ));
}

function FileStage({
  pane,
  launcher,
  files,
  index,
  closePreview,
  stepPreview,
  project,
  bridge,
  images,
  onSnapshot,
  directoryActions,
  imageTools,
  placement,
  original,
}: Pick<
  Parameters<typeof PresentationDeck>[0],
  | "project"
  | "bridge"
  | "images"
  | "onSnapshot"
  | "directoryActions"
  | "imageTools"
  | "placement"
  | "original"
> &
  Preview & {
    pane?: FilePane;
    launcher?: RefObject<HTMLDialogElement | null>;
    closePreview: (exitTo?: "popout") => void;
    stepPreview: (delta: -1 | 1) => void;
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
  const activeSlide = files[index];
  const playing = !!activeSlide && (!pane || fullscreen);
  const hasSequence = files.length > 1;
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
  // A disabled navigation button can return focus to the document body.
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
  const [imageSlot, setImageSlot] = useState<HTMLDivElement | null>(null);
  const readImage = useCallback(
    async (asset: string) => {
      const source = sourceIdFromAsset(asset);
      if (source) return bridge.linkedPreview?.(project, source, true);
      return original(asset);
    },
    [bridge, project, original],
  );
  const record =
    activeSlide?.kind === "image" && !visibleSources
      ? imageTools?.records[activeSlide.asset]
      : undefined;
  const action: CanvasPlacement | undefined =
    !activeSlide || problem
      ? undefined
      : directoryActions && visibleSources
      ? {
          onBoard: !!directoryActions.placements.get(visibleSources)?.length,
          locate: directoryActions.locate
            ? () => directoryActions.locate!(visibleSources)
            : undefined,
          add: () => directoryActions.add([visibleSources]),
        }
      : placement?.(activeSlide);
  const add = action && (
    <CanvasPlacementButton
      key={activeSlide.asset || activeSlide.id}
      {...action}
      locate={
        action.locate
          ? () => {
              if (playing) close();
              action.locate?.();
            }
          : undefined
      }
      tooltip={!playing}
      className="presentation-deck__add-preview"
    />
  );
  const paneControls =
    pane && !playing ? (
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
              disabled={index + 1 >= files.length}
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
        {activeSlide && (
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
              {activeSlide.kind === "image" ? (
                <ImageDetail
                  projectPath={project}
                  item={{
                    fileId: activeSlide.asset,
                    revision: sourceFile?.revision,
                    unavailable: problem,
                    title: activeSlide.name,
                    sizeLabel: record
                      ? record.width + " × " + record.height + " px"
                      : "",
                    aspectRatio:
                      record && record.height > 0
                        ? record.width / record.height
                        : 1,
                    source:
                      activeSlide.source ??
                      record?.assetPath ??
                      activeSlide.name,
                  }}
                  index={index}
                  count={files.length}
                  readOriginal={readImage}
                  imageRecords={visibleSources ? {} : imageTools?.records ?? {}}
                  onCopyColor={(color) => imageTools?.onCopyColor(color)}
                  onCopyText={(text) => imageTools?.onCopyText(text)}
                  onClose={close}
                  onNavigate={step}
                  initialZoom={activeSlide.imageZoom}
                  toolbarSlot={playing ? imageSlot : null}
                  onReady={() => {
                    if (!pane?.hidden)
                      dispatch?.({ type: "viewed", file: activeSlide });
                  }}
                />
              ) : (
                <SlideContent
                  images={images}
                  key={activeSlide.id + ":" + refreshEpoch}
                  retry={() => refresh((n) => n + 1)}
                  onSourceChanged={onSourceChanged}
                  hidden={!!pane?.hidden}
                  slide={activeSlide}
                  project={project}
                  bridge={bridge}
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
                          {index + 1} / {files.length}
                        </span>
                        <DockButton
                          label={labels.next}
                          icon={browseNextIcon}
                          aria-keyshortcuts="ArrowRight"
                          disabled={index + 1 >= files.length}
                          onClick={() => step(1)}
                        />
                      </>
                    )}
                  </div>
                )}

                {activeSlide.kind === "image" && (
                  <div
                    ref={setImageSlot}
                    className="presentation-deck__dock-group"
                  />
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
                  {!pane && workspace && !problem && (
                    <DockButton
                      label={copy.workspace.add}
                      icon={openAlongsideIcon}
                      onClick={() => {
                        closePreview();
                        workspace.dispatch({
                          type: "open",
                          files,
                          ids: [activeSlide.id],
                        });
                      }}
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
