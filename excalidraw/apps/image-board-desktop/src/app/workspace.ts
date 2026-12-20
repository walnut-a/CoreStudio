import type { Slide } from "./components/PresentationDeck";
export const materialsId = "materials";

interface Pane {
  id: string;
  hidden: boolean;
  thumbnail?: string;
  weight: number;
  alternateWeight: number;
}

export type FilePane = Pane & {
  kind: "file";
  file: Slide;
};
export type GridPane = Pane & {
  kind: "grid";
  gallery: boolean;
};
export type WorkspacePane = (Pane & { kind: "canvas" }) | GridPane | FilePane;

export interface WorkspaceState {
  // Keep mounted views in insertion order. Reordering iframe nodes reloads them.
  panes: WorkspacePane[];
  order: string[];
  focus: string;
  nextFile: number;
  solo: string | null;
}

export type WorkspaceAction =
  | { type: "open"; files: readonly Slide[]; ids: string[]; replace?: string }
  | { type: "toggleView" }
  | { type: "focus"; id: string }
  | { type: "solo"; id: string | null }
  | { type: "restore"; id: string; replace?: string }
  | { type: "hide"; id: string; thumbnail?: string }
  | { type: "close"; id: string }
  | { type: "move"; id: string; before?: string }
  | { type: "size"; left: string; right: string; share: number };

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
      weight: 1,
      alternateWeight: 1,
    },
    {
      id: materialsId,
      kind: "grid",
      hidden: false,
      weight: 0.28,
      gallery: false,
      alternateWeight: 0.85,
    },
  ],
  order: ["canvas", materialsId],
  focus: "canvas",
  nextFile: 1,
  solo: null,
});

// Temporary fullscreen only changes what the rail renders. The real hidden
// flags and weights are still needed when the user returns.
export function workspaceLayout(state: WorkspaceState): WorkspaceState {
  if (!state.solo) return state;
  return {
    ...state,
    focus: state.solo,
    panes: state.panes.map((p) => ({ ...p, hidden: p.id !== state.solo })),
  };
}

const slideKey = (slide: Slide) =>
  slide.asset ? slide.kind + ":" + slide.asset : "note:" + slide.id;

function reveal(
  state: WorkspaceState,
  target: WorkspacePane,
  replace?: string,
): WorkspaceState {
  const exists = state.order.includes(target.id);
  const panes = exists ? state.panes : [...state.panes, target];
  return {
    ...state,
    solo: null,
    order: exists
      ? state.order
      : state.order.at(-1) === materialsId
      ? [...state.order.slice(0, -1), target.id, materialsId]
      : [...state.order, target.id],
    panes: panes.map((pane) => {
      if (pane.id === target.id)
        return target.hidden
          ? { ...target, hidden: false, thumbnail: undefined }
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
  const { panes, order } = state;
  switch (action.type) {
    case "open": {
      const { files, ids } = action;
      let next = state;
      let replace = action.replace;
      const opened = new Set<string>();
      for (const file of files) {
        if (!ids.includes(file.id)) continue;
        const existing = next.panes.find(
          (p) => p.kind === "file" && slideKey(p.file) === slideKey(file),
        );
        next = reveal(
          next,
          existing ?? {
            id: "file-" + next.nextFile,
            kind: "file",
            file,
            hidden: false,
            weight: 1,
            alternateWeight: 1,
          },
          replace,
        );
        opened.add(next.focus);
        next.nextFile += existing ? 0 : 1;
        replace = undefined;
      }
      if (opened.size === 2) {
        // Keep an existing pane's position for the pair, without remounting its contents.
        const start = next.order.findIndex((id) => opened.has(id));
        next.order = next.order.filter((id) => !opened.has(id));
        next.order.splice(start, 0, ...opened);
      }
      return next;
    }
    case "toggleView":
      // Flex widths depend on the sum of all weights. Swap the neighbor's
      // share as well so a gallery resize cannot shift the saved list width.
      return {
        ...state,
        panes: panes.map((p) => ({
          ...p,
          ...(p.kind === "grid" ? { gallery: !p.gallery } : {}),
          weight: p.alternateWeight,
          alternateWeight: p.weight,
        })),
      };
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
                  hidden: true,
                  thumbnail:
                    action.type === "hide" ? action.thumbnail : undefined,
                }
              : p,
          );
      const next = {
        ...state,
        panes: remaining,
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
    case "move": {
      if (action.id === action.before || !order.includes(action.id))
        return state;
      const reordered = order.filter((id) => id !== action.id);
      const index = action.before ? reordered.indexOf(action.before) : -1;
      reordered.splice(index < 0 ? reordered.length : index, 0, action.id);
      return { ...state, order: reordered };
    }
    case "size": {
      const left = panes.find((p) => p.id === action.left);
      const right = panes.find((p) => p.id === action.right);
      if (!left || !right || !(action.share > 0 && action.share < 1))
        return state;
      const total = left.weight + right.weight;
      const alternateTotal = left.alternateWeight + right.alternateWeight;
      const sizingBrowser = left.kind === "grid" || right.kind === "grid";
      return {
        ...state,
        panes: panes.map((p) => {
          if (p !== left && p !== right) return p;
          const ratio = p === left ? action.share : 1 - action.share;
          return {
            ...p,
            weight: total * ratio,
            alternateWeight: sizingBrowser
              ? p.alternateWeight
              : alternateTotal * ratio,
          };
        }),
      };
    }
  }
}
