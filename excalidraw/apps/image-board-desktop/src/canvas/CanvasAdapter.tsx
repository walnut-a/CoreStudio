import React, {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type RefObject,
} from "react";
import { createPortal } from "react-dom";
import { CaptureUpdateAction, Excalidraw } from "@excalidraw/excalidraw";
import type { ExcalidrawElement, FileId } from "@excalidraw/element/types";
import type {
  AppState,
  BinaryFiles,
  DataURL,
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
import { renderSafeMarkdown } from "../workspace/markdownRender";
import { BinaryImageLoader } from "./binaryImageLoader";
import {
  CanvasFileHudOverlay,
  extractCanvasFileOverlayItems,
  getSelectionOverlayBounds,
  type CanvasViewportSnapshot,
} from "./CanvasFileHudOverlay";
import { ExcalidrawThemeTokenBridge } from "./ExcalidrawThemeTokenBridge";
import ProjectCanvasToolbar from "./ProjectCanvasToolbar";
import ProjectImageExportDialog, {
  type SaveExportPayload,
} from "./ProjectImageExportDialog";

const PRESENTATION_PREFIX = "corestudio-presentation://";
const NOTE_LINK = "corestudio-note://markdown";

const HtmlEmbedCard: React.FC<{
  title: string;
  src: string;
  reloadNonce: number;
}> = ({ title, src, reloadNonce }) => (
  <div className="v2-html-card v2-html-card--frameless">
    <iframe
      key={reloadNonce}
      title={title}
      src={src}
      sandbox="allow-scripts allow-forms allow-popups"
      className="v2-html-card__frame"
    />
  </div>
);

const MarkdownEmbedCard: React.FC<{
  markdown: string;
  editing: boolean;
  onStartEdit: () => void;
  onFinishEdit: (nextText: string) => void;
}> = ({ markdown, editing, onStartEdit, onFinishEdit }) => {
  const [draft, setDraft] = useState(markdown);

  useEffect(() => {
    if (!editing) setDraft(markdown);
  }, [editing, markdown]);

  const html = useMemo(() => renderSafeMarkdown(markdown), [markdown]);

  return (
    <div
      className="v2-note-card v2-note-card--frameless"
      onDoubleClick={(e) => {
        e.stopPropagation();
        onStartEdit();
      }}
    >
      {editing ? (
        <textarea
          className="v2-note-card__editor"
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          onBlur={() => onFinishEdit(draft)}
          onKeyDown={(e) => {
            e.stopPropagation();
            if (e.key === "Escape") {
              setDraft(markdown);
              onFinishEdit(markdown);
            }
          }}
          autoFocus
        />
      ) : (
        <div
          className="v2-note-card__rendered v2-markdown-body"
          dangerouslySetInnerHTML={{ __html: html }}
        />
      )}
    </div>
  );
};

async function blobToDataUrl(blob: Blob): Promise<DataURL> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result as DataURL);
    reader.onerror = () => reject(reader.error ?? new Error("Failed to read blob"));
    reader.readAsDataURL(blob);
  });
}

export interface CanvasAdapterProps {
  client: KernelHttpClient;
  snapshot: ProjectSnapshotPayload;
  theme: "light" | "dark";
  appRootRef: RefObject<HTMLElement | null>;
  wheelZoomSensitivity?: number;
  remoteSceneVersion: number;
  locateSignal: {
    seq: number;
    elementId?: string;
    fileId?: string;
    force?: boolean;
  } | null;
  fitSignal?: number;
  exportSignal?: number;
  shapeInspectorHost: HTMLDivElement | null;
  onToggleComposer: () => void;
  onInspect: () => void;
  onSceneChange: (
    elements: SceneElement[],
    appState?: Record<string, unknown>,
  ) => void;
  onViewportChange: (viewport: ClientViewportState) => void;
  onSelectionChange?: (selectedIds: string[]) => void;
  onQuickLookElements?: (elementIds: string[]) => void;
  onSplitElements?: (elementIds: string[]) => void;
  onNotice?: (message: string) => void;
}

/**
 * The ONLY directory in CoreStudio v2 allowed to import from `@excalidraw/*`.
 * Hosts native ProjectCanvasToolbar (ZoomMenu/UndoRedo/Minimap), ExcalidrawThemeTokenBridge,
 * ProjectImageExportDialog, CanvasFileHudOverlay, and pure binary 3-tier image streaming.
 */
export const CanvasAdapter: React.FC<CanvasAdapterProps> = ({
  client,
  snapshot,
  theme,
  appRootRef,
  wheelZoomSensitivity = 1,
  remoteSceneVersion,
  locateSignal,
  fitSignal = 0,
  exportSignal = 0,
  shapeInspectorHost,
  onToggleComposer,
  onInspect,
  onSceneChange,
  onViewportChange,
  onSelectionChange,
  onQuickLookElements,
  onSplitElements,
  onNotice,
}) => {
  const apiRef = useRef<ExcalidrawImperativeAPI | null>(null);
  const loaderRef = useRef<BinaryImageLoader | null>(null);
  const recordsRef = useRef<ImageRecordMap>(snapshot.imageRecords);
  const applyingRemoteRef = useRef(false);
  const lastSignatureRef = useRef<string>("");
  const lastSelectionKeyRef = useRef<string>("");
  const lastHudSigRef = useRef<string>("");

  const [reloadNonces, setReloadNonces] = useState<Record<string, number>>({});
  const [editingMarkdownId, setEditingMarkdownId] = useState<string | null>(null);
  const [hudState, setHudState] = useState<{
    items: ReturnType<typeof extractCanvasFileOverlayItems>;
    viewport: CanvasViewportSnapshot | null;
    selectedIds: string[];
    selectionBounds: ReturnType<typeof getSelectionOverlayBounds>;
  }>({
    items: [],
    viewport: null,
    selectedIds: [],
    selectionBounds: null,
  });

  recordsRef.current = snapshot.imageRecords;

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

  useEffect(() => {
    loaderRef.current?.schedule(30);
  }, [snapshot.imageRecords]);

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

  // Fit-to-content trigger from WorkbenchTopbar menu
  useEffect(() => {
    if (fitSignal <= 0) return;
    const api = apiRef.current;
    if (!api) return;
    const live = api.getSceneElements().filter((el) => !el.isDeleted);
    if (live.length === 0) return;
    let minX = Infinity;
    let minY = Infinity;
    let maxX = -Infinity;
    let maxY = -Infinity;
    for (const el of live) {
      minX = Math.min(minX, el.x);
      minY = Math.min(minY, el.y);
      maxX = Math.max(maxX, el.x + el.width);
      maxY = Math.max(maxY, el.y + el.height);
    }
    const pad = 64;
    api.setViewport({
      target: [minX - pad, minY - pad, maxX + pad, maxY + pad],
      fit: "scale-down",
      animation: { duration: 220 },
    });
  }, [fitSignal]);

  // Image export dialog trigger from WorkbenchTopbar menu
  useEffect(() => {
    if (exportSignal <= 0) return;
    const api = apiRef.current;
    if (!api) return;
    api.updateScene({
      appState: { openDialog: { name: "imageExport" } },
      captureUpdate: CaptureUpdateAction.NEVER,
    });
  }, [exportSignal]);

  // Smart anti-shake locate: avoid jittering viewport if target is already comfortably in view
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

    const appState = api.getAppState();
    const curZoom = appState.zoom?.value || 1;
    const viewLeft = -(appState.scrollX || 0);
    const viewTop = -(appState.scrollY || 0);
    const viewRight = viewLeft + (appState.width || 1280) / curZoom;
    const viewBottom = viewTop + (appState.height || 800) / curZoom;
    const margin = 40 / curZoom;
    const alreadyVisible =
      !locateSignal.force &&
      target.x >= viewLeft + margin &&
      target.y >= viewTop + margin &&
      target.x + target.width <= viewRight - margin &&
      target.y + target.height <= viewBottom - margin &&
      target.width * curZoom >= 64;

    if (!alreadyVisible) {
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
    }
    api.updateScene({
      appState: { selectedElementIds: { [target.id]: true } },
      captureUpdate: CaptureUpdateAction.NEVER,
    });
  }, [locateSignal]);

  const handleChange = useCallback(
    (elements: readonly ExcalidrawElement[], appState: AppState) => {
      const sceneEls = elements as unknown as SceneElement[];
      const nextZoom = appState.zoom?.value || 1;
      const selectedIds = Object.keys(appState.selectedElementIds || {}).filter(
        (id) => appState.selectedElementIds[id],
      );
      const selKey = selectedIds.join(",");
      if (selKey !== lastSelectionKeyRef.current) {
        lastSelectionKeyRef.current = selKey;
        onSelectionChange?.(selectedIds);
      }

      const items = extractCanvasFileOverlayItems(sceneEls);
      const selectionBounds = getSelectionOverlayBounds(sceneEls, selectedIds);
      const viewportSnap: CanvasViewportSnapshot = {
        scrollX: Math.round(appState.scrollX * 10) / 10,
        scrollY: Math.round(appState.scrollY * 10) / 10,
        zoom: Math.round(nextZoom * 1000) / 1000,
        offsetLeft: Math.round(appState.offsetLeft || 0),
        offsetTop: Math.round(appState.offsetTop || 0),
        width: Math.round(appState.width || 1280),
        height: Math.round(appState.height || 800),
      };
      const itemsSig = items
        .map((it) => `${it.id}:${Math.round(it.x)},${Math.round(it.y)},${Math.round(it.width)},${Math.round(it.height)}`)
        .join(";");
      const boundsSig = selectionBounds
        ? `${Math.round(selectionBounds.x)},${Math.round(selectionBounds.y)},${Math.round(selectionBounds.width)},${Math.round(selectionBounds.height)}`
        : "";
      const hudSig = `${itemsSig}|${boundsSig}|${selKey}|${viewportSnap.scrollX},${viewportSnap.scrollY},${viewportSnap.zoom},${viewportSnap.offsetLeft},${viewportSnap.offsetTop},${viewportSnap.width},${viewportSnap.height}`;
      if (hudSig !== lastHudSigRef.current) {
        lastHudSigRef.current = hudSig;
        setHudState({
          items,
          viewport: viewportSnap,
          selectedIds,
          selectionBounds,
        });
      }

      onViewportChange({
        scrollX: appState.scrollX,
        scrollY: appState.scrollY,
        zoom: nextZoom,
        width: appState.width || 1280,
        height: appState.height || 800,
        selectedElementIds: selectedIds,
      });

      if (applyingRemoteRef.current) return;

      let versionSum = 0;
      for (let i = 0; i < elements.length; i += 1) {
        versionSum += (elements[i].version || 0) + (elements[i].versionNonce || 0);
      }
      const sig = `${elements.length}:${versionSum}`;
      if (sig !== lastSignatureRef.current) {
        lastSignatureRef.current = sig;
        onSceneChange(sceneEls, {
          viewBackgroundColor: appState.viewBackgroundColor,
          gridModeEnabled: appState.gridModeEnabled,
        });
        loaderRef.current?.schedule(40);
      }
    },
    [onSceneChange, onSelectionChange, onViewportChange],
  );

  const handleScrollChange = useCallback(
    (scrollX: number, scrollY: number, zoom: { value: number }) => {
      loaderRef.current?.schedule(60);
      const api = apiRef.current;
      if (!api) return;
      const appState = api.getAppState();
      setHudState((prev) =>
        prev.items.length || prev.selectionBounds
          ? {
              ...prev,
              viewport: {
                scrollX,
                scrollY,
                zoom: zoom.value,
                offsetLeft: appState.offsetLeft || 0,
                offsetTop: appState.offsetTop || 0,
                width: appState.width || 1280,
                height: appState.height || 800,
              },
            }
          : prev,
      );
    },
    [],
  );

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

  const prepareImageExportFiles = useCallback(
    async (
      elements: readonly ExcalidrawElement[],
      existingFiles: BinaryFiles,
    ): Promise<BinaryFiles> => {
      const next: BinaryFiles = { ...existingFiles };
      for (const el of elements) {
        if (el.isDeleted || el.type !== "image" || !el.fileId) continue;
        try {
          const { blob, mimeType } = await client.fetchAssetBlob(
            snapshot.projectId,
            el.fileId,
            "original",
          );
          const dataURL = await blobToDataUrl(blob);
          next[el.fileId as FileId] = {
            id: el.fileId as FileId,
            mimeType: mimeType as BinaryFiles[string]["mimeType"],
            dataURL,
            created: Date.now(),
          };
        } catch {
          // Keep existing loaded rendition if original unavailable
        }
      }
      return next;
    },
    [client, snapshot.projectId],
  );

  const saveProjectImageExport = useCallback(
    async ({ format, name, bytes }: SaveExportPayload) => {
      const safeName = `${name || snapshot.meta.name || "corestudio"}.${format}`;
      const native = window.corestudioHost;
      if (native?.saveFile) {
        const savedPath = await native.saveFile({
          defaultName: safeName,
          data: bytes,
          filters: [
            {
              name: format.toUpperCase(),
              extensions: [format],
            },
          ],
        });
        if (savedPath) onNotice?.(`已导出图片：${safeName}`);
        return;
      }
      const url = URL.createObjectURL(
        new Blob([bytes.slice()], {
          type: format === "svg" ? "image/svg+xml" : "image/png",
        }),
      );
      const a = document.createElement("a");
      a.href = url;
      a.download = safeName;
      a.click();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    },
    [onNotice, snapshot.meta.name],
  );

  const updateMarkdownElement = useCallback((elementId: string, nextText: string) => {
    const api = apiRef.current;
    if (!api) return;
    const all = api.getSceneElementsIncludingDeleted();
    const updated = all.map((el) =>
      el.id === elementId
        ? {
            ...el,
            version: (el.version ?? 1) + 1,
            versionNonce: Math.floor(Math.random() * 2_000_000_000),
            updated: Date.now(),
            customData: { ...(el.customData ?? {}), markdown: nextText },
          }
        : el,
    );
    api.updateScene({
      elements: updated,
      captureUpdate: CaptureUpdateAction.IMMEDIATELY,
    });
  }, []);

  const renderEmbeddable = useCallback(
    (element: {
      id: string;
      link?: string | null;
      customData?: Record<string, unknown>;
    }) => {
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
          <HtmlEmbedCard
            title={title}
            src={client.presentationUrl(snapshot.projectId, assetRef)}
            reloadNonce={reloadNonces[element.id] ?? 0}
          />
        );
      }
      if (link === NOTE_LINK) {
        const md =
          typeof element.customData?.markdown === "string"
            ? element.customData.markdown
            : "";
        return (
          <MarkdownEmbedCard
            markdown={md}
            editing={editingMarkdownId === element.id}
            onStartEdit={() => setEditingMarkdownId(element.id)}
            onFinishEdit={(next) => {
              updateMarkdownElement(element.id, next);
              setEditingMarkdownId((cur) => (cur === element.id ? null : cur));
            }}
          />
        );
      }
      return null;
    },
    [client, editingMarkdownId, reloadNonces, snapshot.projectId, updateMarkdownElement],
  );

  const renderSelectedShapeActions = useCallback(
    ({
      selectedShapeActions,
      shouldRenderSelectedShapeActions,
    }: {
      selectedShapeActions: React.ReactNode;
      fullSelectedShapeActions: React.ReactNode;
      shouldRenderSelectedShapeActions: boolean;
    }) => {
      if (
        !shapeInspectorHost ||
        !shouldRenderSelectedShapeActions ||
        !selectedShapeActions
      ) {
        return null;
      }
      return createPortal(
        <div className="excalidraw v2-shape-inspector-portal">
          {selectedShapeActions}
        </div>,
        shapeInspectorHost,
      );
    },
    [shapeInspectorHost],
  );

  const uiOptions = useMemo(
    () => ({
      defaultSidebar: false,
      defaultToolbar: false,
      getFormFactor: () => "desktop" as const,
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
        name={snapshot.meta.name}
        theme={theme}
        wheelZoomSensitivity={wheelZoomSensitivity}
        initialData={initialData}
        onExcalidrawAPI={(api) => {
          apiRef.current = api;
          loaderRef.current?.schedule(10);
        }}
        onChange={handleChange}
        onScrollChange={handleScrollChange}
        onCopyAsPng={prepareImageExportFiles}
        generateIdForFile={handleGenerateIdForFile}
        renderEmbeddable={renderEmbeddable}
        renderSelectedShapeActions={renderSelectedShapeActions}
        validateEmbeddable={(url) =>
          url.startsWith(PRESENTATION_PREFIX) || url === NOTE_LINK
        }
        UIOptions={uiOptions}
        langCode="zh-CN"
        autoFocus
      >
        <ProjectCanvasToolbar onGenerate={onToggleComposer} />
        <ProjectImageExportDialog
          prepareFiles={prepareImageExportFiles}
          save={saveProjectImageExport}
          onError={(err) =>
            onNotice?.(err instanceof Error ? err.message : String(err))
          }
        />
        <ExcalidrawThemeTokenBridge targetRef={appRootRef} />
      </Excalidraw>

      <CanvasFileHudOverlay
        items={hudState.items}
        viewport={hudState.viewport}
        selectedIds={hudState.selectedIds}
        selectionBounds={hudState.selectionBounds}
        editingMarkdownId={editingMarkdownId}
        onQuickLook={(ids) => onQuickLookElements?.(ids)}
        onOpenAlongside={(ids) => onSplitElements?.(ids)}
        onReloadHtml={(id) =>
          setReloadNonces((prev) => ({ ...prev, [id]: (prev[id] ?? 0) + 1 }))
        }
        onToggleEditMarkdown={(id) =>
          setEditingMarkdownId((cur) => (cur === id ? null : id))
        }
        onInspect={onInspect}
      />
    </div>
  );
};
