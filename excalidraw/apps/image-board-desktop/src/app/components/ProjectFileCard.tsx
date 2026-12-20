import {
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { createPortal } from "react-dom";
import DOMPurify from "dompurify";
import { Marked } from "marked";
import type { DesktopBridgeApi } from "../../shared/desktopBridgeTypes";
import type { PresentationBitmap } from "../../shared/htmlPresentation";
import {
  previewKindForFile,
  type CanvasFilePreviewKind,
} from "../../shared/projectDocumentAsset";
import { copy, formatFileSize } from "../copy";
import { sourceIdFromAsset } from "../../shared/linkedDirectories";
import { PresentationInspectorHost } from "./HtmlPresentationCard";
import {
  registerCanvasCardController,
  unregisterCanvasCardController,
} from "./canvasFileCardRegistry";
import type { ReadPaletteOriginal } from "./ImagePalette";
import "./ProjectFileCard.css";

const escapeText = (value: string) =>
  value.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
const markdownParser = new Marked({
  renderer: {
    html: ({ text }) => escapeText(text),
    image: ({ text }) => escapeText(text),
  },
});
export function renderMarkdown(source: string) {
  return DOMPurify.sanitize(markdownParser.parse(source, { async: false }), {
    ALLOWED_TAGS: [
      "p",
      "br",
      "hr",
      "blockquote",
      "ul",
      "ol",
      "li",
      "strong",
      "del",
      "em",
      "code",
      "pre",
      "h1",
      "h2",
      "h3",
      "h4",
      "h5",
      "h6",
      "table",
      "thead",
      "tbody",
      "tr",
      "td",
      "th",
    ],
    ALLOWED_ATTR: ["start"],
  });
}

export function SvgSource({
  fileId,
  readOriginal,
  copyText,
}: {
  fileId: string;
  readOriginal: ReadPaletteOriginal;
  copyText: (text: string) => Promise<boolean>;
}) {
  const [source, setSource] = useState(""),
    [error, setError] = useState("");
  useEffect(() => {
    let active = true;
    setSource("");
    setError("");
    readOriginal(fileId)
      .then((data) => {
        if (!data) throw new Error(copy.workbench.fileUnavailable);
        const text = new TextDecoder().decode(
          Uint8Array.from(atob(data.dataBase64), (c) => c.charCodeAt(0)),
        );
        if (active) setSource(text);
      })
      .catch((e) => {
        if (active) setError(String(e));
      });
    return () => {
      active = false;
    };
  }, [fileId, readOriginal]);
  return (
    <section className="file-inspector">
      <details className="image-inspector__disclosure file-inspector__disclosure">
        <summary>{copy.workbench.vectorSource}</summary>
        {source && (
          <div className="file-inspector__disclosure-body">
            <div className="file-inspector__source-actions">
              <small>
                {formatFileSize(new TextEncoder().encode(source).length)}
              </small>
              <button type="button" onClick={() => void copyText(source)}>
                {copy.workbench.copySource}
              </button>
            </div>
            <pre>{source}</pre>
          </div>
        )}
      </details>
      {error && (
        <p className="file-inspector__error" role="alert">
          {error}
        </p>
      )}
    </section>
  );
}

export function ProjectFileCard({
  id,
  project,
  asset,
  name,
  size,
  inline,
  bridge,
  editable,
  onSaveInline,
  onPreview,
  onSave,
  onSnapshot,
  onVideoAspect,
  externalHud = false,
}: {
  id: string;
  project: string;
  asset?: string;
  name: string;
  size?: number;
  inline?: string;
  bridge: DesktopBridgeApi;
  editable: boolean;
  onPreview?: () => void;
  onSaveInline: (before: string, source: string) => void;
  onSave: () => void;
  onSnapshot?: (bitmap: PresentationBitmap) => Promise<void>;
  onVideoAspect?: (videoWidth: number, videoHeight: number) => void;
  externalHud?: boolean;
}) {
  const inspector = useContext(PresentationInspectorHost);
  const root = useRef<HTMLElement>(null);
  const videoRef = useRef<HTMLVideoElement>(null);
  const kind: CanvasFilePreviewKind =
    inline !== undefined ? "markdown" : previewKindForFile(name);
  const markdown = kind === "markdown";
  const isMedia = kind === "video" || kind === "audio" || kind === "pdf";
  const isText = kind === "text";
  const [source, setSource] = useState<string | null>(inline ?? null),
    [mediaUrl, setMediaUrl] = useState(""),
    [interacting, setInteracting] = useState(false),
    [snapshotState, setSnapshotState] = useState<"idle" | "capturing" | "saved">(
      "idle",
    ),
    [draft, setDraft] = useState<string | null>(null),
    [error, setError] = useState(""),
    [saving, setSaving] = useState(false);
  const snapshotTimerRef = useRef<number | null>(null);
  const initial = useRef("");
  useEffect(
    () => () => {
      if (snapshotTimerRef.current !== null) {
        window.clearTimeout(snapshotTimerRef.current);
      }
    },
    [],
  );
  const refresh = useCallback(
    async () =>
      inline !== undefined
        ? inline
        : await bridge.accessDocument!(
            project,
            asset!,
            markdown ? "read" : "read-text",
          ),
    [inline, bridge, asset, project, markdown],
  );
  const editing = draft !== null;
  const readable = inline !== undefined || Boolean(bridge.accessDocument);
  useEffect(() => {
    if ((!markdown && !isText) || !readable || editing) return;
    let active = true,
      version = 0;
    const update = (event?: Event) => {
      if (
        event?.type === "corestudio-markdown-saved" &&
        (event as CustomEvent).detail !== asset
      )
        return;
      const request = ++version;
      refresh()
        .then((text) => {
          if (active && request === version) {
            setSource(text);
            setError("");
          }
        })
        .catch((err) => {
          if (active) setError(String(err));
        });
    };
    const win = root.current?.ownerDocument.defaultView;
    update();
    if (markdown) {
      win?.addEventListener("focus", update);
      win?.addEventListener("corestudio-markdown-saved", update);
    }
    return () => {
      active = false;
      if (markdown) {
        win?.removeEventListener("focus", update);
        win?.removeEventListener("corestudio-markdown-saved", update);
      }
    };
  }, [markdown, isText, readable, refresh, editing, asset]);

  useEffect(() => {
    if (!isMedia || !asset || !bridge.accessDocument) return;
    let active = true;
    setMediaUrl("");
    void bridge
      .accessDocument(project, asset, "url")
      .then((url) => {
        if (active) {
          setMediaUrl(url);
          setError("");
        }
      })
      .catch((err) => {
        if (active) setError(String(err));
      });
    return () => {
      active = false;
    };
  }, [isMedia, asset, bridge, project]);

  useEffect(() => {
    if (!interacting) return;
    const node = root.current;
    if (!node) return;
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
      }
    };
    const keydown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        setInteracting(false);
      }
    };
    node.ownerDocument.addEventListener("pointerdown", outside, true);
    node.ownerDocument.addEventListener("keydown", keydown, true);
    return () => {
      node.ownerDocument.removeEventListener("pointerdown", outside, true);
      node.ownerDocument.removeEventListener("keydown", keydown, true);
    };
  }, [interacting, inspector]);

  const captureVideoFrame = useCallback(
    async (button?: HTMLButtonElement | null) => {
      button?.blur();
      const video = videoRef.current;
      if (!video || !onSnapshot || snapshotState === "capturing") return;
      const width = video.videoWidth;
      const height = video.videoHeight;
      if (!width || !height) {
        setError(copy.workbench.fileUnavailable);
        return;
      }
      if (snapshotTimerRef.current !== null) {
        window.clearTimeout(snapshotTimerRef.current);
        snapshotTimerRef.current = null;
      }
      setSnapshotState("capturing");
      try {
        const canvas = video.ownerDocument.createElement("canvas");
        canvas.width = width;
        canvas.height = height;
        const ctx = canvas.getContext("2d");
        if (!ctx) throw new Error(copy.workbench.fileUnavailable);
        ctx.drawImage(video, 0, 0, width, height);
        const dataUrl = canvas.toDataURL("image/png");
        await onSnapshot({ dataUrl, width, height });
        setError("");
        setSnapshotState("saved");
        snapshotTimerRef.current = window.setTimeout(() => {
          snapshotTimerRef.current = null;
          setSnapshotState("idle");
        }, 1800);
      } catch (e) {
        setSnapshotState("idle");
        setError(String(e));
      }
    },
    [onSnapshot, snapshotState],
  );

  const html = useMemo(
    () => (markdown && source !== null ? renderMarkdown(source) : ""),
    [markdown, source],
  );
  const edit = () => {
    if (editable && source !== null && !editing) {
      initial.current = source;
      setDraft(source);
      setError("");
    }
  };
  const save = async () => {
    if (draft === null || saving) return;
    setSaving(true);
    try {
      if (inline !== undefined) onSaveInline(initial.current, draft);
      else await bridge.saveMarkdown!(project, asset!, initial.current, draft);
      setSource(draft);
      setDraft(null);
      setError("");
      onSave();
      const win = root.current?.ownerDocument.defaultView;
      if (win && asset)
        win.dispatchEvent(
          new win.CustomEvent("corestudio-markdown-saved", { detail: asset }),
        );
    } catch (e) {
      setError(String(e));
    } finally {
      setSaving(false);
    }
  };
  const act = async (action: "open" | "reveal") => {
    if (!asset || !bridge.accessDocument) return;
    try {
      await bridge.accessDocument(project, asset!, action);
      setError("");
    } catch (e) {
      setError(String(e));
    }
  };
  const activateMedia = (preferPreview = true) => {
    if (preferPreview && onPreview && kind !== "attachment") {
      onPreview();
      return;
    }
    if (kind === "video") {
      setInteracting(true);
      const video = videoRef.current;
      if (video && video.paused) void video.play().catch(() => {});
      return;
    }
    if (kind === "pdf") {
      setInteracting(true);
      return;
    }
    if (markdown) edit();
    else void act("open");
  };
  const activateMediaRef = useRef(activateMedia);
  activateMediaRef.current = activateMedia;
  const captureVideoRef = useRef<() => void>(() => {});
  captureVideoRef.current = () => {
    void captureVideoFrame();
  };

  useEffect(() => {
    const controller = {
      id,
      kind,
      name,
      running: kind === "video" || kind === "pdf" || kind === "audio",
      interacting: interacting || editing,
      fullscreen: false,
      snapshotState,
      enterInteractive: (preferPreview = false) =>
        activateMediaRef.current(preferPreview),
      exitInteractive: () => {
        setInteracting(false);
        if (videoRef.current && !videoRef.current.paused) {
          videoRef.current.pause();
        }
      },
      capture:
        kind === "video" && onSnapshot && mediaUrl
          ? () => captureVideoRef.current()
          : undefined,
    };
    registerCanvasCardController(id, controller);
    return () => unregisterCanvasCardController(id, controller);
  }, [id, kind, name, interacting, editing, snapshotState, onSnapshot, mediaUrl]);

  useEffect(() => {
    const card = root.current;
    const activate = () => activateMediaRef.current();
    card?.addEventListener("corestudio-file-activate", activate);
    return () =>
      card?.removeEventListener("corestudio-file-activate", activate);
  }, []);
  const controls = (
    <div className="file-inspector__actions">
      {kind === "video" && (
        <>
          <button
            type="button"
            className="file-inspector__action--primary"
            onClick={() => {
              setInteracting(true);
              const video = videoRef.current;
              if (!video) return;
              if (video.paused) void video.play().catch(() => {});
              else video.pause();
            }}
          >
            {copy.htmlPresentation.run}
          </button>
          {onSnapshot && (
            <button
              type="button"
              className="html-presentation__snapshot-btn"
              data-snapshot-state={snapshotState}
              disabled={snapshotState === "capturing"}
              onClick={(e) => void captureVideoFrame(e.currentTarget)}
            >
              {snapshotState === "capturing"
                ? copy.htmlPresentation.snapshotting
                : snapshotState === "saved"
                ? `✓ ${copy.htmlPresentation.snapshotted}`
                : copy.htmlPresentation.snapshot}
            </button>
          )}
        </>
      )}
      {kind === "pdf" && (
        <button
          type="button"
          className="file-inspector__action--primary"
          onClick={() => setInteracting((v) => !v)}
        >
          {interacting
            ? copy.htmlPresentation.stop
            : copy.htmlPresentation.run}
        </button>
      )}
      {markdown && editable && (
        <button
          type="button"
          className="file-inspector__action--primary"
          disabled={source === null || editing}
          onClick={edit}
        >
          {copy.workbench.editMarkdown}
        </button>
      )}
      {(markdown || isText) && (
        <button
          type="button"
          disabled={source === null}
          onClick={() => {
            if (source !== null)
              void root.current?.ownerDocument.defaultView?.navigator.clipboard
                .writeText(source)
                .catch((e) => setError(String(e)));
          }}
        >
          {copy.workbench.copySource}
        </button>
      )}
      {asset && bridge.accessDocument && !sourceIdFromAsset(asset) && (
        <>
          <button
            type="button"
            className={
              kind === "attachment" || kind === "audio" || isText
                ? "file-inspector__action--primary"
                : undefined
            }
            onClick={() => void act("open")}
          >
            {copy.workbench.openFile}
          </button>
          <button type="button" onClick={() => void act("reveal")}>
            {copy.workbench.revealFile}
          </button>
        </>
      )}
    </div>
  );
  const badgeText = markdown
    ? "MD"
    : name.includes(".")
    ? name.split(".").pop()?.slice(0, 6).toUpperCase()
    : copy.workbench.attachment;
  return (
    <article
      data-file-card-id={id}
      className="project-file-card"
      data-kind={kind}
      data-interacting={interacting}
      data-external-hud={externalHud}
      ref={root}
      onDoubleClick={() => activateMedia()}
    >
      {markdown ? (
        <>
          <header>
            <span>{badgeText}</span>
            <strong title={name}>{name}</strong>
          </header>
          {editing ? (
            <div
              className="project-file-card__editor"
              onKeyDown={(e) => e.stopPropagation()}
              onDoubleClick={(e) => e.stopPropagation()}
            >
              <textarea
                aria-label={copy.workbench.editMarkdown}
                autoFocus
                value={draft}
                onChange={(e) => setDraft(e.target.value)}
                onKeyDown={(e) => {
                  if ((e.metaKey || e.ctrlKey) && e.key === "Enter") {
                    e.preventDefault();
                    void save();
                  }
                }}
              />
              <div className="project-file-card__editor-bar">
                <button
                  type="button"
                  disabled={saving}
                  onClick={() => setDraft(null)}
                >
                  {copy.generateDialog.cancel}
                </button>
                <button
                  type="button"
                  className="project-file-card__primary-button"
                  disabled={saving}
                  onClick={() => void save()}
                >
                  {copy.workbench.saveNote}
                </button>
              </div>
            </div>
          ) : (
            <div
              className="project-file-card__markdown"
              dangerouslySetInnerHTML={{ __html: html }}
            />
          )}
        </>
      ) : kind === "video" ? (
        <div className="project-file-card__video-wrap">
          {mediaUrl ? (
            <video
              ref={videoRef}
              src={mediaUrl}
              crossOrigin="anonymous"
              preload="metadata"
              playsInline
              controls={interacting}
              controlsList="nofullscreen"
              onLoadedMetadata={(e) => {
                const { videoWidth, videoHeight } = e.currentTarget;
                if (videoWidth > 0 && videoHeight > 0) {
                  onVideoAspect?.(videoWidth, videoHeight);
                }
              }}
            />
          ) : (
            <div className="project-file-card__media-loading">{name}</div>
          )}
          {!externalHud && (
            <div className="project-file-card__media-hud">
              <span className="project-file-card__media-pill" title={name}>
                <span className="project-file-card__media-badge">
                  {badgeText}
                </span>
                <strong>{name}</strong>
              </span>
              <div className="project-file-card__media-actions">
                {onSnapshot && mediaUrl && (
                  <button
                    type="button"
                    data-snapshot-state={snapshotState}
                    disabled={snapshotState === "capturing"}
                    onClick={(e) => {
                      e.stopPropagation();
                      void captureVideoFrame(e.currentTarget);
                    }}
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
                    e.stopPropagation();
                    setInteracting((v) => !v);
                  }}
                >
                  {interacting
                    ? copy.htmlPresentation.stop
                    : copy.htmlPresentation.run}
                </button>
              </div>
            </div>
          )}
        </div>
      ) : kind === "pdf" ? (
        <div className="project-file-card__pdf-wrap">
          {!externalHud && (
            <div className="project-file-card__pdf-bar">
              <span className="project-file-card__media-badge">{badgeText}</span>
              <strong title={name}>{name}</strong>
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  setInteracting((v) => !v);
                }}
              >
                {interacting
                  ? copy.htmlPresentation.stop
                  : copy.htmlPresentation.run}
              </button>
            </div>
          )}
          {mediaUrl ? (
            <iframe
              title={name}
              src={`${mediaUrl}#toolbar=0&view=FitH`}
              className="project-file-card__pdf-frame"
            />
          ) : (
            <div className="project-file-card__media-loading">{name}</div>
          )}
        </div>
      ) : kind === "audio" ? (
        <div className="project-file-card__audio-wrap">
          <div className="project-file-card__audio-head">
            <span
              className="project-file-card__attachment-badge"
              aria-hidden="true"
            >
              {badgeText}
            </span>
            <div className="project-file-card__attachment-meta">
              <strong
                className="project-file-card__attachment-name"
                title={name}
              >
                {name}
              </strong>
              {size !== undefined && (
                <small className="project-file-card__attachment-size">
                  {formatFileSize(size)}
                </small>
              )}
            </div>
          </div>
          {mediaUrl && (
            <audio
              className="project-file-card__audio-player"
              src={mediaUrl}
              preload="metadata"
              controls
            />
          )}
        </div>
      ) : isText ? (
        <>
          <header>
            <span>{badgeText}</span>
            <strong title={name}>{name}</strong>
          </header>
          <pre className="project-file-card__text-preview">
            {source ?? ""}
          </pre>
        </>
      ) : (
        <div className="project-file-card__attachment-body">
          <span
            className="project-file-card__attachment-badge"
            aria-hidden="true"
          >
            {badgeText}
          </span>
          <div className="project-file-card__attachment-meta">
            <strong className="project-file-card__attachment-name" title={name}>
              {name}
            </strong>
            {size !== undefined && (
              <small className="project-file-card__attachment-size">
                {formatFileSize(size)}
              </small>
            )}
          </div>
          {bridge.accessDocument && (
            <button
              type="button"
              className="project-file-card__attachment-open"
              onClick={() => void act("open")}
            >
              {copy.workbench.openFile}
            </button>
          )}
        </div>
      )}
      {error && (
        <p className="project-file-card__error" role="alert">
          {error}
        </p>
      )}
      {inspector?.id === id &&
        createPortal(
          <>
            {markdown && source !== null && (
              <small className="file-inspector__meta-line">
                {copy.workbench.noteLength(
                  Array.from(source.replace(/\s/g, "")).length,
                )}
              </small>
            )}
            {controls}
            {asset && !sourceIdFromAsset(asset) && (
              <details className="image-inspector__disclosure file-inspector__path">
                <summary>{copy.inspector.assetPath}</summary>
                <code>{"assets/" + asset}</code>
              </details>
            )}
          </>,
          inspector.node,
        )}
    </article>
  );
}
