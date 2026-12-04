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
import { isMarkdownName } from "../../shared/projectDocumentAsset";
import { copy, formatFileSize } from "../copy";
import { PresentationInspectorHost } from "./HtmlPresentationCard";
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
function renderMarkdown(source: string) {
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
  onSave,
}: {
  id: string;
  project: string;
  asset?: string;
  name: string;
  size?: number;
  inline?: string;
  bridge: DesktopBridgeApi;
  editable: boolean;
  onSaveInline: (before: string, source: string) => void;
  onSave: () => void;
}) {
  const inspector = useContext(PresentationInspectorHost);
  const root = useRef<HTMLElement>(null);
  const markdown = inline !== undefined || isMarkdownName(name);
  const [source, setSource] = useState<string | null>(inline ?? null),
    [draft, setDraft] = useState<string | null>(null),
    [error, setError] = useState(""),
    [saving, setSaving] = useState(false);
  const initial = useRef("");
  const refresh = useCallback(
    async () =>
      inline !== undefined
        ? inline
        : await bridge.accessDocument!(project, asset!, "read"),
    [inline, bridge, asset, project],
  );
  const editing = draft !== null;
  const readable = inline !== undefined || Boolean(bridge.accessDocument);
  useEffect(() => {
    if (!markdown || !readable || editing) return;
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
    win?.addEventListener("focus", update);
    win?.addEventListener("corestudio-markdown-saved", update);
    return () => {
      active = false;
      win?.removeEventListener("focus", update);
      win?.removeEventListener("corestudio-markdown-saved", update);
    };
  }, [markdown, readable, refresh, editing, asset]);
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
  useEffect(() => {
    const card = root.current;
    const activate = () => {
      if (markdown) edit();
      else void act("open");
    };
    card?.addEventListener("corestudio-file-activate", activate);
    return () =>
      card?.removeEventListener("corestudio-file-activate", activate);
  });
  const controls = (
    <div className="file-inspector__actions">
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
      {markdown && (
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
      {asset && bridge.accessDocument && (
        <>
          <button
            type="button"
            className={!markdown ? "file-inspector__action--primary" : undefined}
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
      data-kind={markdown ? "markdown" : "attachment"}
      ref={root}
      onDoubleClick={markdown ? edit : () => void act("open")}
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
            {asset && (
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
