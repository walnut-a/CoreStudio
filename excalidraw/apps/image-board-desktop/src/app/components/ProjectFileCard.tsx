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
      <h3>SVG</h3>
      {source && (
        <>
          <small>
            {formatFileSize(new TextEncoder().encode(source).length)}
          </small>
          <details>
            <summary>{copy.workbench.vectorSource}</summary>
            <pre>{source}</pre>
          </details>
          <button onClick={() => void copyText(source)}>
            {copy.workbench.copySource}
          </button>
        </>
      )}
      {error && <p role="alert">{error}</p>}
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
    <>
      {markdown && editable && (
        <button disabled={source === null || editing} onClick={edit}>
          {copy.workbench.editMarkdown}
        </button>
      )}
      {markdown && (
        <button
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
          <button onClick={() => void act("open")}>
            {copy.workbench.openFile}
          </button>
          <button onClick={() => void act("reveal")}>
            {copy.workbench.revealFile}
          </button>
        </>
      )}
    </>
  );
  return (
    <article
      data-file-card-id={id}
      className="project-file-card"
      ref={root}
      onDoubleClick={markdown ? edit : () => void act("open")}
    >
      <header>
        <span>
          {markdown
            ? "MD"
            : name.includes(".")
            ? name.split(".").pop()?.toUpperCase()
            : copy.workbench.attachment}
        </span>
        <strong title={name}>{name}</strong>
      </header>
      {markdown ? (
        editing ? (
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
            <div>
              <button disabled={saving} onClick={() => setDraft(null)}>
                {copy.generateDialog.cancel}
              </button>
              <button disabled={saving} onClick={() => void save()}>
                {copy.workbench.saveNote}
              </button>
            </div>
          </div>
        ) : (
          <div
            className="project-file-card__markdown"
            dangerouslySetInnerHTML={{ __html: html }}
          />
        )
      ) : (
        <footer>
          {size !== undefined && <small>{formatFileSize(size)}</small>}
          {bridge.accessDocument && (
            <button onClick={() => void act("open")}>
              {copy.workbench.openFile}
            </button>
          )}
        </footer>
      )}
      {error && <p role="alert">{error}</p>}
      {inspector?.id === id &&
        createPortal(
          <>
            {markdown && source !== null && (
              <small>
                {copy.workbench.noteLength(
                  Array.from(source.replace(/\s/g, "")).length,
                )}
              </small>
            )}
            {asset && <code>{"assets/" + asset}</code>}
            {controls}
          </>,
          inspector.node,
        )}
    </article>
  );
}
