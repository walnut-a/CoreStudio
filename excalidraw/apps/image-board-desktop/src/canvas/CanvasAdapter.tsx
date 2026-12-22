import React, { useCallback, useEffect, useMemo, useRef } from "react";
import { CaptureUpdateAction, Excalidraw } from "@excalidraw/excalidraw";
import type { ExcalidrawElement } from "@excalidraw/element/types";
import type {
  AppState,
  ExcalidrawImperativeAPI,
  ExcalidrawInitialDataState,
} from "@excalidraw/excalidraw/types";
import type { KernelHttpClient } from "../client/kernelClient";
import type {
  ClientViewportState,
  ImageRecordMap,
  ProjectSnapshotPayload,
  SceneElement,
} from "../client/types";
import { BinaryImageLoader } from "./binaryImageLoader";

const PRESENTATION_PREFIX = "corestudio-presentation://";
const NOTE_LINK = "corestudio-note://markdown";

export interface CanvasAdapterProps {
  client: KernelHttpClient;
  snapshot: ProjectSnapshotPayload;
  remoteSceneVersion: number;
  locateSignal: { seq: number; elementId?: string; fileId?: string } | null;
  onSceneChange: (
    elements: SceneElement[],
    appState?: Record<string, unknown>,
  ) => void;
  onViewportChange: (viewport: ClientViewportState) => void;
  onSelectionChange?: (selectedIds: string[]) => void;
}

/**
 * The ONLY module in CoreStudio v2 allowed to import from `@excalidraw/*`.
 * Uses strictly public Excalidraw APIs (zero deep internal path coupling).
 */
export const CanvasAdapter: React.FC<CanvasAdapterProps> = ({
  client,
  snapshot,
  remoteSceneVersion,
  locateSignal,
  onSceneChange,
  onViewportChange,
  onSelectionChange,
}) => {
  const apiRef = useRef<ExcalidrawImperativeAPI | null>(null);
  const loaderRef = useRef<BinaryImageLoader | null>(null);
  const recordsRef = useRef<ImageRecordMap>(snapshot.imageRecords);
  const applyingRemoteRef = useRef(false);
  const lastSignatureRef = useRef<string>("");
  const lastSelectionKeyRef = useRef<string>("");

  recordsRef.current = snapshot.imageRecords;

  // Initial data captured once per project mount (component is keyed by projectId)
  const initialData = useMemo<ExcalidrawInitialDataState>(
    () => ({
      elements: snapshot.scene.elements as unknown as ExcalidrawElement[],
      appState: {
        ...(snapshot.scene.appState as Partial<AppState>),
        collaborators: new Map(),
      },
      files: {},
      scrollToContent: snapshot.scene.elements.some((e) => !e.isDeleted),
    }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [snapshot.projectId],
  );

  // Set up binary adaptive image loader per project
  useEffect(() => {
    const loader = new BinaryImageLoader(
      client,
      snapshot.projectId,
      () => apiRef.current,
      () => recordsRef.current,
    );
    loaderRef.current = loader;
    loader.schedule(20);
    return () => {
      loader.dispose();
      if (loaderRef.current === loader) loaderRef.current = null;
    };
  }, [client, snapshot.projectId]);

  // Re-trigger image loader whenever imageRecords update
  useEffect(() => {
    loaderRef.current?.schedule(30);
  }, [snapshot.imageRecords]);

  // Apply authoritative remote WebSocket scene updates without pushing undo entries
  useEffect(() => {
    if (remoteSceneVersion === 0) return;
    const api = apiRef.current;
    if (!api) return;
    applyingRemoteRef.current = true;
    try {
      api.updateScene({
        elements: snapshot.scene.elements as unknown as ExcalidrawElement[],
        captureUpdate: CaptureUpdateAction.NEVER,
      });
      loaderRef.current?.schedule(20);
    } finally {
      setTimeout(() => {
        applyingRemoteRef.current = false;
      }, 0);
    }
  }, [remoteSceneVersion, snapshot.scene.elements]);

  // Smooth viewport focus on locate signal
  useEffect(() => {
    if (!locateSignal) return;
    const api = apiRef.current;
    if (!api) return;
    const live = (api.getSceneElements() as readonly SceneElement[]).filter(
      (el) => !el.isDeleted,
    );
    const target = locateSignal.elementId
      ? live.find((el) => el.id === locateSignal.elementId)
      : locateSignal.fileId
      ? live.find((el) => el.type === "image" && el.fileId === locateSignal.fileId)
      : null;
    if (!target) return;

    const pad = 80;
    api.setViewport({
      target: [
        target.x - pad,
        target.y - pad,
        target.x + target.width + pad,
        target.y + target.height + pad,
      ],
      fit: "scale-down",
      animation: { duration: 240 },
    });
    api.updateScene({
      appState: { selectedElementIds: { [target.id]: true } },
      captureUpdate: CaptureUpdateAction.NEVER,
    });
  }, [locateSignal]);

  const handleChange = useCallback(
    (elements: readonly ExcalidrawElement[], appState: AppState) => {
      const selectedIds = Object.keys(appState.selectedElementIds || {}).filter(
        (id) => appState.selectedElementIds[id],
      );
      const selKey = selectedIds.join(",");
      if (selKey !== lastSelectionKeyRef.current) {
        lastSelectionKeyRef.current = selKey;
        onSelectionChange?.(selectedIds);
      }

      onViewportChange({
        scrollX: appState.scrollX,
        scrollY: appState.scrollY,
        zoom: appState.zoom?.value || 1,
        width: appState.width || 1280,
        height: appState.height || 800,
        selectedElementIds: selectedIds,
      });

      if (applyingRemoteRef.current) return;

      // Cheap change signature based on element count + version sum
      let versionSum = 0;
      for (let i = 0; i < elements.length; i += 1) {
        versionSum += (elements[i].version || 0) + (elements[i].versionNonce || 0);
      }
      const sig = `${elements.length}:${versionSum}`;
      if (sig !== lastSignatureRef.current) {
        lastSignatureRef.current = sig;
        onSceneChange(elements as unknown as SceneElement[], {
          viewBackgroundColor: appState.viewBackgroundColor,
          gridModeEnabled: appState.gridModeEnabled,
        });
        loaderRef.current?.schedule(40);
      }
    },
    [onSceneChange, onSelectionChange, onViewportChange],
  );

  const handleScrollChange = useCallback(() => {
    loaderRef.current?.schedule(60);
  }, []);

  // Zero-glue native image paste/drop upload directly into Kernel binary asset pipeline
  const handleGenerateIdForFile = useCallback(
    async (file: File) => {
      const record = await client.uploadImageBlob(
        snapshot.projectId,
        file,
        file.name,
      );
      recordsRef.current = {
        ...recordsRef.current,
        [record.fileId]: record,
      };
      return record.fileId;
    },
    [client, snapshot.projectId],
  );

  const renderEmbeddable = useCallback(
    (element: { link?: string | null; customData?: Record<string, unknown> }) => {
      const link = element.link ?? "";
      if (link.startsWith(PRESENTATION_PREFIX)) {
        const assetRef = decodeURIComponent(
          link.slice(PRESENTATION_PREFIX.length),
        );
        const title =
          typeof element.customData?.presentationName === "string"
            ? element.customData.presentationName
            : assetRef;
        return (
          <iframe
            title={title}
            src={client.presentationUrl(snapshot.projectId, assetRef)}
            sandbox="allow-scripts allow-forms allow-popups"
            style={{
              width: "100%",
              height: "100%",
              border: "none",
              borderRadius: 10,
              background: "#ffffff",
            }}
          />
        );
      }
      if (link === NOTE_LINK) {
        const md =
          typeof element.customData?.markdown === "string"
            ? element.customData.markdown
            : "";
        const title =
          typeof element.customData?.title === "string"
            ? element.customData.title
            : "Markdown Note";
        return (
          <div className="v2-note-card">
            <div className="v2-note-card__header">{title}</div>
            <pre className="v2-note-card__body">{md}</pre>
          </div>
        );
      }
      return null;
    },
    [client, snapshot.projectId],
  );

  const uiOptions = useMemo(
    () => ({
      defaultSidebar: false,
      canvasActions: {
        clearCanvas: false,
        loadScene: false,
        saveToActiveFile: false,
        export: false as const,
      },
    }),
    [],
  );

  return (
    <div className="v2-canvas-host">
      <Excalidraw
        key={snapshot.projectId}
        initialData={initialData}
        onExcalidrawAPI={(api) => {
          apiRef.current = api;
          loaderRef.current?.schedule(10);
        }}
        onChange={handleChange}
        onScrollChange={handleScrollChange}
        generateIdForFile={handleGenerateIdForFile}
        renderEmbeddable={renderEmbeddable}
        validateEmbeddable={(url) =>
          url.startsWith(PRESENTATION_PREFIX) || url === NOTE_LINK
        }
        UIOptions={uiOptions}
        langCode="zh-CN"
        autoFocus
      />
    </div>
  );
};
