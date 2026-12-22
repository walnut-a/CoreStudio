import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type DragEvent,
  type RefObject,
} from "react";
import { CaptureUpdateAction } from "@excalidraw/element";
import type { ExcalidrawImperativeAPI } from "@excalidraw/excalidraw/types";
import type { DesktopBridgeApi } from "../shared/desktopBridgeTypes";
import {
  sourceName,
  sourceIdFromLink,
  linkedDragType,
  type CollectedFile,
  type LinkedDirectoryAction,
  type LinkedDirectorySnapshot,
  type LinkedFolder,
} from "../shared/linkedDirectories";
import type { CanvasFileOverlayItem } from "./components/CanvasFileHudOverlay";
import type { OpenLinkedPreview } from "./components/PresentationDeck";
import {
  buildLinkedBatch,
  linkedPlacements,
  placeLinkedBatch,
  replaceLinkedElements,
  type LinkedBatch,
  type SourceReplacement,
} from "./linkedScene";
import { initialDirectoryView, type DirectoryView } from "./linkedBrowserModel";
import { copy } from "./copy";
import { projectErrorMessage } from "./currentProjectState";

const empty: LinkedDirectorySnapshot = { roots: [], files: [], folders: [] };
type Point = { x: number; y: number };
export type LinkedController = ReturnType<typeof useLinkedDirectories>;

const createBrowseMemory = () => ({
  toggled: new Set<string>(),
  grid: { key: "", top: 0 },
});

export function useLinkedFolderDrop(link: (folders: File[]) => Promise<void>) {
  const [over, setOver] = useState(false);
  return {
    "data-drop": over,
    onDragOver: (event: DragEvent) => {
      if (!event.dataTransfer.types.includes("Files")) return;
      event.preventDefault();
      event.stopPropagation();
      setOver(true);
    },
    onDragLeave: () => setOver(false),
    onDrop: (event: DragEvent) => {
      event.preventDefault();
      event.stopPropagation();
      setOver(false);
      void link(Array.from(event.dataTransfer.files));
    },
  };
}

export function useLinkedDirectories({
  project,
  bridge,
  apiRef,
  notify,
  hydrate,
  items,
  selectedIds,
  onRefresh,
  onLocate,
  returnCanvas,
  getOffsets,
}: {
  project: string | null;
  bridge: DesktopBridgeApi;
  apiRef: RefObject<ExcalidrawImperativeAPI | null>;
  notify: (message: string) => void;
  hydrate: (id: string) => Promise<boolean>;
  items: CanvasFileOverlayItem[];
  selectedIds: string[];
  onRefresh: () => void;
  onLocate: (elementId: string) => void;
  returnCanvas: () => void;
  getOffsets?: () => {
    left: number;
    top: number;
    right: number;
    bottom: number;
  };
}) {
  const [snapshot, setSnapshot] = useState(empty);
  const browserMemory = useRef(createBrowseMemory());
  const [view, setView] = useState(initialDirectoryView);
  const [busy, setBusy] = useState(false);
  const current = useRef(project);
  const drag = useRef<{ token: string; batch: LinkedBatch } | null>(null);
  const cursors = useRef(new Map<string, number>());
  const preview = useRef<OpenLinkedPreview | null>(null);
  const files = useMemo(
    () => new Map(snapshot.files.map((f) => [f.id, f])),
    [snapshot],
  );
  const roots = useMemo(
    () => new Map(snapshot.roots.map((r) => [r.id, r])),
    [snapshot],
  );
  const placements = useMemo(() => {
    const result = new Map<string, string[]>();
    for (const { id, sourceId } of items)
      if (sourceId) {
        const ids = result.get(sourceId) ?? [];
        ids.push(id);
        result.set(sourceId, ids);
      }
    return result;
  }, [items]);
  const selection = items.filter(
    (item) => item.sourceId && selectedIds.includes(item.id),
  );
  const first = selection[0];
  const selectedFile = files.get(first?.sourceId ?? "");
  const command = useCallback(
    async (action: LinkedDirectoryAction, folder?: File, report = notify) => {
      if (!project || !bridge.linkedDirectories || current.current !== project)
        return;
      try {
        const result = await bridge.linkedDirectories(project, action, folder);
        if (current.current !== project) return;
        setSnapshot(result);
        if (action.type === "link" && result.chosenId)
          setView({ ...initialDirectoryView, scope: result.chosenId });
        if (action.type === "unlink")
          setView((v) =>
            v.scope === action.rootId ? initialDirectoryView : v,
          );
        return result;
      } catch (error) {
        if (current.current === project)
          report(projectErrorMessage(error, copy.linked.refreshError));
      }
    },
    [bridge, project, notify],
  );
  useEffect(() => {
    current.current = project;
    browserMemory.current = createBrowseMemory();
    setSnapshot(empty);
    setView(initialDirectoryView);
    setBusy(false);
    drag.current = null;
    cursors.current.clear();
    if (!project || !bridge.linkedDirectories) return;
    const off = bridge.onLinkedChanges?.((next, error) => {
      if (current.current !== project) return;
      setSnapshot(next);
      if (error) notify(error);
    });
    void command({ type: "load" });
    return () => {
      off?.();
      current.current = null;
    };
  }, [bridge, project, command, notify]);
  const locate = (id: string) => {
    const ids = placements.get(id);
    if (!ids?.length) return;
    const i = (cursors.current.get(id) ?? 0) % ids.length;
    cursors.current.set(id, i + 1);
    onLocate(ids[i]);
  };
  async function place(batch: LinkedBatch, point?: Point, fromPreview = false) {
    const api = apiRef.current;
    if (!api || !project) return false;
    const ids = batch.flatMap((group) => group.files.map((file) => file.id));
    if (!ids.length) {
      notify(copy.linked.emptySource);
      return false;
    }
    if (!bridge.collectLinkedFile) {
      notify(copy.linked.placementError);
      return false;
    }
    const collected = new Map<string, CollectedFile>();
    const errors: string[] = [];
    let network = false;
    setBusy(true);
    try {
      for (const id of ids) {
        if (apiRef.current !== api || current.current !== project) return false;
        try {
          const result = await bridge.collectLinkedFile(project, id);
          if (apiRef.current !== api || current.current !== project)
            return false;
          if (result.kind === "image") {
            if (!(await hydrate(result.fileId)))
              throw new Error(copy.workbench.fileUnavailable);
          } else if (result.needsNetwork) network = true;
          collected.set(id, result);
        } catch (error) {
          errors.push(
            (files.has(id)
              ? sourceName(files.get(id)!)
              : copy.linked.external) +
              " · " +
              projectErrorMessage(error, copy.linked.refreshError),
          );
        }
      }
    } finally {
      if (current.current === project) setBusy(false);
    }
    if (apiRef.current !== api || current.current !== project) return false;
    const copiedBatch = batch
      .map((g) => ({
        ...g,
        files: g.files.filter((f) => collected.has(f.id)),
      }))
      .filter((g) => g.files.length > 0);
    if (!copiedBatch.length) {
      if (errors.length) notify(copy.linked.copyFailure + " · " + errors.join(" · "));
      return false;
    }
    const before = api.getSceneElementsIncludingDeleted();
    const state = api.getAppState();
    const at = point ?? {
      x: state.width / 2 / state.zoom.value - state.scrollX - 170,
      y: state.height / 2 / state.zoom.value - state.scrollY - 130,
    };
    // The preview stays open and leaves the viewport untouched. Reserve
    // the same toolbar and panel insets we use for manual placement.
    const offsets = fromPreview ? getOffsets?.() : undefined;
    const zoom = state.zoom.value;
    const visible = offsets
      ? {
          x: offsets.left / zoom - state.scrollX,
          y: offsets.top / zoom - state.scrollY,
          width: (state.width - offsets.left - offsets.right) / zoom,
          height: (state.height - offsets.top - offsets.bottom) / zoom,
        }
      : undefined;
    const elements = placeLinkedBatch(
      before,
      copiedBatch,
      at,
      visible,
      !!point,
      collected,
    );
    const inserted = elements.slice(before.length);
    if (!inserted.length) return false;
    if (!fromPreview && !point) returnCanvas();
    api.updateScene({
      elements,
      captureUpdate: CaptureUpdateAction.IMMEDIATELY,
    });
    onRefresh();
    if (!fromPreview && (!point || copiedBatch.some((group) => !!group.name)))
      api.setViewport({
        target: inserted,
        fit: "scale-down",
        offsets: getOffsets?.(),
        animation: false,
      });
    if (network || errors.length) {
      notify(
        [
          network ? copy.linked.network : "",
          errors.length
            ? copy.linked.copyFailure + " · " + errors.join(" · ")
            : "",
        ]
          .filter(Boolean)
          .join(" · "),
      );
    }
    return true;
  }
  const addFromPreview = async (
    ids: string[],
    folders: LinkedFolder[] = [],
  ) => {
    const api = apiRef.current;
    if (!api || !project) return false;
    if (!ids.length && !folders.length) return true;
    const batch = buildLinkedBatch(snapshot, ids, folders);
    const available = new Set(
      batch.flatMap((group) => group.files.map((f) => f.id)),
    );
    if (ids.some((id) => !available.has(id))) return false;
    return place(batch, undefined, true);
  };
  const startDrag = (
    data: DataTransfer,
    ids: string[],
    folders: LinkedFolder[],
  ) => {
    const token = crypto.randomUUID();
    drag.current = { token, batch: buildLinkedBatch(snapshot, ids, folders) };
    data.effectAllowed = "copy";
    data.setData(linkedDragType, token);
  };
  const acceptDrop = (data: DataTransfer, point: Point) => {
    const hit = drag.current;
    if (!hit || hit.token !== data.getData(linkedDragType)) return false;
    drag.current = null;
    void place(hit.batch, point);
    return true;
  };
  const collect = async (all: boolean, report = notify) => {
    const api = apiRef.current;
    if (!api || !project || !bridge.collectLinkedFile || busy) return;
    const existing = api.getSceneElementsIncludingDeleted();
    const locked = new Set(
      existing.filter((e) => !e.isDeleted && e.locked).map((e) => e.id),
    );
    const skipped = new Set<string>();
    const targets = linkedPlacements(
      existing.filter((e) => {
        if (e.isDeleted || (!all && !selectedIds.includes(e.id))) return false;
        if (!e.locked && !(e.frameId && locked.has(e.frameId))) return true;
        const id = e.type === "embeddable" && sourceIdFromLink(e.link);
        if (id)
          skipped.add(
            files.has(id) ? sourceName(files.get(id)!) : copy.linked.external,
          );
        return false;
      }),
    );
    if (!targets.size) {
      report(copy.linked.placementError);
      return;
    }
    const updates = new Map<string, SourceReplacement>();
    const errors = [...skipped].map(
      (name) => name + " · " + copy.linked.placementError,
    );
    let network = false;
    setBusy(true);
    try {
      for (const [id, ids] of targets) {
        if (apiRef.current !== api || current.current !== project) return;
        try {
          const result = await bridge.collectLinkedFile(project, id);
          if (apiRef.current !== api || current.current !== project) return;
          if (result.kind === "image") {
            if (!(await hydrate(result.fileId)))
              throw new Error(copy.workbench.fileUnavailable);
          } else if (result.needsNetwork) network = true;
          for (const elementId of ids)
            updates.set(elementId, { sourceId: id, result });
        } catch (error) {
          errors.push(
            (files.has(id)
              ? sourceName(files.get(id)!)
              : copy.linked.external) +
              " · " +
              projectErrorMessage(error, copy.linked.refreshError),
          );
        }
      }
      if (apiRef.current !== api || current.current !== project) return;
      const before = api.getSceneElementsIncludingDeleted();
      const elements = replaceLinkedElements(before, updates);
      const count = elements.filter((e, i) => e !== before[i]).length;
      if (count < updates.size) errors.push(copy.linked.placementError);
      if (count) {
        api.updateScene({
          elements,
          captureUpdate: CaptureUpdateAction.IMMEDIATELY,
        });
        onRefresh();
      }
      report(
        [
          count ? copy.linked.copySuccess + " × " + count : "",
          network ? copy.linked.network : "",
          errors.length
            ? copy.linked.copyFailure + " · " + errors.join(" · ")
            : "",
        ]
          .filter(Boolean)
          .join(" · "),
      );
    } finally {
      if (current.current === project) setBusy(false);
    }
  };
  async function relink() {
    const api = apiRef.current;
    const id = first?.sourceId;
    if (!id || !api || selection.length !== 1) return;
    const next = await command({ type: "replace", id });
    const file = next?.files.find((f) => f.id === next.chosenId);
    if (!file || apiRef.current !== api) return;
    const before = api.getSceneElementsIncludingDeleted();
    const elements = replaceLinkedElements(
      before,
      new Map([[first.id, { sourceId: id, result: { kind: "source", file } }]]),
    );
    if (elements.every((e, i) => e === before[i])) {
      notify(copy.linked.placementError);
      return;
    }
    api.updateScene({
      elements,
      captureUpdate: CaptureUpdateAction.IMMEDIATELY,
    });
  }
  return {
    snapshot,
    project,
    bridge,
    files,
    roots,
    placements,
    browserMemory,
    view,
    command,
    preview,
    locate,
    selection,
    selectedFile,
    busy,
    collect,
    relink,
    notify,
    changeView: (patch: Partial<DirectoryView>) =>
      setView((v) => ({ ...v, ...patch })),
    add: (ids: string[], folders: LinkedFolder[]) =>
      place(buildLinkedBatch(snapshot, ids, folders)),
    startDrag,
    addFromPreview,
    acceptDrop,
    cancelDrag: () => {
      drag.current = null;
    },
  };
}
