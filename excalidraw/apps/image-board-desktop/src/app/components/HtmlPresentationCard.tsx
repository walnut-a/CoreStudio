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
  PRESENTATION_SANDBOX,
  type PresentationBitmap,
  type PresentationEvent,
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
import { copy } from "../copy";
import { sourceIdFromAsset } from "../../shared/linkedDirectories";
import "./HtmlPresentationCard.css";

export const PresentationInspectorHost = createContext<{
  id: string;
  node: HTMLElement;
} | null>(null);

export interface HtmlStageControls {
  snapshotState: "idle" | "capturing" | "saved";
  capture?: () => void;
  popout?: () => void;
}

export function HtmlPresentationCard({
  elementId,
  asset,
  name,
  projectPath,
  open,
  permissions,
  viewport = "auto",
  onViewport,
  images,
  onSnapshot,
  onOpenFullscreen,
  onStageControls,
  onPlaybackReady,
  onSourceChanged,
  onExit,
  onNavigate,
  onInspect,
  autoRun = false,
  hideChrome = false,
  externalHud = false,
}: {
  onSnapshot?: (bitmap: PresentationBitmap) => Promise<void>;
  onOpenFullscreen?: () => void;
  onStageControls?: (controls: HtmlStageControls | null) => void;
  onPlaybackReady?: () => void;
  onSourceChanged?: () => void;
  onExit?: (exitTo?: "popout") => void;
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
  open?: DesktopBridgeApi["openHtmlPresentation"];
}) {
  const inspector = useContext(PresentationInspectorHost);
  const card = useRef<HTMLDivElement>(null);
  const [url, setUrl] = useState("");
  const requestId = useRef(0);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");
  const [showPermissions, setShowPermissions] = useState(false);
  const [issues, setIssues] = useState<
    Extract<PresentationEvent, { type: "resource" }>[]
  >([]);
  const folderPicker = useRef<HTMLInputElement>(null);
  const [bundled, setBundled] = useState(false);
  const localBlocked = issues.some((issue) => issue.reason === "local");
  useEffect(() => {
    if (!localBlocked || sourceIdFromAsset(asset)) return;
    let current = true;
    void permissions?.htmlPresentationAccess?.(projectPath, asset).then(
      (access) => {
        if (current) setBundled(access.bundled);
      },
      () => {
        if (current) setBundled(false);
      },
    );
    return () => {
      current = false;
    };
  }, [localBlocked, permissions, projectPath, asset]);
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
    setBundled(false);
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

  // Independent floating window: either promotes a running fullscreen surface
  // (and closes fullscreen cleanly) or opens directly from a canvas card.
  const openPopout = useCallback(async () => {
    if (!permissions?.presentationSurface) return;
    setError("");
    try {
      if (url) {
        await permissions.presentationSurface(projectPath, url, {
          type: "popout",
          asset,
          title: name,
        });
        onExit?.("popout");
        return;
      }
      if (!open) return;
      const nextUrl = await open({ projectPath, asset });
      await permissions.presentationSurface(projectPath, nextUrl, {
        type: "popout",
        asset,
        title: name,
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  }, [permissions, projectPath, asset, name, url, open, onExit]);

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
        if (event.type === "ready") {
          if (event.url === playback.current) onPlaybackReady?.();
          return;
        }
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
            onExit?.();
          }
          return;
        }
        if (event.type === "changed" || event.type === "access") {
          if (event.asset !== asset) return;
          setSource(null);
          // A live presentation keeps its revision until the viewer refreshes it.
          // An explicit permission change must still take effect immediately.
          if (event.type === "changed" && onSourceChanged) {
            onSourceChanged();
            return;
          }
          if (!wantsPlayback.current || !open) return;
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
    [
      permissions,
      asset,
      open,
      start,
      onExit,
      onNavigate,
      onSourceChanged,
      onPlaybackReady,
    ],
  );

  // Fullscreen stage (inside PresentationDeck) runs automatically on mount.
  useEffect(() => {
    if (autoRun && !wantsPlayback.current) {
      void start();
    }
  }, [autoRun, start]);

  // Double-clicking a canvas HTML card opens the unified fullscreen layer.
  useEffect(() => {
    const node = card.current;
    if (!node || autoRun) return;
    const activate = () => {
      onOpenFullscreen?.();
    };
    node.addEventListener("corestudio-file-activate", activate);
    return () => {
      node.removeEventListener("corestudio-file-activate", activate);
    };
  }, [autoRun, onOpenFullscreen]);

  const grant = async (
    permission: "local" | "network" | "wasm",
    file?: File,
  ) => {
    setError("");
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

  const changeViewport = (mode: PresentationViewportMode) => {
    onViewport?.(mode);
    void permissions
      ?.presentationCover?.(projectPath, asset, true)
      .catch((e) => setError(String(e)));
  };

  const onSnapshotRef = useRef(onSnapshot);
  onSnapshotRef.current = onSnapshot;
  const onStageControlsRef = useRef(onStageControls);
  onStageControlsRef.current = onStageControls;

  const capture = useCallback(async () => {
    if (!url || !permissions?.presentationSurface || !onSnapshotRef.current)
      return;
    if (snapshotState === "capturing") return;
    if (snapshotTimerRef.current !== null) {
      window.clearTimeout(snapshotTimerRef.current);
      snapshotTimerRef.current = null;
    }
    setSnapshotState("capturing");
    try {
      const bitmap = await permissions.presentationSurface(projectPath, url, {
        type: "capture",
      });
      if (!bitmap) throw new Error(copy.workbench.fileUnavailable);
      await onSnapshotRef.current(bitmap);
      setSnapshotState("saved");
      snapshotTimerRef.current = window.setTimeout(() => {
        snapshotTimerRef.current = null;
        setSnapshotState("idle");
      }, 1800);
    } catch (e) {
      setSnapshotState("idle");
      setError(e instanceof Error ? e.message : String(e));
    }
  }, [url, permissions, projectPath, snapshotState]);

  const captureRef = useRef<() => void>(() => {});
  captureRef.current = () => {
    void capture();
  };
  const popoutRef = useRef<() => void>(() => {});
  popoutRef.current = () => {
    void openPopout();
  };
  const openFullscreenRef = useRef<() => void>(() => {});
  openFullscreenRef.current = () => {
    onOpenFullscreen?.();
  };

  const hasStageControls = Boolean(onStageControls);
  const hasSurface = Boolean(permissions?.presentationSurface);
  const hasSnapshot = Boolean(onSnapshot);

  // Expose live snapshot & popout controls to PresentationDeck's bottom dock.
  useEffect(() => {
    if (!hasStageControls) return;
    if (!url) {
      onStageControlsRef.current?.(null);
      return;
    }
    onStageControlsRef.current?.({
      snapshotState,
      capture:
        hasSurface && hasSnapshot ? () => captureRef.current() : undefined,
      popout: hasSurface ? () => popoutRef.current() : undefined,
    });
  }, [hasStageControls, url, snapshotState, hasSurface, hasSnapshot]);

  useEffect(
    () => () => {
      onStageControlsRef.current?.(null);
    },
    [],
  );

  // Register lightweight canvas HUD actions (never mounts a canvas WebContentsView).
  useEffect(() => {
    if (!elementId || hideChrome || autoRun) return;
    const controller = {
      id: elementId,
      kind: "html" as const,
      name,
      running: false,
      interacting: false,
      fullscreen: false,
      enterInteractive: () => openFullscreenRef.current(),
      exitInteractive: () => {},
      openQuickLook: onOpenFullscreen
        ? () => openFullscreenRef.current()
        : undefined,
      popout:
        open && permissions?.presentationSurface
          ? () => popoutRef.current()
          : undefined,
    };
    registerCanvasCardController(elementId, controller);
    return () => unregisterCanvasCardController(elementId, controller);
  }, [elementId, hideChrome, autoRun, name, onOpenFullscreen, open, permissions]);

  const activeViewport = viewportMode(viewport);
  const hasAdvancedTools = Boolean(
    permissions?.presentationSource ||
      permissions?.presentationCover ||
      issues.length > 0,
  );
  const showInternalHud = !hideChrome && !externalHud && !autoRun;

  return (
    <div
      className="html-presentation"
      ref={card}
      data-file-card-id={elementId}
      data-interacting={autoRun}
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
              {onOpenFullscreen && (
                <button
                  type="button"
                  className="html-presentation__run file-inspector__action--primary"
                  onClick={() => onOpenFullscreen()}
                >
                  {copy.htmlPresentation.enterInteract}
                </button>
              )}
              {open && permissions?.presentationSurface && (
                <button type="button" onClick={() => void openPopout()}>
                  {copy.htmlPresentation.popout}
                </button>
              )}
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
                    {permissions?.presentationCover && (
                      <button
                        type="button"
                        onClick={() =>
                          void permissions
                            .presentationCover!(projectPath, asset, true)
                            .catch((e) => setError(String(e)))
                        }
                      >
                        {copy.htmlPresentation.refreshCover}
                      </button>
                    )}
                    {permissions?.presentationSource && (
                      <>
                        {!sourceIdFromAsset(asset) && (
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
                        )}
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
            <span className="html-presentation__badge" aria-hidden="true">
              HTML
            </span>
            <strong className="html-presentation__title" title={name}>
              {name}
            </strong>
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
          </div>
        </div>
      )}
      {showPermissions && permissions && (
        <div className="html-presentation__popover-sheet">
          {autoRun && (
            <button type="button" onClick={() => setShowPermissions(false)}>
              {copy.htmlPresentation.deck.close}
            </button>
          )}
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
      {autoRun && url ? (
        <PresentationViewport mode={activeViewport}>
          {permissions?.presentationSurface ? (
            <NativePresentationPage
              mode={activeViewport}
              project={projectPath}
              asset={asset}
              url={url}
              control={permissions.presentationSurface}
              interacting={!showPermissions}
              allowCover={!issues.length}
              onError={setError}
            />
          ) : (
            <iframe
              title={name}
              src={url}
              onLoad={onPlaybackReady}
              sandbox={PRESENTATION_SANDBOX}
              tabIndex={0}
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
                {pending
                  ? copy.htmlPresentation.opening
                  : open
                  ? copy.htmlPresentation.doubleClickHint
                  : copy.htmlPresentation.desktopPlaybackHint}
              </span>
            </div>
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
                (reason === "local" || reason === "missing") &&
                (reason === "local" && bundled ? (
                  <button type="button" onClick={() => void grant("local")}>
                    {copy.htmlPresentation.retryAccess.bundled}
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={() => folderPicker.current?.click()}
                  >
                    {copy.htmlPresentation.retryAccess.local}
                  </button>
                ))}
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
