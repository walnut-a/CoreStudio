export type Source = { id: string; format: "html"; title: string };
export type Viewport = { mode: "auto" | "slides" } | { mode: "fixed"; width: number };
export type InputMode = "direct" | "embedded";
export interface Preview {
  url: string;
  isolation: { kind: "dedicated"; origin: string } | { kind: "opaque" };
  release(): void;
}

export interface ArtifactHost {
  open(source: Source, placement: string, signal: AbortSignal): Promise<Preview>;
}

export type ViewerEvent =
  | { kind: "loaded" }
  | { kind: "warning"; code: "external-script"; resolved: boolean }
  | { kind: "escape" | "panStart" }
  | { kind: "wheel"; x: number; y: number; dx: number; dy: number; zoom: boolean; shift: boolean }
  | { kind: "error"; code: "invalid-preview" | "open-failed" | "forbidden" | "missing" };

export interface Options {
  host: ArtifactHost;
  source: Source;
  placement: string;
  viewport: Viewport;
  input: InputMode;
  className?: string;
  onEvent(event: ViewerEvent, frame?: HTMLIFrameElement): void;
}

export interface Viewer {
  setViewport(viewport: Viewport): void;
  setInputMode(mode: InputMode): void;
  setTitle(title: string): void;
  reload(): void;
  dispose(): void;
}
