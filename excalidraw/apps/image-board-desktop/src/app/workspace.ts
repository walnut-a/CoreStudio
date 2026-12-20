import type { Slide } from "./components/PresentationDeck";
import type { AssetView } from "./projectAssetList";
import type { DirectoryView } from "./linkedBrowserModel";

interface Pane {
  id: string;
  hidden: boolean;
  thumbnail?: string;
  weight: number;
}

export type FilePane = Pane & {
  kind: "file";
  files: readonly Slide[];
  index: number;
};
export type GridPane = Pane & {
  kind: "grid";
  view?: DirectoryView;
  assets?: AssetView;
};
export type WorkspacePane = (Pane & { kind: "canvas" }) | GridPane | FilePane;

export interface WorkspaceState {
  // Keep mounted views in insertion order. Reordering iframe nodes reloads them.
  panes: WorkspacePane[];
  order: string[];
  focus: string;
  recent: Slide[];
  nextFile: number;
  nextGrid: number;
}

export type WorkspaceAction =
  | { type: "viewed"; file: Slide }
  | { type: "open"; files: readonly Slide[]; ids: string[]; replace?: string }
  | { type: "step"; id: string; delta: -1 | 1 }
  | {
      type: "grid";
      view?: DirectoryView;
      assets?: AssetView;
      replaceCanvas?: boolean;
    }
  | { type: "assets"; id: string; assets: AssetView }
  | { type: "directory"; id: string; patch: Partial<DirectoryView> }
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
  panes: [{ id: "canvas", kind: "canvas", hidden: false, weight: 1 }],
  order: ["canvas"],
  focus: "canvas",
  recent: [],
  nextFile: 1,
  nextGrid: 1,
});

export const slideKey = (slide: Slide) =>
  slide.asset ? slide.kind + ":" + slide.asset : "note:" + slide.id;

function remember(recent: Slide[], file: Slide) {
  return [file, ...recent.filter((s) => slideKey(s) !== slideKey(file))].slice(
    0,
    6,
  );
}

function reveal(
  state: WorkspaceState,
  target: WorkspacePane,
  replace?: string,
): WorkspaceState {
  const exists = state.order.includes(target.id);
  const panes = exists ? state.panes : [...state.panes, target];
  return {
    ...state,
    order: exists ? [...state.order] : [...state.order, target.id],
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
    case "viewed":
      return state.recent[0] === action.file
        ? state
        : { ...state, recent: remember(state.recent, action.file) };
    case "open": {
      const { files, ids } = action;
      let next = state;
      let replace = action.replace;
      const opened = new Set<string>();
      for (const [index, file] of files.entries()) {
        if (!ids.includes(file.id)) continue;
        const existing = next.panes.find(
          (p) =>
            p.kind === "file" && slideKey(p.files[p.index]) === slideKey(file),
        );
        next = reveal(
          next,
          existing ?? {
            id: "file-" + next.nextFile,
            kind: "file",
            files,
            index,
            hidden: false,
            weight: 1,
          },
          replace,
        );
        opened.add(next.focus);
        next.nextFile += existing ? 0 : 1;
        next.recent = remember(next.recent, file);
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
    case "grid": {
      const existing = panes.find(
        (p): p is GridPane =>
          p.kind === "grid" && p.view?.scope === action.view?.scope,
      );
      const next = reveal(
        state,
        existing
          ? action.replaceCanvas
            ? { ...existing, view: action.view, assets: action.assets }
            : existing
          : {
              assets: action.assets,
              id: "grid-" + state.nextGrid,
              kind: "grid",
              view: action.view,
              hidden: false,
              weight: 1,
            },
        action.replaceCanvas ? "canvas" : undefined,
      );
      if (!existing) next.nextGrid++;
      return next;
    }
    case "assets":
      return {
        ...state,
        panes: panes.map((p) =>
          p.kind === "grid" && p.id === action.id && !p.view
            ? { ...p, assets: action.assets }
            : p,
        ),
      };
    case "directory":
      return {
        ...state,
        panes: panes.map((p) =>
          p.kind === "grid" && p.id === action.id && p.view
            ? { ...p, view: { ...p.view, ...action.patch } }
            : p,
        ),
      };
    case "step": {
      const pane = panes.find((p) => p.id === action.id);
      if (pane?.kind !== "file") return state;
      const index = pane.index + action.delta;
      const file = pane.files[index];
      if (!file) return state;
      return {
        ...state,
        panes: panes.map((p) => (p === pane ? { ...pane, index } : p)),
        recent: remember(state.recent, file),
      };
    }
    case "restore": {
      const target = panes.find((p) => p.id === action.id);
      return target ? reveal(state, target, action.replace) : state;
    }
    case "hide":
    case "close": {
      if (action.type === "close" && action.id === "canvas") return state;
      const remaining =
        action.type === "close"
          ? panes.filter((p) => p.id !== action.id)
          : panes.map((p) =>
              p.id === action.id
                ? { ...p, hidden: true, thumbnail: action.thumbnail }
                : p,
            );
      const next = {
        ...state,
        panes: remaining,
        order:
          action.type === "close"
            ? order.filter((id) => id !== action.id)
            : order,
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
      return {
        ...state,
        panes: panes.map((p) => {
          if (p === left) return { ...p, weight: total * action.share };
          if (p === right) return { ...p, weight: total * (1 - action.share) };
          return p;
        }),
      };
    }
  }
}
