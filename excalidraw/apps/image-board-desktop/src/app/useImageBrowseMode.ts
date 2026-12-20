import {
  useCallback,
  useLayoutEffect,
  useRef,
  useState,
  type RefObject,
} from "react";
import { CaptureUpdateAction } from "@excalidraw/element";
import type {
  AppState,
  ExcalidrawImperativeAPI,
} from "@excalidraw/excalidraw/types";

import {
  createWorkspace,
  updateWorkspace,
  type WorkspaceAction,
} from "./workspace";
import { runCanvasElementsLocateAction } from "./imageRecordLocator";
import type { AssetView } from "./projectAssetList";
import type { DirectoryView } from "./linkedBrowserModel";

type BrowseSelection = Pick<
  AppState,
  "selectedElementIds" | "selectedGroupIds" | "editingGroupId"
>;

export const useImageBrowseMode = (
  projectPath: string | null,
  apiRef: RefObject<ExcalidrawImperativeAPI | null>,
  canvasRef?: RefObject<HTMLDivElement | null>,
) => {
  // A desktop project has its own renderer. Never write the layout into the board.
  const [session, setSession] = useState(() => ({
    projectPath,
    state: createWorkspace(),
  }));
  if (session.projectPath !== projectPath) {
    setSession({ projectPath, state: createWorkspace() });
  }
  const state = session.state;
  const selectionRef = useRef<{
    projectPath: string;
    selection: BrowseSelection;
    locateFileId?: string;
    locateId?: string;
  } | null>(null);
  const browsing = state.panes[0].hidden;
  const split = state.panes.filter((p) => !p.hidden).length > 1;
  const geometry = useRef<{
    box: DOMRect;
    project: string;
    split: boolean;
  } | null>(null);

  // The editor keeps its top left corner fixed by default. Preserve the center
  // across splits so a selected card stays in view even in a narrow column.
  useLayoutEffect(() => {
    const node = canvasRef?.current;
    if (!node || !projectPath) return;
    const measure = () => {
      const box = node.getBoundingClientRect();
      if (!box.width || !box.height) return;
      const previous = geometry.current;
      geometry.current = { box, project: projectPath, split };
      const api = apiRef.current;
      if (
        !api ||
        !previous ||
        previous.project !== projectPath ||
        (!previous.split && !split)
      )
        return;
      const dw = box.width - previous.box.width,
        dh = box.height - previous.box.height;
      if (dw || dh) {
        const { scrollX, scrollY, zoom } = api.getAppState();
        api.updateScene({
          appState: {
            scrollX: scrollX + dw / (2 * zoom.value),
            scrollY: scrollY + dh / (2 * zoom.value),
          },
          captureUpdate: CaptureUpdateAction.NEVER,
        });
      }
      if (previous.box.left !== box.left || previous.box.top !== box.top)
        api.refresh();
    };
    measure();
    const Observer = node.ownerDocument.defaultView?.ResizeObserver;
    if (!Observer) return;
    const observer = new Observer(measure);
    observer.observe(node);
    return () => observer.disconnect();
  }, [canvasRef, apiRef, projectPath, split, state.order, browsing]);

  const dispatch = useCallback(
    (action: WorkspaceAction) => {
      const api = apiRef.current;
      const hidesCanvas =
        (action.type === "grid" && action.replaceCanvas) ||
        (action.type === "hide" && action.id === "canvas") ||
        (action.type === "open" && action.replace === "canvas");
      if (hidesCanvas && api && projectPath && !selectionRef.current) {
        const { selectedElementIds, selectedGroupIds, editingGroupId } =
          api.getAppState();
        selectionRef.current = {
          projectPath,
          selection: {
            selectedElementIds: { ...selectedElementIds },
            selectedGroupIds: { ...selectedGroupIds },
            editingGroupId,
          },
        };
      }
      setSession((previous) =>
        previous.projectPath === projectPath
          ? { ...previous, state: updateWorkspace(previous.state, action) }
          : previous,
      );
    },
    [apiRef, projectPath],
  );

  useLayoutEffect(() => {
    if (browsing) {
      return;
    }
    const saved = selectionRef.current;
    selectionRef.current = null;
    const api = apiRef.current;
    if (!saved || saved.projectPath !== projectPath || !api) {
      return;
    }
    let current = true;
    // Excalidraw also clears selection while leaving its internal view mode.
    // Restore after that synchronous lifecycle settles, and cancel on a new target.
    queueMicrotask(() => {
      if (!current || apiRef.current !== api) {
        return;
      }
      const elements = api
        .getSceneElements()
        .filter((element) => !element.isDeleted);
      const target = saved.locateId
        ? elements.find((element) => element.id === saved.locateId)
        : saved.locateFileId
        ? elements.find(
            (element) =>
              element.type === "image" && element.fileId === saved.locateFileId,
          )
        : undefined;
      if (target) {
        api.updateScene({
          appState: {
            selectedElementIds: { [target.id]: true },
            selectedGroupIds: {},
            editingGroupId: null,
          },
          captureUpdate: CaptureUpdateAction.NEVER,
        });
        api.setViewport({ target, fit: "scale-down", animation: false });
        return;
      }
      const ids = new Set(elements.map((element) => element.id));
      const groups = new Set(elements.flatMap((element) => element.groupIds));
      // The base editor clears selection when interaction is disabled. Restore
      // only surviving elements after it becomes interactive, without an undo entry.
      api.updateScene({
        appState: {
          selectedElementIds: Object.fromEntries(
            Object.entries(saved.selection.selectedElementIds).filter(
              ([id, selected]) => selected && ids.has(id),
            ),
          ),
          selectedGroupIds: Object.fromEntries(
            Object.entries(saved.selection.selectedGroupIds).filter(
              ([id, selected]) => selected && groups.has(id),
            ),
          ),
          editingGroupId:
            saved.selection.editingGroupId &&
            groups.has(saved.selection.editingGroupId)
              ? saved.selection.editingGroupId
              : null,
        },
        captureUpdate: CaptureUpdateAction.NEVER,
      });
    });
    return () => {
      current = false;
    };
  }, [browsing, projectPath, apiRef]);

  const changeMode = (
    next: boolean,
    view?: DirectoryView,
    assets?: AssetView,
  ) => {
    if (next) {
      dispatch({ type: "grid", view, assets, replaceCanvas: true });
    } else if (browsing) {
      const grids = state.panes.filter((p) => !p.hidden && p.kind === "grid");
      const grid = grids.find((p) => p.id === state.focus) ?? grids[0];
      dispatch({ type: "restore", id: "canvas", replace: grid?.id });
    }
  };
  const locate = (target: { locateFileId: string } | { locateId: string }) => {
    if (browsing) {
      const saved = selectionRef.current;
      if (!saved || saved.projectPath !== projectPath) return;
      Object.assign(saved, target);
      changeMode(false);
      return;
    }
    const api = apiRef.current;
    const element = api
      ?.getSceneElements()
      .find((el) =>
        "locateId" in target
          ? el.id === target.locateId
          : el.type === "image" && el.fileId === target.locateFileId,
      );
    if (!api || !element) return;
    if (split) dispatch({ type: "restore", id: "canvas" });
    runCanvasElementsLocateAction({
      elements: [element],
      updateScene: api.updateScene,
      setViewport: api.setViewport,
    });
  };
  const locateImage = (locateFileId: string) => locate({ locateFileId });
  const locateElement = (locateId: string) => locate({ locateId });
  return {
    browsing,
    split,
    changeMode,
    locateImage,
    locateElement,
    workspace: { state, dispatch },
  };
};
