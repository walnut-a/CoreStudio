import {
  useLayoutEffect,
  useRef,
  useState,
  type ReactNode,
  type KeyboardEvent,
} from "react";
import type { DirectoryRow } from "../linkedBrowserModel";
import { getVirtualRange } from "../sidebarVirtualRange";

export function LinkedDirectoryList({
  rows,
  thumbnails,
  showPath,
  renderRow,
  position,
  viewKey,
  empty,
  onChoose,
}: {
  rows: DirectoryRow[];
  thumbnails: boolean;
  showPath: boolean;
  renderRow: (row: DirectoryRow) => ReactNode;
  position: { key: string; top: number };
  viewKey: string;
  empty: ReactNode;
  onChoose: (row: DirectoryRow, event: KeyboardEvent) => void;
}) {
  const list = useRef<HTMLDivElement>(null);
  const pendingFocus = useRef<string | null>(null);
  const [viewport, setViewport] = useState(() => ({
    top: position.key === viewKey ? position.top : 0,
    height: 570,
  }));
  const columns = thumbnails ? 2 : 1;
  const rowHeight = thumbnails ? 162 : showPath ? 52 : 37;
  const itemCount = Math.ceil(rows.length / columns);
  const { startIndex, endIndex } = getVirtualRange({
    itemCount,
    rowHeight,
    scrollTop: viewport.top,
    viewportHeight: viewport.height,
  });
  useLayoutEffect(() => {
    const node = list.current!;
    node.scrollTop = position.key === viewKey ? position.top : 0;
    const resize = () =>
      setViewport({ top: node.scrollTop, height: node.clientHeight || 570 });
    resize();
    const Observer = node.ownerDocument.defaultView?.ResizeObserver;
    if (!Observer) return;
    const observer = new Observer(resize);
    observer.observe(node);
    return () => observer.disconnect();
  }, [viewKey, position]);
  useLayoutEffect(() => {
    if (!pendingFocus.current) return;
    const mounted =
      list.current!.querySelectorAll<HTMLElement>("[data-source-row]");
    Array.from(mounted)
      .find((el) => el.dataset.sourceRow === pendingFocus.current)
      ?.focus({ preventScroll: true });
    pendingFocus.current = null;
  }, [viewport]);
  const scroll = (node: HTMLDivElement) => {
    position.key = viewKey;
    position.top = node.scrollTop;
    setViewport({ top: node.scrollTop, height: node.clientHeight || 570 });
  };
  const navigate = (event: KeyboardEvent<HTMLDivElement>) => {
    const key = (event.target as HTMLElement).dataset.sourceRow;
    if (!key) return;
    const index = rows.findIndex((row) => row.key === key);
    const next =
      event.key === "ArrowDown"
        ? index + columns
        : event.key === "ArrowUp"
        ? index - columns
        : thumbnails && event.key === "ArrowLeft"
        ? index - 1
        : thumbnails && event.key === "ArrowRight"
        ? index + 1
        : event.key === "Home"
        ? 0
        : event.key === "End"
        ? rows.length - 1
        : null;
    if (next === null) return;
    event.preventDefault();
    if (!rows[next]) return;
    const node = event.currentTarget;
    const top = Math.floor(next / columns) * rowHeight;
    const bottom = top + rowHeight + 16;
    if (top < node.scrollTop) node.scrollTop = top;
    else if (bottom > node.scrollTop + viewport.height)
      node.scrollTop = bottom - viewport.height;
    onChoose(rows[next], event);
    pendingFocus.current = rows[next].key;
    scroll(node);
  };
  return (
    <div
      ref={list}
      className="linked-list"
      data-thumbnails={thumbnails}
      role="listbox"
      aria-multiselectable
      onScroll={(event) => scroll(event.currentTarget)}
      onKeyDown={navigate}
    >
      {rows.length ? (
        <div style={{ height: itemCount * rowHeight, position: "relative" }}>
          <div
            className="linked-list__window"
            style={{
              top: startIndex * rowHeight,
              gridAutoRows: rowHeight + "px",
            }}
          >
            {rows
              .slice(startIndex * columns, endIndex * columns)
              .map((row) => renderRow(row))}
          </div>
        </div>
      ) : (
        <p>{empty}</p>
      )}
    </div>
  );
}
