import React, { useEffect, useLayoutEffect, useRef, useState } from "react";
import type { LibraryAsset } from "../../kernel/workspaceLibrary";
import type { useWorkspace } from "../client/useWorkspace";
import { browseNextIcon, browsePreviousIcon, closeIcon, fileIcon } from "../ui/CoreStudioIcons";
import { DesktopButton } from "../ui/DesktopButton";
import { PresentationFrame } from "./PresentationFrame";

type State = ReturnType<typeof useWorkspace>;
const message = (e: unknown) => (e instanceof Error ? e.message : String(e));

function PreviewAsset({ ws, item, close }: { ws: State; item: LibraryAsset; close: () => void }) {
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
  if (error) return <span>{error}</span>;
  if (item.kind === "image") return src ? <img src={src} alt={item.name} draggable={false} /> : null;
  if (item.kind === "html")
    return (
      <PresentationFrame
        client={client}
        projectId={projectId}
        asset={item.id}
        title={item.name}
        className="cs-frame"
        onExit={close}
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
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const choices = cursor.items.filter((item) => item.id !== left.id);
  const at = choices.findIndex((item) => item.id === cursor.item.id);
  const close = () => onClose(cursor.item.id, cursor.page);
  useLayoutEffect(() => {
    const el = ref.current!;
    el.showModal();
    return () => el.close();
  }, []);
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
      const item = await client.workspace<LibraryAsset>({
        workspaceId,
        action: "asset",
        assetId: destination.id,
      });
      setCursor({ ...next, item });
    } catch (e) {
      setError(message(e));
    } finally {
      setLoading(false);
    }
  };
  return (
    <dialog
      ref={ref}
      className="dialog-card cs-manager"
      aria-label="并排比较"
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
        <h2>并排比较</h2>
        <DesktopButton size="small" className="dialog-card__close" onClick={close} aria-label="关闭">
          {closeIcon}
        </DesktopButton>
      </header>
      <div className="cs-compare">
        {[left, cursor.item].map((item, i) => (
          <section key={i} aria-label={i ? "对比素材" : "基准素材"}>
            <div className="cs-compare-heading">
              <span className="v2-mat-row__title" title={item.name}>
                {fileIcon}
                {item.name}
              </span>
              {i === 1 && (
                <div className="cs-pager">
                  <button
                    type="button"
                    title="上一份对比素材"
                    aria-label="上一份对比素材"
                    disabled={loading || !canMove(-1)}
                    onClick={() => void move(-1)}
                  >
                    {browsePreviousIcon}
                  </button>
                  <button
                    type="button"
                    title="下一份对比素材"
                    aria-label="下一份对比素材"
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
            <PreviewAsset key={item.id} ws={ws} item={item} close={close} />
          </section>
        ))}
      </div>
    </dialog>
  );
}
