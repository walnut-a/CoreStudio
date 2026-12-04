import { createPortal } from "react-dom";
import { createContext, useContext, useEffect, useRef, useState } from "react";
import type { DesktopBridgeApi } from "../../shared/desktopBridgeTypes";
import { PRESENTATION_EXIT_MESSAGE } from "../../shared/htmlPresentation";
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
}: {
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

  const run = async () => {
    if (!open || pending) return;
    const id = ++requestId.current;
    setError("");
    setPending(true);
    try {
      const nextUrl = await open({ projectPath, asset });
      if (id === requestId.current) setUrl(nextUrl);
    } catch (err) {
      if (id === requestId.current)
        setError(err instanceof Error ? err.message : String(err));
    } finally {
      if (id === requestId.current) setPending(false);
    }
  };
  const toggleFullscreen = async () => {
    const node = card.current;
    if (!node || !fullscreenWindow) return;
    if (fullscreen) {
      setFullscreen(false);
      return;
    }
    try {
      node.showPopover();
      setFullscreen(true);
      await fullscreenWindow(true);
    } catch (err) {
      setFullscreen(false);
      setError(err instanceof Error ? err.message : String(err));
    }
  };

  const stop = () => {
    requestId.current++;
    setPending(false);
    setFullscreen(false);
    setUrl("");
    setError("");
  };

  const runningControls = (
    <>
      {url && fullscreenWindow && (
        <button
          type="button"
          className="file-inspector__action--primary"
          onClick={() => void toggleFullscreen()}
        >
          {fullscreen
            ? copy.htmlPresentation.exitFullScreen
            : copy.htmlPresentation.fullScreen}
        </button>
      )}
      {url && (
        <button type="button" onClick={() => void stop()}>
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
  return (
    <div className="html-presentation" popover="manual" ref={card}>
      {inspector &&
        inspector.id === elementId &&
        createPortal(
          <div className="file-inspector__actions">
            {url ? (
              <>
                {runningControls}
                <button
                  type="button"
                  disabled={pending}
                  onClick={() => void run()}
                >
                  {copy.htmlPresentation.restart}
                </button>
              </>
            ) : (
              startControl
            )}
          </div>,
          inspector.node,
        )}
      <div className="html-presentation__bar">
        <span className="html-presentation__badge" aria-hidden="true">
          HTML
        </span>
        <strong className="html-presentation__title" title={name}>
          {name}
        </strong>
        {url && <div className="html-presentation__bar-actions">{runningControls}</div>}
      </div>
      {error && (
        <div role="alert" className="html-presentation__error">
          {error}
        </div>
      )}
      {url ? (
        <iframe
          title={name}
          src={url}
          sandbox="allow-scripts"
          referrerPolicy="no-referrer"
        />
      ) : (
        <div className="html-presentation__cover">
          {startControl}
        </div>
      )}
    </div>
  );
}
