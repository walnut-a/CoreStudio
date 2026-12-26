import type { Slide } from "./uiTypes";
import { append, dock, ids as layoutIds, initialLayout, leaf, remove as removePane, resize, toggleSizes, type Layout, type Placement } from "./splitLayout";
export const materialsId = "materials";

interface Pane {
  id: string;
  hidden: boolean;
}

export type FilePane = Pane & {
  kind: "file";
  file: Slide;
  preview?: boolean;
  toolbarHidden?: boolean;
};
export type GridPane = Pane & {
  kind: "grid";
  gallery: boolean;
};
export type WorkspacePane = (Pane & { kind: "canvas" }) | GridPane | FilePane;

export interface WorkspaceState {
  // Keep mounted views in insertion order. Reordering iframe nodes reloads them.
  panes: WorkspacePane[];
  layout: Layout;
  order: string[];
  focus: string;
  nextFile: number;
  solo: string | null;
}

export type WorkspaceAction =
  | { type: "open"; files: readonly Slide[]; ids: string[]; replace?: string; placement?: Placement; preview?: boolean }
  | { type: "toggleView" }
  | { type: "toolbar"; id: string; hidden: boolean }
  | { type: "focus"; id: string }
  | { type: "revealCanvas" }
  | { type: "solo"; id: string | null }
  | { type: "restore"; id: string; replace?: string }
  | { type: "hide"; id: string }
  | { type: "close"; id: string }
  | { type: "dock"; id: string; placement: Placement }
  | { type: "size"; left: string; right: string; share: number; lengths?: Record<string, number> };

export interface WorkspaceController {
  state: WorkspaceState;
  dispatch: (action: WorkspaceAction) => void;
}

export const createWorkspace = (): WorkspaceState => ({
  panes: [
    {
      id: "canvas",
      kind: "canvas",
      hidden: false,
    },
    {
      id: materialsId,
      kind: "grid",
      hidden: false,
      gallery: false,
    },
  ],
  layout: initialLayout(),
  order: ["canvas", materialsId],
  focus: "canvas",
  nextFile: 1,
  solo: null,
});

// Live tabs can outlast a renderer hot update from the flat rail.
function withLayout(state: WorkspaceState): WorkspaceState {
  if (state.layout) return state;
  const children = state.order.map(id => {
    const old = state.panes.find(p => p.id === id) as (Pane & { weight?: number; alternateWeight?: number }) | undefined;
    return leaf(id, old?.weight, old?.alternateWeight);
  });
  return { ...state, layout: { ...initialLayout(), children } };
}

// Temporary fullscreen only changes what the rail renders. The real hidden
// flags and weights are still needed when the user returns.
export function workspaceLayout(state: WorkspaceState): WorkspaceState {
  state = withLayout(state);
  if (!state.solo) return state;
  return {
    ...state,
    focus: state.solo,
    panes: state.panes.map((p) => ({ ...p, hidden: p.id !== state.solo })),
  };
}

const slideKey = (slide: Slide) =>
  slide.sourceType === "canvas" && slide.elementId
    ? "canvas:" + slide.elementId
    : slide.asset ? slide.kind + ":" + slide.asset : "note:" + slide.id;

function reveal(
  state: WorkspaceState,
  target: WorkspacePane,
  replace?: string,
): WorkspaceState {
  const exists = state.order.includes(target.id);
  const panes = exists ? state.panes : [...state.panes, target];
  const layout = exists ? state.layout : append(state.layout, target.id);
  return {
    ...state,
    solo: null,
    layout,
    order: layoutIds(layout),
    panes: panes.map((pane) => {
      if (pane.id === target.id)
        return target.hidden
          ? { ...target, hidden: false }
          : target;
      if (pane.id === replace) return { ...pane, hidden: true };
      return pane;
    }),
    focus: target.id,
  };
}

export function updateWorkspace(
  state: WorkspaceState,
  action: WorkspaceAction,
): WorkspaceState {
  state = withLayout(state);
  const { panes, order } = state;
  switch (action.type) {
    case "open": {
      const { files, ids } = action;
      const preview = action.preview && files.length === 1 && !action.placement;
      let next = state;
      let replace = action.replace;
      const opened = new Set<string>();
      for (const file of files) {
        if (!ids.includes(file.id)) continue;
        const existing = next.panes.find(
          (p): p is FilePane => p.kind === "file" && slideKey(p.file) === slideKey(file),
        );
        // Single clicks share a slot. An explicit open pins that file in place.
        const slot = preview && !existing ? next.panes.find(p => p.kind === "file" && p.preview) : undefined;
        const target: FilePane = existing
          ? existing.preview && !preview ? { ...existing, preview: false } : existing
          : { id: slot?.id ?? "file-" + next.nextFile, kind: "file", file, hidden: false, preview };
        next = reveal(next, target, replace);
        opened.add(next.focus);
        if (!existing && !slot) next.nextFile++;
        replace = undefined;
      }
      if (opened.size === 2) {
        const [first, second] = [...opened];
        const layout = dock(next.layout, second!, { target: first!, edge: action.placement?.edge ?? "right" });
        return { ...next, layout, order: layoutIds(layout) };
      }
      if (opened.size === 1 && action.placement) {
        const layout = dock(next.layout, next.focus, action.placement);
        return { ...next, layout, order: layoutIds(layout) };
      }
      return next;
    }
    case "toolbar":
      return {
        ...state,
        panes: panes.map(p => p.kind === "file" && p.id === action.id
          ? { ...p, toolbarHidden: action.hidden } : p),
      };
    case "toggleView":
      return {
        ...state,
        layout: toggleSizes(state.layout),
        panes: panes.map(p => p.kind === "grid" ? { ...p, gallery: !p.gallery } : p),
      };
    case "revealCanvas": {
      const canvas = panes.find(p => p.kind === "canvas");
      if (!canvas || state.solo === canvas.id || (!state.solo && !canvas.hidden && state.focus === canvas.id))
        return state;
      return reveal(state, canvas);
    }
    case "focus":
      return state.focus === action.id ||
        !panes.some((p) => p.id === action.id && !p.hidden)
        ? state
        : { ...state, focus: action.id };
    case "solo":
      return action.id && !panes.some((p) => p.id === action.id && !p.hidden)
        ? state
        : { ...state, solo: action.id };
    case "restore": {
      const target = panes.find((p) => p.id === action.id);
      return target ? reveal(state, target, action.replace) : state;
    }
    case "hide":
    case "close": {
      const target = panes.find((p) => p.id === action.id);
      if (!target || (action.type === "close" && target.kind === "canvas"))
        return state;
      const remove = action.type === "close" && target.kind === "file";
      const remaining = remove
        ? panes.filter((p) => p.id !== action.id)
        : panes.map((p) =>
            p.id === action.id
              ? {
                  ...p,
                  ...(p.kind === "file" ? { preview: false } : {}),
                  hidden: true,
                }
              : p,
          );
      const next = {
        ...state,
        panes: remaining,
        layout: remove ? removePane(state.layout, action.id) : state.layout,
        solo: null,
        order: remove ? order.filter((id) => id !== action.id) : order,
      };
      const visible = next.order.find((id) =>
        next.panes.some((p) => p.id === id && !p.hidden),
      );
      if (!visible) return reveal(next, remaining[0]);
      if (state.focus === action.id) next.focus = visible;
      return next;
    }
    case "dock": {
      if (state.solo || !order.includes(action.id) || action.id === action.placement.target) return state;
      const layout = dock(state.layout, action.id, action.placement);
      const slot = panes.find(p => p.kind === "file" && p.id === action.id && p.preview);
      return { ...state, layout, order: layoutIds(layout), focus: action.id,
        panes: slot ? panes.map(p => p === slot ? { ...p, preview: false } : p) : panes };
    }
    case "size":
      return { ...state, layout: resize(state.layout, action.left, action.right, action.share, action.lengths) };
  }
}
