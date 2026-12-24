import { contextBridge, ipcRenderer, webUtils } from "electron";

import type { DiagramSource, PreviewRequest, SceneDocument, SceneElement } from "../kernel/types";

export type RenderRequest =
  | { type: "diagram"; source: DiagramSource }
  | { type: "preview"; source: PreviewRequest };
export type RenderResult = SceneElement[] | Uint8Array;

export interface DesktopHostBootstrap {
  kernelBaseUrl: string;
  kernelToken: string;
  runtimeMode: string;
  runtimeLabel: string;
  buildId: string;
  appVersion: string;
  platform: NodeJS.Platform;
}

export interface CoreStudioNativeHost {
  getBootstrap: () => Promise<DesktopHostBootstrap>;
  getPathForFile: (file: File) => string;
  saveRecoveryCopy: (id: string, roomId: string, scene: SceneDocument) => Promise<string | null>;
  pickDirectory: (title?: string) => Promise<string | null>;
  pickFiles: (options?: {
    title?: string;
    filters?: Array<{ name: string; extensions: string[] }>;
    multi?: boolean;
  }) => Promise<string[]>;
  saveFile: (options: {
    defaultName: string;
    data: Uint8Array;
    filters?: Array<{ name: string; extensions: string[] }>;
  }) => Promise<string | null>;
  revealInFinder: (targetPath: string) => Promise<void>;
  openExternal: (url: string) => Promise<void>;
  copyText: (text: string) => Promise<void>;
  newWindow: () => Promise<void>;
  finishClose: (saved: boolean) => void;
  onRender: (render: (request: RenderRequest) => Promise<RenderResult>) => void;
  onMenuAction: (listener: (action: string) => void) => () => void;
}

const nativeHost: CoreStudioNativeHost = {
  getBootstrap: () => ipcRenderer.invoke("corestudio:get-bootstrap"),
  getPathForFile: (file) => webUtils.getPathForFile(file),
  saveRecoveryCopy: (id, roomId, scene) => ipcRenderer.invoke("corestudio:save-recovery", id, roomId, scene),
  pickDirectory: (title) => ipcRenderer.invoke("corestudio:pick-directory", title),
  pickFiles: (options) => ipcRenderer.invoke("corestudio:pick-files", options),
  saveFile: (options) => ipcRenderer.invoke("corestudio:save-file", options),
  revealInFinder: (targetPath) =>
    ipcRenderer.invoke("corestudio:reveal-in-finder", targetPath),
  openExternal: (url) => ipcRenderer.invoke("corestudio:open-external", url),
  copyText: (text) => ipcRenderer.invoke("corestudio:copy-text", text),
  newWindow: () => ipcRenderer.invoke("corestudio:new-window"),
  finishClose: (saved) => ipcRenderer.send("corestudio:finish-close", saved),
  onRender: (render) => {
    ipcRenderer.on("corestudio:render", async (event, request: RenderRequest) => {
      const [port] = event.ports;
      try {
        port.postMessage({ result: await render(request) });
      } catch (error) {
        port.postMessage({ error: String(error) });
      } finally {
        port.close();
      }
    });
  },
  onMenuAction: (listener) => {
    const handler = (_event: unknown, action: string) => listener(action);
    ipcRenderer.on("corestudio:menu-action", handler);
    return () => ipcRenderer.removeListener("corestudio:menu-action", handler);
  },
};

contextBridge.exposeInMainWorld("corestudioHost", nativeHost);
