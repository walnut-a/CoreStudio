import {
  useRef,
  useState,
  useLayoutEffect,
  type CSSProperties,
  type MouseEvent,
  type ReactNode,
  type KeyboardEvent,
} from "react";
import { selectFiles, type ImageBrowseItem } from "../imageBrowseModel";
import { copy } from "../copy";
import type { Slide, OpenLinkedPreview } from "./PresentationDeck";
import { OpenAlongside, useWorkspace } from "./Workspace";
import { CanvasPlacementButton } from "./CanvasPlacementButton";
import {
  browseDownIcon,
  browseNextIcon,
  projectBoardIcon,
} from "./CoreStudioIcons";
import { kindLabel } from "../linkedBrowserModel";

export interface BrowseCollection {
  scroll: { key: string; initialTop: number; remember: (top: number) => void };
  list?: boolean;
  toolbar?: ReactNode;
  empty: ReactNode;
  paneId?: string;
  slides: () => Map<string, Slide>;
  preview: OpenLinkedPreview;
  open: (id: string) => void;
  startDrag: (transfer: DataTransfer, ids: string[]) => void;
  cancelDrag: () => void;
  add: (ids: string[]) => Promise<boolean>;
  locate?: (id: string) => void;
  renderPreview: (item: ImageBrowseItem) => ReactNode;
  readImage?: (id: string) => Promise<string | undefined>;
}

function isPreviewable(item: ImageBrowseItem) {
  return (
    !item.unavailable && item.kind !== "folder" && item.kind !== "attachment"
  );
}

export function useGallery(
  items: readonly ImageBrowseItem[],
  collection: BrowseCollection | undefined,
  show: (id: string) => void,
) {
  const workspace = useWorkspace();
  const [chosen, setChosen] = useState(() => new Set<string>());
  const anchor = useRef<string | undefined>(undefined);
  const current = useRef<string | undefined>(undefined);
  const dragging = useRef(false);
  const selected = items.filter((item) => chosen.has(item.fileId));
  const pair = selected.length === 2 && selected.every(isPreviewable);
  const clear = () => {
    setChosen(new Set());
    anchor.current = undefined;
    current.current = undefined;
  };
  useLayoutEffect(() => {
    clear();
  }, [collection?.scroll.key]);
  const list = collection?.list;
  const slides = (): Map<string, Slide> =>
    collection?.slides() ??
    new Map(
      items.map(({ fileId, title }) => [
        fileId,
        { id: fileId, kind: "image", asset: fileId, name: title },
      ]),
    );
  const openSide = (ids: string[], zoom?: number) => {
    if (!workspace) return;
    const byId = slides();
    const files = ids.flatMap((id) => {
      const file = byId.get(id);
      return file ? [zoom == null ? file : { ...file, imageZoom: zoom }] : [];
    });
    if (files.length !== ids.length) return;
    workspace.dispatch({
      type: "open",
      files,
      ids: files.map((f) => f.id),
      replace: files.length === 2 ? collection?.paneId : undefined,
    });
  };
  function open(item: ImageBrowseItem, detail = false) {
    if (!isPreviewable(item)) {
      collection?.open(item.fileId);
      return;
    }
    if (detail && item.kind === "image") {
      show(item.fileId);
      return;
    }
    const file = slides().get(item.fileId);
    if (file) collection?.preview([file], file.id);
    else collection?.open(item.fileId);
  }
  function click(item: ImageBrowseItem, e: MouseEvent<HTMLElement>) {
    e.currentTarget.focus({ preventScroll: true });
    if (dragging.current) {
      dragging.current = false;
      return;
    }
    const id = item.fileId;
    const last = anchor.current;
    current.current = id;
    if (!e.shiftKey || !last) anchor.current = id;
    if (e.metaKey || e.ctrlKey || e.shiftKey) {
      const previous =
        last && (e.shiftKey || !chosen.size) ? [last] : [...chosen];
      setChosen(
        new Set(
          selectFiles(
            items.map((i) => i.fileId),
            previous,
            id,
            e,
          ),
        ),
      );
      return;
    }
    setChosen(new Set());
    if (e.detail > 1) return;
    if (list && item.onBoard) collection?.locate?.(id);
    else if (!list && item.kind === "image" && !item.unavailable)
      open(item, true);
  }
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
    if (e.key === "Escape" && chosen.size) {
      e.preventDefault();
      clear();
    }
    if (
      (e.key === " " || e.code === "Space") &&
      selected.length &&
      !(e.target as Element).closest("[data-source-row]")
    ) {
      e.preventDefault();
      open(
        items.find((item) => item.fileId === current.current) ?? selected[0],
      );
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
              collection.locate?.(batch[0].fileId);
            }
          : undefined,
    };
  }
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
    const batch = chosen.has(id) ? selected : [item];
    const openPair = pair && chosen.has(id);
    const action = placement(batch);
    return (
      <div
        key={id}
        style={
          list && item.depth
            ? { ...style, paddingInlineStart: 8 + Math.min(item.depth, 4) * 12 }
            : style
        }
        ref={register}
        data-source-row={id}
        className={
          "material-item " +
          (list ? "material-row" : "material-tile") +
          (image ? " gallery-image" : "")
        }
        onFocus={(event) => {
          if (event.target === event.currentTarget) current.current = id;
        }}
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
            (list || !image || unavailable)
          )
            open(item);
        }}
        onKeyDown={(e) => {
          if (e.target !== e.currentTarget || e.repeat) return;
          if (e.key === "Enter" || e.key === " " || e.code === "Space") {
            e.preventDefault();
            e.stopPropagation();
            open(item, !list && e.key === "Enter");
          }
        }}
      >
        {list && item.expanded !== undefined && (
          <button
            type="button"
            className="material-expand"
            aria-label={item.title}
            aria-expanded={item.expanded}
            onDoubleClick={(e) => e.stopPropagation()}
            onClick={(e) => {
              e.stopPropagation();
              collection.open(id);
            }}
          >
            {item.expanded ? browseDownIcon : browseNextIcon}
          </button>
        )}
        <span className="material-preview">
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
        </span>
        {(list || kind === "folder") && (
          <span className="material-name">
            <span>{title}</span>
            <small>
              <span>
                {unavailable ||
                  (collection.readImage
                    ? item.caption
                    : image
                    ? item.sizeLabel
                    : kind === "folder"
                    ? copy.linked.folder
                    : kind
                    ? kindLabel(kind)
                    : item.caption)}
              </span>
              {change && (
                <span data-change={change}>{copy.linked[change]}</span>
              )}
              {list && item.onBoard && (
                <span
                  className="material-placement"
                  title={copy.linked.onCanvas}
                >
                  {projectBoardIcon()}
                </span>
              )}
            </small>
          </span>
        )}
        <div
          className="material-actions"
          onDoubleClick={(e) => e.stopPropagation()}
          onClickCapture={(e) => {
            if (e.metaKey || e.ctrlKey || e.shiftKey) {
              e.stopPropagation();
              click(item, e);
            }
          }}
          onClick={(e) => e.stopPropagation()}
        >
          {action && (!action.onBoard || (!list && batch.length === 1)) && (
            <CanvasPlacementButton
              key={batch.map((i) => i.fileId).join("/")}
              {...action}
            />
          )}
          {workspace && isPreviewable(item) && (
            <OpenAlongside
              pair={openPair}
              onOpen={() =>
                openSide(openPair ? selected.map((i) => i.fileId) : [id])
              }
            />
          )}
        </div>
      </div>
    );
  }
  return { renderTile, keyDown, openSide, placement, current };
}
