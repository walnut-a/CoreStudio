import type { Slide } from "../../components/PresentationDeck";
import {
  createWorkspace,
  updateWorkspace,
  type WorkspaceAction,
  type WorkspaceState,
} from "../../workspace";

export { materialsId } from "../../workspace";
export type Lab = { layout: WorkspaceState };
export const initialLab = (): Lab => ({ layout: createWorkspace() });
export type LabAction =
  | { type: "panel"; action: WorkspaceAction }
  | { type: "focus"; id: string }
  | { type: "toggleView" }
  | { type: "alongside"; files: Slide[]; ids: string[]; origin?: string };

export function reduceLab(state: Lab, event: LabAction): Lab {
  const action: WorkspaceAction =
    event.type === "panel"
      ? event.action
      : event.type === "alongside"
      ? {
          type: "open",
          files: event.files,
          ids: event.ids,
          replace:
            event.ids.length === 2 ? event.origin ?? "canvas" : undefined,
        }
      : event;
  const layout = updateWorkspace(state.layout, action);
  return layout === state.layout ? state : { layout };
}

export { selectFiles } from "../../imageBrowseModel";
