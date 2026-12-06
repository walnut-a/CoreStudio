import { createPortal } from "react-dom";
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
} from "react";
import type { DesktopBridgeApi } from "../../shared/desktopBridgeTypes";
import {
  PRESENTATION_EXIT_MESSAGE,
  PRESENTATION_SANDBOX,
} from "../../shared/htmlPresentation";
import {
  HtmlPresentationPermissions,
  type PresentationControls,
} from "./HtmlPresentationPermissions";
import {
  NativePresentationPage,
  usePresentationCover,
} from "./NativePresentationPage";
import {
  PresentationViewport,
  presentationViewports,
  viewportMode,
  type PresentationViewportMode,
} from "./PresentationViewport";
import {
  registerCanvasCardController,
  unregisterCanvasCardController,
} from "./canvasFileCardRegistry";
import { shouldPreferFullscreenForRect } from "./CanvasFileHudOverlay";
import type { PresentationEvent } from "../../shared/htmlPresentation";
import { copy } from "../copy";
import "./HtmlPresentationCard.css";

export const PresentationInspectorHost = createContext<{
  id: string;
  node: HTMLElement;
} | null>(null);

export function HtmlPresentationCard({
  elementId,
  asset,
  name,
  projectPath,
  open,
  fullscreenWindow,
  permissions,
  viewport = "auto",
  onViewport,
  images,
  onSnapshot,
  onExit,
  onNavigate,
  onInspect,
  autoRun = false,
  hideChrome = false,
  externalHud = false,
}: {
  onSnapshot?: (
    bitmap: import("../../shared/htmlPresentation").PresentationBitmap,
  ) => Promise<void>;
  onExit?: () => void;
  onNavigate?: (delta: -1 | 1) => void;
  onInspect?: () => void;
  autoRun?: boolean;
  hideChrome?: boolean;
  externalHud?: boolean;
  images?: { id: string; name: string }[];
  viewport?: unknown;
  onViewport?: (mode: PresentationViewportMode) => void;
  permissions?: PresentationControls;
  elementId?: string;
  asset: string;
  name: string;
  projectPath: string;
  fullscreenWindow?: DesktopBridgeApi["setPresentationFullscreen"];
  open?: DesktopBridgeApi["openHtmlPresentation"];
}) {
  const inspector = useContext(PresentationInspectorHost);
  const card = useRef<HTMLDivElement>(null);
  const [url, setUrl] = useState("");
  const requestId = useRef(0);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");
  const [fullscreen, setFullscreen] = useState(false);
  const [showPermissions, setShowPermissions] = useState(false);
  const [issues, setIssues] = useState<
    Extract<PresentationEvent, { type: "resource" }>[]
  >([]);
  const [interacting, setInteracting] = useState(false);
  const folderPicker = useRef<HTMLInputElement>(null);
  const [suggested, setSuggested] = useState<PresentationViewportMode>();
  const [source, setSource] = useState<string | null>(null);
  const [snapshotState, setSnapshotState] = useState<
    "idle" | "capturing" | "saved"
  >("idle");
  const snapshotTimerRef = useRef<number | null>(null);
  const cover = usePresentationCover(permissions, projectPath, asset);
  const playback = useRef("");
  const wantsPlayback = useRef(false);
  const start = useCallback(async () => {
    if (!open) return;
    wantsPlayback.current = true;
    setIssues([]);
    const id = ++requestId.current;
    setError("");
    setPending(true);
    try {
      const nextUrl = await open({ projectPath, asset });
      if (id !== requestId.current) return;
      playback.current = nextUrl;
      await permissions?.presentationSurface?.(projectPath, nextUrl, {
        type: "start",
        asset,
      });
      if (id !== requestId.current) {
        void permissions
          ?.presentationSurface?.(projectPath, nextUrl, { type: "stop" })
          .catch(() => {});
        return;
      }
      setUrl(nextUrl);
    } catch (err) {
      if (id === requestId.current)
        setError(err instanceof Error ? err.message : String(err));
    } finally {
      if (id === requestId.current) setPending(false);
    }
  }, [open, projectPath, asset, permissions]);
  useEffect(
    () => () => {
      wantsPlayback.current = false;
      requestId.current++;
      if (snapshotTimerRef.current !== null) {
        window.clearTimeout(snapshotTimerRef.current);
      }
    },
    [],
  );
  useEffect(
    () => () => {
      if (url)
        void permissions
          ?.presentationSurface?.(projectPath, url, { type: "stop" })
          .catch(() => {});
    },
    [permissions, projectPath, url],
  );
  useEffect(
    () =>
      permissions?.onHtmlPresentationEvent?.((event) => {
        if (event.type === "viewport") {
          if (event.url === playback.current) setSuggested(event.mode);
          return;
        }
        if (event.type === "cover") return;
        if (event.type === "navigate") {
          if (event.url === playback.current) onNavigate?.(event.delta);
          return;
        }
        if (event.type === "escape") {
          if (event.url === playback.current) {
            setFullscreen(false);
            setInteracting(false);
            onExit?.();
          }
          return;
        }
        if (event.type === "changed" || event.type === "access") {
          if (event.asset === asset) setSource(null);
          if (event.asset !== asset || !wantsPlayback.current || !open) return;
          playback.current = "";
          setUrl("");
          void start();
          return;
        }
        if (
          event.url !== playback.current &&
          !(
            (event.reason === "missing" || event.reason === "image") &&
            playback.current.startsWith(event.url + "/")
          )
        )
          return;
        setIssues((previous) =>
          previous.some(
            (issue) =>
              issue.reason === event.reason &&
              issue.resource === event.resource,
          ) || previous.length >= 12
            ? previous
            : [...previous, event],
        );
      }),
    [permissions, asset, open, start, onExit, onNavigate],
  );

  useEffect(() => {
    const node = card.current;
    const win = node?.ownerDocument.defaultView;
    if (!fullscreen || !node || !win) return;
    const exit = () => setFullscreen(false);
    const keydown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        exit();
      }
    };
    const message = (event: MessageEvent) => {
      if (
        event.data === PRESENTATION_EXIT_MESSAGE &&
        event.source === node.querySelector("iframe")?.contentWindow
      )
        exit();
    };
    const hidden = () => {
      if (node.ownerDocument.hidden) exit();
    };
    node.ownerDocument.addEventListener("visibilitychange", hidden);
    win.addEventListener("message", message);
    win.addEventListener("keydown", keydown, true);
    return () => {
      win.removeEventListener("message", message);
      win.removeEventListener("keydown", keydown, true);
      node.ownerDocument.removeEventListener("visibilitychange", hidden);
      if (node.isConnected) node.hidePopover();
      void fullscreenWindow?.(false).catch((err: Error) =>
        setError(err.message),
      );
    };
  }, [fullscreen, fullscreenWindow]);

  useEffect(() => {
    if (autoRun && !wantsPlayback.current) {
      setInteracting(true);
      void start();
    }
  }, [autoRun, start]);
  const run = () => {
    if (!pending) {
      setInteracting(true);
      void start();
    }
  };
  const enterFullscreen = useCallback(async () => {
    const node = card.current;
    if (!node || !fullscreenWindow) {
      setInteracting(true);
      if (!wantsPlayback.current) void start();
      return;
    }
    try {
      setInteracting(true);
      if (!wantsPlayback.current) void start();
      if (!fullscreen) {
        node.showPopover();
        setFullscreen(true);
        await fullscreenWindow(true);
      }
    } catch (err) {
      setFullscreen(false);
      setError(err instanceof Error ? err.message : String(err));
    }
  }, [fullscreen, fullscreenWindow, start]);

  const enterInteractive = useCallback(
    (preferFullscreen?: boolean) => {
      const rect = card.current?.getBoundingClientRect();
      const shouldPopFullscreen =
        preferFullscreen ??
        (Boolean(externalHud && fullscreenWindow && rect) &&
          shouldPreferFullscreenForRect(rect!.width, rect!.height));
      if (shouldPopFullscreen && fullscreenWindow) {
        void enterFullscreen();
        return;
      }
      setInteracting(true);
      if (!wantsPlayback.current) void start();
    },
    [enterFullscreen, externalHud, fullscreenWindow, start],
  );

  useEffect(() => {
    const node = card.current;
    if (!node) return;
    const activate = () => {
      enterInteractive();
    };
    const outside = (event: PointerEvent) => {
      const path = event.composedPath();
      const inHudBar = path.some(
        (target) =>
          target instanceof HTMLElement &&
          target.classList.contains("canvas-file-hud__bar"),
      );
      if (
        !inHudBar &&
        !path.includes(node) &&
        !(inspector && path.includes(inspector.node))
      ) {
        setInteracting(false);
        node.querySelector("iframe")?.blur();
      }
    };
    node.addEventListener("corestudio-file-activate", activate);
    node.ownerDocument.addEventListener("pointerdown", outside, true);
    return () => {
      node.removeEventListener("corestudio-file-activate", activate);
      node.ownerDocument.removeEventListener("pointerdown", outside, true);
    };
  }, [enterInteractive, inspector]);
  const grant = async (
    permission: "network" | "wasm" | "local",
    file?: File,
  ) => {
    try {
      await permissions?.htmlPresentationAccess?.(
        projectPath,
        asset,
        { permission, enabled: true },
        file,
      );
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    }
  };
  const toggleFullscreen = useCallback(async () => {
    if (fullscreen) {
      setFullscreen(false);
      setInteracting(false);
      return;
    }
    await enterFullscreen();
  }, [enterFullscreen, fullscreen]);

  const stop = () => {
    setInteracting(false);
    requestId.current++;
    wantsPlayback.current = false;
    playback.current = "";
    setIssues([]);
    setPending(false);
    setFullscreen(false);
    setUrl("");
    setError("");
  };

  const changeViewport = (mode: PresentationViewportMode) => {
    onViewport?.(mode);
    void permissions
      ?.presentationCover?.(projectPath, asset, true)
      .catch((e) => setError(String(e)));
  };
  const capture = async (button?: HTMLButtonElement | null) => {
    button?.blur();
    if (snapshotState === "capturing") return;
    if (snapshotTimerRef.current !== null) {
      window.clearTimeout(snapshotTimerRef.current);
      snapshotTimerRef.current = null;
    }
    setSnapshotState("capturing");
    try {
      const bitmap = await permissions?.presentationSurface?.(
        projectPath,
        url,
        { type: "capture" },
      );
      if (!bitmap) throw new Error(copy.workbench.fileUnavailable);
      await onSnapshot?.(bitmap);
      setSnapshotState("saved");
      snapshotTimerRef.current = window.setTimeout(() => {
        snapshotTimerRef.current = null;
        setSnapshotState("idle");
      }, 1800);
    } catch (e) {
      setSnapshotState("idle");
      setError(String(e));
    }
  };
  const activeViewport = viewportMode(viewport);
  const runningControls = (
    <>
      {url && permissions?.presentationSurface && (
        <>
          {onSnapshot && (
            <button
              type="button"
              className="html-presentation__snapshot-btn"
              data-snapshot-state={snapshotState}
              disabled={snapshotState === "capturing"}
              onClick={(e) => void capture(e.currentTarget)}
            >
              {snapshotState === "capturing"
                ? copy.htmlPresentation.snapshotting
                : snapshotState === "saved"
                ? `✓ ${copy.htmlPresentation.snapshotted}`
                : copy.htmlPresentation.snapshot}
            </button>
          )}
          <button
            type="button"
            onClick={(e) => {
              e.currentTarget.blur();
              void permissions
                .presentationSurface!(projectPath, url, {
                  type: "popout",
                })
                .catch((err) => setError(String(err)));
            }}
          >
            {copy.htmlPresentation.popout}
          </button>
        </>
      )}
      {url && fullscreenWindow && (
        <button
          type="button"
          className="file-inspector__action--primary"
          onClick={(e) => {
            e.currentTarget.blur();
            void toggleFullscreen();
          }}
        >
          {fullscreen
            ? copy.htmlPresentation.exitFullScreen
            : copy.htmlPresentation.fullScreen}
        </button>
      )}
      {url && (
        <button
          type="button"
          onClick={(e) => {
            e.currentTarget.blur();
            void stop();
          }}
        >
          {copy.htmlPresentation.stop}
        </button>
      )}
    </>
  );
  const startControl = open && (
    <button
      type="button"
      className="html-presentation__run file-inspector__action--primary"
      disabled={pending}
      onClick={() => void run()}
    >
      <svg
        className="html-presentation__play-icon"
        viewBox="0 0 16 16"
        width="12"
        height="12"
        aria-hidden="true"
      >
        <path d="M4.2 2.8 13 8l-8.8 5.2V2.8Z" fill="currentColor" />
      </svg>
      {pending ? copy.htmlPresentation.opening : copy.htmlPresentation.run}
    </button>
  );
  const hasAdvancedTools = Boolean(
    url || permissions?.presentationSource || issues.length > 0,
  );
  const captureRef = useRef<() => void>(() => {});
  captureRef.current = () => {
    void capture();
  };
  const stopRef = useRef<() => void>(() => {});
  stopRef.current = stop;
  const toggleFullscreenRef = useRef<() => void>(() => {});
  toggleFullscreenRef.current = () => {
    void toggleFullscreen();
  };
  const popoutRef = useRef<() => void>(() => {});
  popoutRef.current = () => {
    if (!url || !permissions?.presentationSurface) return;
    void permissions
      .presentationSurface(projectPath, url, { type: "popout" })
      .catch((err) => setError(String(err)));
  };

  useEffect(() => {
    if (!elementId || hideChrome) return;
    const controller = {
      id: elementId,
      kind: "html" as const,
      name,
      running: Boolean(url),
      interacting,
      fullscreen,
      snapshotState,
      enterInteractive,
      exitInteractive: () => {
        setInteracting(false);
        card.current?.querySelector("iframe")?.blur();
      },
      toggleFullscreen: fullscreenWindow
        ? () => toggleFullscreenRef.current()
        : undefined,
      popout:
        url && permissions?.presentationSurface
          ? () => popoutRef.current()
          : undefined,
      capture:
        url && permissions?.presentationSurface && onSnapshot
          ? () => captureRef.current()
          : undefined,
      stop: url ? () => stopRef.current() : undefined,
    };
    registerCanvasCardController(elementId, controller);
    return () => unregisterCanvasCardController(elementId, controller);
  }, [
    elementId,
    hideChrome,
    name,
    url,
    interacting,
    fullscreen,
    snapshotState,
    enterInteractive,
    fullscreenWindow,
    permissions,
    onSnapshot,
  ]);

  const showInternalHud = !hideChrome && (!externalHud || fullscreen);

  return (
    <div
      className="html-presentation"
      popover="manual"
      ref={card}
      data-file-card-id={elementId}
      data-interacting={interacting}
      data-running={Boolean(url)}
      data-has-cover={Boolean(cover)}
      data-embedded={hideChrome}
      data-external-hud={externalHud}
    >
      {inspector &&
        inspector.id === elementId &&
        createPortal(
          <div className="html-presentation__inspector">
            <div className="file-inspector__actions">
              {url ? runningControls : startControl}
            </div>
            {onViewport && (
              <div className="html-presentation__inspector-group">
                <span className="html-presentation__inspector-label">
                  {copy.htmlPresentation.viewport}
                </span>
                <div
                  className="html-presentation__segmented"
                  role="group"
                  aria-label={copy.htmlPresentation.viewport}
                >
                  {(
                    Object.keys(
                      presentationViewports,
                    ) as PresentationViewportMode[]
                  ).map((key) => (
                    <button
                      key={key}
                      type="button"
                      aria-pressed={activeViewport === key}
                      onClick={() => changeViewport(key)}
                    >
                      {copy.htmlPresentation.viewports[key]}
                    </button>
                  ))}
                </div>
                {suggested && suggested !== activeViewport && (
                  <button
                    type="button"
                    className="html-presentation__suggest-btn"
                    onClick={() => changeViewport(suggested)}
                  >
                    {copy.htmlPresentation.suggested} ·{" "}
                    {copy.htmlPresentation.viewports[suggested]}
                  </button>
                )}
              </div>
            )}
            {permissions?.htmlPresentationAccess && (
              <details className="html-presentation__disclosure">
                <summary>{copy.htmlPresentation.permissions}</summary>
                <HtmlPresentationPermissions
                  images={images}
                  bridge={permissions}
                  projectPath={projectPath}
                  asset={asset}
                />
              </details>
            )}
            {hasAdvancedTools && (
              <details className="html-presentation__disclosure">
                <summary>{copy.htmlPresentation.advanced}</summary>
                <div className="html-presentation__advanced-body">
                  <div className="file-inspector__actions">
                    {url && (
                      <button
                        type="button"
                        disabled={pending}
                        onClick={() => void run()}
                      >
                        {copy.htmlPresentation.restart}
                      </button>
                    )}
                    {url && permissions?.presentationSurface && (
                      <button
                        type="button"
                        onClick={() =>
                          void permissions.presentationSurface!(
                            projectPath,
                            url,
                            {
                              type: "cover",
                            },
                          ).catch((e) => setError(String(e)))
                        }
                      >
                        {copy.htmlPresentation.refreshCover}
                      </button>
                    )}
                    {permissions?.presentationSource && (
                      <>
                        <button
                          type="button"
                          onClick={() =>
                            void permissions.presentationSource!(
                              projectPath,
                              asset,
                              "edit",
                            ).catch((e) => setError(String(e)))
                          }
                        >
                          {copy.htmlPresentation.editSource}
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            source === null
                              ? void permissions.presentationSource!(
                                  projectPath,
                                  asset,
                                  "read",
                                )
                                  .then(setSource)
                                  .catch((e) => setError(String(e)))
                              : setSource(null)
                          }
                        >
                          {copy.htmlPresentation.source}
                        </button>
                      </>
                    )}
                    {issues.length > 0 && (
                      <button
                        type="button"
                        onClick={() =>
                          void card.current?.ownerDocument.defaultView?.navigator.clipboard
                            .writeText(
                              issues
                                .map((i) =>
                                  copy.htmlPresentation.resourceIssue(
                                    i.reason,
                                    i.resource,
                                  ),
                                )
                                .join("\n"),
                            )
                            .catch((e) => setError(String(e)))
                        }
                      >
                        {copy.htmlPresentation.copyLog}
                      </button>
                    )}
                  </div>
                  {source !== null && (
                    <div className="html-presentation__source">
                      <button
                        type="button"
                        onClick={() =>
                          void card.current?.ownerDocument.defaultView?.navigator.clipboard
                            .writeText(source)
                            .catch((e) => setError(String(e)))
                        }
                      >
                        {copy.workbench.copySource}
                      </button>
                      <pre>{source.slice(0, 32768)}</pre>
                    </div>
                  )}
                </div>
              </details>
            )}
          </div>,
          inspector.node,
        )}
      {showInternalHud && (
        <div className="html-presentation__hud">
          <div className="html-presentation__hud-pill html-presentation__hud-meta">
            <span
              className="html-presentation__live-dot"
              data-live={Boolean(url)}
              aria-hidden="true"
            />
            {!url && (
              <span className="html-presentation__badge" aria-hidden="true">
                HTML
              </span>
            )}
            <strong className="html-presentation__title" title={name}>
              {name}
            </strong>
            {url && interacting && !fullscreen && (
              <span
                className="html-presentation__interact-tag"
                title={copy.htmlPresentation.interactingHint}
              >
                {copy.htmlPresentation.interactingBadge}
              </span>
            )}
          </div>
          <div className="html-presentation__hud-pill html-presentation__bar-actions">
            {permissions?.htmlPresentationAccess &&
              (!inspector || inspector.id !== elementId) && (
                <button
                  type="button"
                  aria-expanded={showPermissions}
                  onClick={() =>
                    onInspect
                      ? onInspect()
                      : setShowPermissions((value) => !value)
                  }
                >
                  {copy.htmlPresentation.permissions}
                </button>
              )}
            {url && runningControls}
          </div>
        </div>
      )}
      {showPermissions && permissions && (
        <div className="html-presentation__popover-sheet">
          <HtmlPresentationPermissions
            images={images}
            bridge={permissions}
            projectPath={projectPath}
            asset={asset}
          />
        </div>
      )}
      {error && (
        <div role="alert" className="html-presentation__error">
          {error}
        </div>
      )}
      {url ? (
        <PresentationViewport mode={activeViewport}>
          {permissions?.presentationSurface ? (
            <NativePresentationPage
              mode={activeViewport}
              project={projectPath}
              asset={asset}
              url={url}
              control={permissions.presentationSurface}
              interacting={interacting || fullscreen}
              allowCover={!issues.length}
              onError={setError}
            />
          ) : (
            <iframe
              title={name}
              src={url}
              sandbox={PRESENTATION_SANDBOX}
              tabIndex={interacting ? 0 : -1}
              referrerPolicy="no-referrer"
            />
          )}
        </PresentationViewport>
      ) : (
        <div className="html-presentation__cover">
          {cover ? (
            <img src={cover} alt={name} />
          ) : (
            <div className="html-presentation__poster-meta">
              <span className="html-presentation__badge" aria-hidden="true">
                HTML
              </span>
              <span className="html-presentation__poster-name">{name}</span>
              <span className="html-presentation__poster-hint">
                {copy.htmlPresentation.doubleClickHint}
              </span>
            </div>
          )}
          {(!externalHud || !cover) && (
            <div className="html-presentation__cover-cta">{startControl}</div>
          )}
        </div>
      )}
      {issues.length > 0 && (
        <div className="html-presentation__issues" role="status">
          {issues.map(({ reason, resource }) => (
            <div key={reason + resource} className="html-presentation__issue-row">
              <span>{copy.htmlPresentation.resourceIssue(reason, resource)}</span>
              {permissions?.htmlPresentationAccess &&
                (reason === "network" || reason === "wasm") && (
                  <button type="button" onClick={() => void grant(reason)}>
                    {copy.htmlPresentation.retryAccess[reason]}
                  </button>
                )}
              {permissions?.htmlPresentationAccess && reason === "image" && (
                <button
                  type="button"
                  onClick={() =>
                    onInspect ? onInspect() : setShowPermissions(true)
                  }
                >
                  {copy.htmlPresentation.permissions}
                </button>
              )}
              {permissions?.htmlPresentationAccess &&
                (reason === "local" || reason === "missing") && (
                  <button
                    type="button"
                    onClick={() => folderPicker.current?.click()}
                  >
                    {copy.htmlPresentation.retryAccess.local}
                  </button>
                )}
            </div>
          ))}
          <input
            type="file"
            hidden
            ref={(el) => {
              folderPicker.current = el;
              el?.setAttribute("webkitdirectory", "");
            }}
            onChange={(e) => {
              const f = e.target.files?.[0];
              e.target.value = "";
              if (f) void grant("local", f);
            }}
          />
        </div>
      )}
    </div>
  );
}
