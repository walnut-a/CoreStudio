import type { ComposerDraft } from "../generation/GenerationComposer";
import type { BrowseMemory } from "../workspace/MaterialsBrowser";
import type { createWorkspace } from "../ui/workspaceState";
import type { ClientViewportState } from "../../kernel/types";

export type UpdateAction = "status" | "check" | "download" | "install";
export interface UpdateState {
  phase:
    | "idle"
    | "checking"
    | "current"
    | "incompatible"
    | "available"
    | "downloading"
    | "verifying"
    | "ready"
    | "installing";
  version?: string;
  minimum?: string;
  size?: number;
  summary?: Record<"zh-CN" | "en", string[]>;
  progress?: number;
  error?: "check" | "download" | "save" | "install";
}
export type UpdateSession = {
  collapsed: boolean;
  tabs: {
    path: string;
    view?: ClientViewportState;
    layout?: ReturnType<typeof createWorkspace>;
    browser?: Omit<BrowseMemory, "positions">;
    composerOpen?: boolean;
    draft?: ComposerDraft;
  }[];
  active: string | null;
};
export interface UpdateBridge {
  run(action: UpdateAction): Promise<UpdateState>;
  subscribe(listener: (state: UpdateState) => void): () => void;
  onPrepare(save: () => Promise<UpdateSession | null>): () => void;
}
