export type CanvasCardRuntimeKind =
  | "image"
  | "html"
  | "video"
  | "pdf"
  | "audio"
  | "markdown"
  | "text"
  | "attachment";

export interface CanvasCardController {
  id: string;
  kind: CanvasCardRuntimeKind;
  name: string;
  running: boolean;
  interacting: boolean;
  fullscreen: boolean;
  snapshotState?: "idle" | "capturing" | "saved";
  enterInteractive: (preferFullscreen?: boolean) => void;
  exitInteractive: () => void;
  toggleFullscreen?: () => void;
  popout?: () => void;
  capture?: () => void;
  stop?: () => void;
  openQuickLook?: () => void;
}

const controllers = new Map<string, CanvasCardController>();
const listeners = new Set<() => void>();
let snapshotVersion = 0;

function emit() {
  snapshotVersion++;
  for (const listener of listeners) listener();
}

export function registerCanvasCardController(
  id: string,
  controller: CanvasCardController,
) {
  controllers.set(id, controller);
  emit();
}

export function unregisterCanvasCardController(
  id: string,
  controller?: CanvasCardController,
) {
  if (!controller || controllers.get(id) === controller) {
    if (controllers.delete(id)) emit();
  }
}

export function getCanvasCardController(id: string) {
  return controllers.get(id);
}

export function getCanvasCardControllersVersion() {
  return snapshotVersion;
}

export function subscribeCanvasCardControllers(listener: () => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}
