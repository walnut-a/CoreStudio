import { useLayoutEffect, useMemo, useState } from "react";
import { copy } from "../ui/copy";
import { createPortal } from "react-dom";
import {
  DEFAULT_EXPORT_PADDING,
  SVG_DOCUMENT_PREAMBLE,
} from "@excalidraw/common";
import {
  useApp,
  useExcalidrawActionManager,
  useExcalidrawAppState,
  useExcalidrawElements,
} from "@excalidraw/excalidraw/components/App";
import { ImageExportDialog } from "@excalidraw/excalidraw/components/ImageExportDialog";
import { exportCanvas } from "@excalidraw/excalidraw/data";
import { getFrameRenderingForExport } from "@excalidraw/excalidraw/data/exportFrameRendering";
import {
  exportScene,
  getExportConfigFromAppState,
} from "@excalidraw/excalidraw/scene/export";
import type {
  AppClassProperties,
  BinaryFiles,
} from "@excalidraw/excalidraw/types";
import type { ExcalidrawElement } from "@excalidraw/element/types";
import { exportMaterials } from "./exportMaterials";

function ExportScopeNote() {
  const { ownerDocument } = useApp();
  const [anchor, setAnchor] = useState<Element | null>(null);
  useLayoutEffect(() => {
    const win = ownerDocument.defaultView;
    if (!win) return;
    // The native dialog creates its portal on mount.
    const frame = win.requestAnimationFrame(() =>
      setAnchor(ownerDocument.querySelector(".ImageExportModal__preview__filename")));
    return () => win.cancelAnimationFrame(frame);
  }, [ownerDocument]);
  return anchor && createPortal(
    <div className="cs-export-note" role="note">{copy.canvasTools.exportHint}</div>, anchor,
  );
}

export interface SaveExportPayload {
  format: "png" | "svg";
  name: string;
  embedScene: boolean;
  bytes: Uint8Array;
}

export default function ProjectImageExportDialog({
  prepareFiles,
  save,
  onError,
}: {
  prepareFiles: (
    elements: readonly ExcalidrawElement[],
    files: BinaryFiles,
  ) => Promise<BinaryFiles>;
  save: (payload: SaveExportPayload) => Promise<void>;
  onError: (error: unknown) => void;
}) {
  const app = useApp();
  const appState = useExcalidrawAppState();
  const elements = useExcalidrawElements();
  const actionManager = useExcalidrawActionManager();
  const open = appState.openDialog?.name === "imageExport";
  const projected = useMemo(() => open ? exportMaterials(elements, app.renderEnvironment) : elements,
    [open, elements, app.renderEnvironment]);
  if (!open) return null;
  const onClose = () => app.api.updateScene({ appState: { openDialog: null } });
  const onExport: AppClassProperties["onExportImage"] = async (
    type,
    selected,
    { exportingFrame },
  ) => {
    try {
      // The native export button disables itself while its promise is pending.
      const modal = app.ownerDocument
        .querySelector(".ImageExportModal__preview")
        ?.closest<HTMLElement>(".Modal__content");
      const state = app.state;
      const files = await prepareFiles(selected, app.api.getFiles());
      if (type !== "png" && type !== "svg") {
        await exportCanvas(type, selected, state, files, {
          exportingFrame,
          renderEnvironment: app.renderEnvironment,
        });
        return;
      }
      const data = { elements: selected, appState: state, files };
      const config = {
        ...getExportConfigFromAppState({
          ...state,
          frameRendering: getFrameRenderingForExport(state.frameRendering),
        }),
        exportingFrame,
        padding: DEFAULT_EXPORT_PADDING,
        environment: app.renderEnvironment,
        embedScene: state.exportEmbedScene,
      };
      const blob =
        type === "png"
          ? await exportScene({ type, data, config })
          : new Blob(
              [
                SVG_DOCUMENT_PREAMBLE,
                (await exportScene({ type, data, config })).outerHTML,
              ],
              { type: "image/svg+xml" },
            );
      await save({
        format: type,
        name: exportingFrame?.name?.trim() || app.getName(),
        embedScene: state.exportEmbedScene,
        bytes: new Uint8Array(await blob.arrayBuffer()),
      });
      if (modal?.isConnected) modal.focus();
    } catch (error) {
      onClose();
      onError(error);
    }
  };
  return (
    <>
      <ImageExportDialog
        elements={projected}
        appState={appState}
        files={app.api.getFiles()}
        actionManager={actionManager}
        onExportImage={onExport}
        onCloseRequest={onClose}
        name={app.getName()}
      />
      {projected !== elements && <ExportScopeNote />}
    </>
  );
}
