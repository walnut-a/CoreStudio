import type { ProviderId } from "../../kernel/generation/providerTypes";

export type DesktopProjectTheme = "light" | "dark";
export type DesktopLocale = "zh-CN" | "en";
export type ImageSourceType = "generated" | "imported";
export type ImageGenerationOrigin = "corestudio" | "agent-board";
export type RecentProjectsLoadStatus = "idle" | "loading" | "loaded" | "failed";

export interface RecentProjectEntry {
  workspaceId?: string;
  projectId?: string;
  name: string;
  projectPath: string;
  lastOpenedAt: string;
  imageCount?: number;
  selectionAvailability?: "available" | "current" | "unavailable";
}

export interface DesktopAgentActiveProject {
  projectId: string;
  name: string;
  projectPath: string;
  status: "working" | "connected" | "idle";
  agentCount: number;
  agents: Array<{
    actorId: string;
    displayLabel: string;
    status?: string;
  }>;
}

export interface PublicProviderEntry {
  isConfigured: boolean;
  displayName?: string;
  baseUrl?: string;
  defaultModel?: string;
  lastStatus?: "unknown" | "success" | "error";
  lastError?: string | null;
}

export type PublicProviderSettings = Partial<
  Record<ProviderId, PublicProviderEntry>
>;

export type SlideKind = "image" | "html" | "markdown" | "text" | "svg" | "other";

export interface Slide {
  id: string;
  source?: string;
  sourceType?: "canvas" | "linked";
  elementId?: string;
  fileId?: string;
  name: string;
  kind: SlideKind;
  asset: string;
  inline?: string;
  documentBundle?: string;
  meta?: string;
  imageZoom?: number;
  viewport?: unknown;
  x?: number;
  y?: number;
}
