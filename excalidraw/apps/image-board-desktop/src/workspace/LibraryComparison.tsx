import React, { useEffect, useLayoutEffect, useRef, useState } from "react";
import type { LibraryAsset } from "../../kernel/workspaceLibrary";
import type { useWorkspace } from "../client/useWorkspace";
import { browseNextIcon, browsePreviousIcon, closeIcon, fileIcon } from "../ui/CoreStudioIcons";
import { copy } from "../ui/copy";
import { DesktopButton } from "../ui/DesktopButton";
import { PresentationFrame } from "./PresentationFrame";

type State = ReturnType<typeof useWorkspace>;
const message = (e: unknown) => (e instanceof Error ? e.message : String(e));

function PreviewAsset({ ws, item, close, onSettled }: {
  ws: State;
  item: LibraryAsset;
  close?: () => void;
  onSettled?: () => void;
}) {
  const client = ws.client!,
    projectId = ws.snapshot!.projectId;
  const [src, setSrc] = useState("");
  const [error, setError] = useState("");
  useEffect(() => {
    if (item.kind !== "image") return;
    let url: string | undefined;
    const controller = new AbortController();
    void client.fetchAssetBlob(projectId, item.id, "preview", controller.signal).then(
      ({ blob }) => {
        if (controller.signal.aborted) return;
        url = URL.createObjectURL(blob);
        setSrc(url);
      },
      (e) => {
        if (!controller.signal.aborted) setError(message(e));
      },
    );
    return () => {
      controller.abort();
      if (url) URL.revokeObjectURL(url);
    };
  }, [client, projectId, item.id, item.kind]);
  useLayoutEffect(() => {
    if (error) onSettled?.();
  }, [error, onSettled]);
  if (error) return <span>{error}</span>;
  if (item.kind === "image") return src ? <img src={src} alt={item.name} draggable={false}
    decoding="sync" onLoad={onSettled} onError={() => setError(copy.browse.loadFailed)} /> : null;
  if (item.kind === "html")
    return (
      <PresentationFrame
        client={client}
        projectId={projectId}
        asset={item.id}
        title={item.name}
        className="cs-frame"
        onExit={close}
        onSettled={onSettled}
      />
    );
  return <pre>{item.text}</pre>;
}

interface Props {
  ws: State;
  left: LibraryAsset;
  right: LibraryAsset;
  items: LibraryAsset[];
  page: number;
  more: boolean;
  query: string;
  favorite: boolean;
  onClose: (rightId: string, page: number) => void;
}

// Keep the reference mounted, including its live HTML state. Only fetch a
// neighbouring page of results when the user crosses a page boundary.
export function LibraryComparison({ ws, left, right, items, page, more, query, favorite, onClose }: Props) {
  const ref = useRef<HTMLDialogElement>(null);
  const [cursor, setCursor] = useState({ item: right, items, page, more });
  const [visible, setVisible] = useState({ item: right, page });
  const [settledId, setSettledId] = useState<string>();
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const pending = cursor.item.id !== visible.item.id;
  const choices = cursor.items.filter((item) => item.id !== left.id);
  const at = choices.findIndex((item) => item.id === cursor.item.id);
  const close = () => onClose(visible.item.id, visible.page);
  useLayoutEffect(() => {
    const el = ref.current!;
    el.showModal();
    return () => el.close();
  }, []);
  // Loading an isolated iframe can finish before its first paint. Keep the
  // current page live for a paint cycle and cancel the swap on further input.
  useLayoutEffect(() => {
    if (loading || !pending || settledId !== cursor.item.id) return;
    const view = ref.current!.ownerDocument.defaultView!;
    let frame = view.requestAnimationFrame(() => {
      frame = view.requestAnimationFrame(() => setVisible({ item: cursor.item, page: cursor.page }));
    });
    return () => view.cancelAnimationFrame(frame);
  }, [loading, pending, settledId, cursor.item, cursor.page]);
  const canMove = (step: number) =>
    step > 0 ? at + 1 < choices.length || cursor.more : at > 0 || cursor.page > 0;
  const move = async (step: number) => {
    if (loading || !canMove(step)) return;
    setLoading(true);
    setError("");
    const client = ws.client!;
    const workspaceId = ws.snapshot!.meta.workspaceId;
    let next = cursor;
    let destination = choices[at + step];
    try {
      if (!destination) {
        const page = cursor.page + step;
        const rows = await client.workspace<LibraryAsset[]>({
          workspaceId,
          action: "assets",
          page,
          favorite,
          query,
          value: false,
        });
        next = { ...cursor, page, items: rows.slice(0, 48), more: rows.length > 48 };
        const remaining = next.items.filter((item) => item.id !== left.id);
        destination = step > 0 ? remaining[0] : remaining[remaining.length - 1];
        if (!destination) {
          if (step > 0) setCursor({ ...cursor, more: false });
          return;
        }
      }
      if (!ref.current?.open) return;
      const item = destination.id === visible.item.id
        ? visible.item
        : await client.workspace<LibraryAsset>({ workspaceId, action: "asset", assetId: destination.id });
      setCursor({ ...next, item });
      setSettledId(undefined);
      if ((item.kind !== "html" && item.kind !== "image") || item.id === visible.item.id) setVisible({ item, page: next.page });
    } catch (e) {
      setError(message(e));
    } finally {
      setLoading(false);
    }
  };
  // Keep the keyed node in the same parent when it becomes visible so the
  // browser does not navigate the iframe a second time.
  const preview = (item: LibraryAsset, staged = false) => (
    <div className="cs-compare-preview" key={item.id} inert={staged} aria-hidden={staged || undefined}>
      <PreviewAsset
        ws={ws}
        item={item}
        close={staged ? undefined : close}
        onSettled={staged ? () => setSettledId(item.id) : undefined}
      />
    </div>
  );
  return (
    <dialog
      ref={ref}
      className="dialog-card cs-manager"
      aria-label={copy.assetLibrary.compare}
      onCancel={(e) => {
        e.preventDefault();
        close();
      }}
      onKeyDown={(e) => {
        e.stopPropagation();
        if (
          !e.defaultPrevented &&
          !e.altKey &&
          !e.metaKey &&
          !e.ctrlKey &&
          !e.shiftKey &&
          (e.key === "ArrowLeft" || e.key === "ArrowRight")
        ) {
          e.preventDefault();
          void move(e.key === "ArrowLeft" ? -1 : 1);
        }
      }}
    >
      <header className="dialog-card__header">
        <h2>{copy.assetLibrary.compare}</h2>
        <DesktopButton size="small" className="dialog-card__close" onClick={close} aria-label={copy.applicationSettings.close}>
          {closeIcon}
        </DesktopButton>
      </header>
      <div className="cs-compare">
        {[left, visible.item].map((item, i) => (
          <section key={i} aria-label={i ? copy.assetLibrary.comparedAsset : copy.assetLibrary.firstAsset}>
            <div className="cs-compare-heading">
              <span className="v2-mat-row__title" title={item.name}>
                {fileIcon}
                {item.name}
              </span>
              {i === 1 && (
                <div className="cs-pager">
                  <button
                    type="button"
                    title={copy.assetLibrary.previousAsset}
                    aria-label={copy.assetLibrary.previousAsset}
                    disabled={loading || !canMove(-1)}
                    onClick={() => void move(-1)}
                  >
                    {browsePreviousIcon}
                  </button>
                  <button
                    type="button"
                    title={copy.assetLibrary.nextAsset}
                    aria-label={copy.assetLibrary.nextAsset}
                    disabled={loading || !canMove(1)}
                    onClick={() => void move(1)}
                  >
                    {browseNextIcon}
                  </button>
                </div>
              )}
            </div>
            {i === 1 && error && (
              <span className="cs-library-error" role="status">
                {error}
              </span>
            )}
            <div className="cs-compare-stage" aria-busy={i === 1 && (loading || pending)}>
              {preview(item)}
              {i === 1 && pending && preview(cursor.item, true)}
            </div>
          </section>
        ))}
      </div>
    </dialog>
  );
}
