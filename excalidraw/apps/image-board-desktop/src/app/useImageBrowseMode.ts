import {
  useCallback,
  useLayoutEffect,
  useMemo,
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
  workspaceLayout,
  type WorkspaceAction,
} from "./workspace";
import { runCanvasElementsLocateAction } from "./imageRecordLocator";
import { resizeView } from "./canvasViewport";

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
  const state = useMemo(() => workspaceLayout(session.state), [session.state]);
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
  } | null>(null);

  // The editor keeps its top left corner fixed by default. Preserve the center
  // across splits so a selected card stays in view even in a narrow column.
  useLayoutEffect(() => {
    const node = canvasRef?.current;
    if (!node || !projectPath || browsing) return;
    const measure = () => {
      const box = node.getBoundingClientRect();
      if (!box.width || !box.height) return;
      const previous = geometry.current;
      geometry.current = { box, project: projectPath };
      const api = apiRef.current;
      if (!api || !previous || previous.project !== projectPath) return;
      const dw = box.width - previous.box.width,
        dh = box.height - previous.box.height;
      if (dw || dh) {
        api.updateScene({
          appState: resizeView(api, previous.box, box),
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

  const sessionRef = useRef(session);
  sessionRef.current = session;
  const dispatch = useCallback(
    (action: WorkspaceAction) => {
      const api = apiRef.current;
      const current = sessionRef.current;
      if (current.projectPath === projectPath) {
        const nextState = updateWorkspace(current.state, action);
        const wasHidden = workspaceLayout(current.state).panes[0].hidden;
        const willHide = workspaceLayout(nextState).panes[0].hidden;
        if (!wasHidden && willHide && api && projectPath && !selectionRef.current) {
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
        const reduceMotion =
          canvasRef?.current?.ownerDocument.defaultView?.matchMedia?.(
            "(prefers-reduced-motion: reduce)",
          )?.matches ?? false;
        api.setViewport({
          target,
          fit: "scale-down",
          animation: reduceMotion ? false : { duration: 280 },
        });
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

  const restoreCanvas = () => dispatch({ type: "restore", id: "canvas" });
  const locate = (target: { locateFileId: string } | { locateId: string }) => {
    if (browsing) {
      if (!projectPath) return;
      const saved =
        selectionRef.current?.projectPath === projectPath
          ? selectionRef.current
          : (selectionRef.current = {
              projectPath,
              selection: {
                selectedElementIds: {},
                selectedGroupIds: {},
                editingGroupId: null,
              },
            });
      Object.assign(saved, target);
      restoreCanvas();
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
    const canvasPanel =
      canvasRef?.current?.closest<HTMLElement>(".workspace-panel");
    const rail = canvasPanel?.parentElement;
    if (canvasPanel && rail && rail.scrollWidth > rail.clientWidth) {
      const box = canvasPanel.getBoundingClientRect();
      const bounds = rail.getBoundingClientRect();
      const visibleWidth =
        Math.min(box.right, bounds.right) - Math.max(box.left, bounds.left);
      if (visibleWidth < 160) {
        const nextLeft =
          box.left < bounds.left
            ? rail.scrollLeft + box.left - bounds.left
            : box.right > bounds.right
            ? rail.scrollLeft + box.right - bounds.right
            : rail.scrollLeft;
        if (nextLeft !== rail.scrollLeft) {
          const reduceMotion =
            rail.ownerDocument.defaultView?.matchMedia?.(
              "(prefers-reduced-motion: reduce)",
            )?.matches ?? false;
          if (typeof rail.scrollTo === "function") {
            rail.scrollTo({
              left: nextLeft,
              behavior: reduceMotion ? "auto" : "smooth",
            });
          } else {
            rail.scrollLeft = nextLeft;
          }
        }
      }
    }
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
    restoreCanvas,
    locateImage,
    locateElement,
    workspace: { state, dispatch },
  };
};
