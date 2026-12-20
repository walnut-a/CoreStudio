import {
  useRef,
  useState,
  useLayoutEffect,
  type CSSProperties,
  type MouseEvent,
  type ReactNode,
  type KeyboardEvent,
} from "react";
import type { ImageBrowseItem } from "../imageBrowseModel";
import { copy } from "../copy";
import type { Slide, OpenLinkedPreview } from "./PresentationDeck";
import { OpenAlongside, useWorkspace } from "./Workspace";
import { CanvasPlacementButton } from "./CanvasPlacementButton";
import { closeIcon, openAlongsideIcon } from "./CoreStudioIcons";

export interface BrowseCollection {
  scroll: { key: string; initialTop: number; remember: (top: number) => void };
  toolbar: ReactNode;
  empty: ReactNode;
  paneId?: string;
  slides: () => Map<string, Slide>;
  preview: OpenLinkedPreview;
  open: (id: string) => void;
  startDrag: (transfer: DataTransfer, ids: string[]) => void;
  cancelDrag: () => void;
  add: (ids: string[]) => Promise<boolean>;
  locate: (id: string) => void;
  renderPreview: (item: ImageBrowseItem) => ReactNode;
  readImage?: (id: string) => Promise<string | undefined>;
}

function isPreviewable(item: ImageBrowseItem) {
  return (
    !item.unavailable && item.kind !== "folder" && item.kind !== "attachment"
  );
}

export type GallerySequence = Map<string, Slide>;

// Keep the ordered selection separate from the preview snapshot. Sorting a
// gallery or receiving a new file cannot change a running preview.
export function useGallery(
  items: readonly ImageBrowseItem[],
  collection: BrowseCollection | undefined,
  show: (id: string, sequence: GallerySequence) => void,
) {
  const workspace = useWorkspace();
  const [chosen, setChosen] = useState(() => new Set<string>());
  const anchor = useRef<string | undefined>(undefined);
  const dragging = useRef(false);
  const selected = items.filter((item) => chosen.has(item.fileId));
  const pair = selected.length === 2 && selected.every(isPreviewable);
  const clear = () => {
    setChosen(new Set());
    anchor.current = undefined;
  };
  useLayoutEffect(() => {
    clear();
  }, [collection?.scroll.key]);
  const slides = (): GallerySequence =>
    collection?.slides() ??
    new Map(
      items.map(({ fileId, title }) => [
        fileId,
        { id: fileId, kind: "image", asset: fileId, name: title },
      ]),
    );
  const openSide = (ids: string[], sequence = slides(), zoom?: number) => {
    if (!workspace) return;
    const targets = ids.flatMap((id) => sequence.get(id)?.id ?? []);
    if (targets.length !== ids.length) return;
    workspace.dispatch({
      type: "open",
      ids: targets,
      files: Array.from(sequence.values(), (file) =>
        zoom != null && targets.includes(file.id)
          ? { ...file, imageZoom: zoom }
          : file,
      ),
      replace: ids.length === 2 ? collection?.paneId : undefined,
    });
  };
  const open = (
    item: ImageBrowseItem,
    action: "detail" | "preview" | "space",
  ) => {
    const id = item.fileId;
    const sequence = slides();
    const file = sequence.get(id);
    if (!file) {
      collection?.open(id);
      return;
    }
    if (action === "detail" && file.kind === "image") {
      show(id, sequence);
      return;
    }
    const previewPair = action === "space" && pair && chosen.has(id);
    const files = previewPair
      ? selected.flatMap((s) => sequence.get(s.fileId) ?? [])
      : Array.from(sequence.values());
    collection?.preview(files, previewPair ? files[0].id : file.id);
  };
  const click = (item: ImageBrowseItem, e: MouseEvent<HTMLElement>) => {
    e.currentTarget.focus({ preventScroll: true });
    if (dragging.current) {
      dragging.current = false;
      return;
    }
    const id = item.fileId;
    if (e.shiftKey && anchor.current) {
      const from = items.findIndex((i) => i.fileId === anchor.current),
        to = items.indexOf(item);
      if (from >= 0) {
        setChosen(
          new Set(
            items
              .slice(Math.min(from, to), Math.max(from, to) + 1)
              .map((i) => i.fileId),
          ),
        );
        return;
      }
    }
    anchor.current = id;
    if (e.metaKey || e.ctrlKey) {
      const next = new Set(chosen);
      if (!next.delete(id)) next.add(id);
      setChosen(next);
      return;
    }
    setChosen(new Set([id]));
    if (!e.shiftKey && item.kind === "image" && !item.unavailable)
      open(item, "detail");
  };
  const keyDown = (e: KeyboardEvent) => {
    if (
      !collection ||
      (e.target as Element).closest(
        "button,input,textarea,select,[role=dialog]",
      )
    )
      return;
    if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "a") {
      e.preventDefault();
      setChosen(
        new Set(items.filter((i) => i.kind !== "folder").map((i) => i.fileId)),
      );
    }
    if (e.key === "Escape") clear();
    if (
      (e.key === " " || e.code === "Space") &&
      selected.length &&
      !(e.target as Element).closest("[data-source-row]")
    ) {
      e.preventDefault();
      open(selected[0], "space");
    }
  };
  function placement(batch: ImageBrowseItem[], onLocate?: () => void) {
    if (!collection || !batch.length) return;
    const missing = batch.filter((item) => !item.onBoard);
    if (missing.some((item) => item.unavailable)) return;
    return {
      onBoard: !missing.length,
      add: () => collection.add(missing.map((item) => item.fileId)),
      locate:
        batch.length === 1
          ? () => {
              onLocate?.();
              collection.locate(batch[0].fileId);
            }
          : undefined,
    };
  }
  const place = placement(selected);
  const toolbar = collection && (
    <div className="linked-toolbar">
      {collection.toolbar}
      <div className="linked-line linked-actions">
        {selected.length ? (
          <>
            <button
              type="button"
              title={copy.linked.clear}
              aria-label={copy.linked.clear}
              onClick={clear}
            >
              {closeIcon}
            </button>
            <small>
              {copy.linked.selection} {selected.length}
            </small>
            {pair && workspace && (
              <button
                type="button"
                title={copy.workspace.pair}
                aria-label={copy.workspace.pair}
                onClick={() => openSide(selected.map((i) => i.fileId))}
              >
                {openAlongsideIcon}
              </button>
            )}
            {place && (
              <CanvasPlacementButton
                key={selected.map((i) => i.fileId).join("/")}
                {...place}
              />
            )}
          </>
        ) : (
          <small>
            {items.length} {copy.linked.assetCount}
          </small>
        )}
      </div>
    </div>
  );
  function renderTile(
    item: ImageBrowseItem,
    style: CSSProperties,
    register: (el: HTMLElement | null) => void,
    thumbnail?: string,
  ) {
    if (!collection) return null;
    const { fileId: id, title, source, change, kind, unavailable } = item;
    const image = kind === "image";
    const label = [title, source, item.sizeLabel, unavailable]
      .filter(Boolean)
      .join(" · ");
    return (
      <div
        key={id}
        style={style}
        ref={register}
        data-source-row={id}
        className={
          image
            ? "workspace-image-tile gallery-image"
            : "linked-tile gallery-document"
        }
        tabIndex={0}
        role="option"
        aria-selected={chosen.has(id)}
        aria-label={title}
        title={label}
        aria-description={source}
        draggable={!unavailable}
        onPointerDown={() => {
          dragging.current = false;
        }}
        onDragStart={(e) => {
          dragging.current = true;
          const batch = chosen.has(id) ? selected : [item];
          if (batch.some((i) => i.unavailable)) {
            e.preventDefault();
            return;
          }
          if (!chosen.has(id)) setChosen(new Set([id]));
          collection.startDrag(
            e.dataTransfer,
            batch.map((i) => i.fileId),
          );
        }}
        onDragEnd={collection.cancelDrag}
        onClick={(e) => click(item, e)}
        onDoubleClick={(e) => {
          if (
            !e.metaKey &&
            !e.ctrlKey &&
            !e.shiftKey &&
            (!image || unavailable)
          )
            open(item, "preview");
        }}
        onKeyDown={(e) => {
          if (e.target !== e.currentTarget || e.repeat) return;
          if (e.key === "Enter" || e.key === " " || e.code === "Space") {
            e.preventDefault();
            e.stopPropagation();
            open(item, e.key === "Enter" ? "detail" : "space");
          }
        }}
      >
        {image ? (
          <span className="image-browse-tile__image">
            {collection.readImage ? (
              collection.renderPreview(item)
            ) : thumbnail ? (
              <img src={thumbnail} alt="" draggable={false} />
            ) : (
              <span className="image-browse-tile__placeholder">
                {copy.browse.previewUnavailable}
              </span>
            )}
          </span>
        ) : (
          collection.renderPreview(item)
        )}
        {(!image || !unavailable) && (
          <span className="linked-name">
            <span>{title}</span>
            <small>{item.caption ?? source}</small>
          </span>
        )}
        {change && (
          <span className="linked-change" data-change={change}>
            {copy.linked[change]}
          </span>
        )}
        {workspace && isPreviewable(item) && (
          <OpenAlongside onOpen={() => openSide([id])} />
        )}
      </div>
    );
  }
  return {
    toolbar,
    renderTile,
    keyDown,
    openSide,
    slides,
    placement,
    select: (id: string) => {
      anchor.current = id;
      setChosen(new Set([id]));
    },
  };
}
