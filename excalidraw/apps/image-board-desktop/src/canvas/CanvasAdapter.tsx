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
  ImageRecord,
  ImageRecordMap,
  ProjectSnapshotPayload,
  SceneElement,
} from "../client/types";
import { CoreStudioHelpHeader } from "../ui/CoreStudioHelp";
import { copy, DESKTOP_LANG_CODE } from "../ui/copy";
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

type HtmlViewportMode = "auto" | "desktop" | "slides" | "phone";

const HTML_VIEWPORT_WIDTH: Record<HtmlViewportMode, string> = {
  auto: "100%",
  desktop: "1280px",
  slides: "100%",
  phone: "390px",
};

const HtmlEmbedCard: React.FC<{
  title: string;
  src: string;
  reloadNonce: number;
  interacting: boolean;
  viewportMode: HtmlViewportMode;
  onEnterInteract: () => void;
  onExitInteract: () => void;
  onChangeViewport: (mode: HtmlViewportMode) => void;
}> = ({
  title,
  src,
  reloadNonce,
  interacting,
  viewportMode,
  onEnterInteract,
  onExitInteract,
  onChangeViewport,
}) => (
  <div
    className={`v2-html-card v2-html-card--frameless ${
      interacting ? "is-interacting" : "is-preview"
    }`}
    onDoubleClick={(e) => {
      if (!interacting) {
        e.stopPropagation();
        onEnterInteract();
      }
    }}
  >
    {interacting && (
      <div
        className="v2-html-card__interact-bar"
        onPointerDown={(e) => e.stopPropagation()}
      >
        <div className="v2-html-card__viewports" role="group" aria-label={copy.htmlPresentation.viewport}>
          {(["auto", "desktop", "slides", "phone"] as const).map((mode) => (
            <button
              key={mode}
              type="button"
              className={viewportMode === mode ? "is-active" : ""}
              onClick={() => onChangeViewport(mode)}
            >
              {copy.htmlPresentation.viewports[mode]}
            </button>
          ))}
        </div>
        <button
          type="button"
          className="v2-html-card__exit-btn"
          onClick={onExitInteract}
        >
          退出 (Esc)
        </button>
      </div>
    )}
    <div
      className={`v2-html-card__stage v2-html-card__stage--${viewportMode}`}
    >
      <iframe
        key={reloadNonce}
        title={title}
        src={src}
        sandbox="allow-scripts allow-forms allow-popups"
        className="v2-html-card__frame"
        style={{
          width: HTML_VIEWPORT_WIDTH[viewportMode],
          pointerEvents: interacting ? "auto" : "none",
        }}
      />
    </div>
    {!interacting && (
      <div className="v2-html-card__preview-hint" aria-hidden="true">
        {copy.htmlPresentation.doubleClickHint}
      </div>
    )}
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
  gridToggleSignal?: number;
  helpSignal?: number;
  composerOpen?: boolean;
  shapeInspectorHost: HTMLDivElement | null;
  onImageRecordAdded?: (record: ImageRecord) => void;
  onCroppingChange?: (cropping: boolean) => void;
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
  gridToggleSignal = 0,
  helpSignal = 0,
  composerOpen = false,
  shapeInspectorHost,
  onImageRecordAdded,
  onCroppingChange,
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
  const [interactingHtmlId, setInteractingHtmlId] = useState<string | null>(null);
  const [htmlViewports, setHtmlViewports] = useState<Record<string, HtmlViewportMode>>({});
  const [isImageCropping, setIsImageCropping] = useState(false);
  const [fileSelected, setFileSelected] = useState(false);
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

  // Grid mode toggle trigger from WorkbenchTopbar menu
  useEffect(() => {
    if (gridToggleSignal <= 0) return;
    const api = apiRef.current;
    if (!api) return;
    const cur = Boolean(api.getAppState().gridModeEnabled);
    api.updateScene({
      appState: { gridModeEnabled: !cur },
      captureUpdate: CaptureUpdateAction.NEVER,
    });
  }, [gridToggleSignal]);

  // Help / Shortcuts dialog trigger from WorkbenchTopbar menu
  useEffect(() => {
    if (helpSignal <= 0) return;
    const api = apiRef.current;
    if (!api) return;
    api.updateScene({
      appState: { openDialog: { name: "help" } },
      captureUpdate: CaptureUpdateAction.NEVER,
    });
  }, [helpSignal]);

  const finishImageCropping = useCallback(() => {
    const api = apiRef.current;
    if (!api?.getAppState().croppingElementId) return;
    api.updateScene({
      appState: { croppingElementId: null },
      captureUpdate: CaptureUpdateAction.IMMEDIATELY,
    });
    setIsImageCropping(false);
  }, []);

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
      const nextCropping = Boolean(appState.croppingElementId);
      setIsImageCropping((prev) => {
        if (prev !== nextCropping) {
          onCroppingChange?.(nextCropping);
        }
        return nextCropping;
      });

      const selectedIds = Object.keys(appState.selectedElementIds || {}).filter(
        (id) => appState.selectedElementIds[id],
      );
      const nextFileSelected =
        selectedIds.length > 0 &&
        selectedIds.every((id) => {
          const el = sceneEls.find((e) => !e.isDeleted && e.id === id);
          if (!el) return false;
          if (el.type === "image" && typeof el.fileId === "string") return true;
          if (el.type === "embeddable") {
            const link = String(el.link ?? "");
            return link.startsWith(PRESENTATION_PREFIX) || link === NOTE_LINK;
          }
          return false;
        });
      setFileSelected((prev) =>
        prev === nextFileSelected ? prev : nextFileSelected,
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
      onImageRecordAdded?.(record);
      return record.fileId;
    },
    [client, onImageRecordAdded, snapshot.projectId],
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

  // Exit HTML interactive mode on Escape or when selection leaves the active card
  useEffect(() => {
    if (!interactingHtmlId) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        setInteractingHtmlId(null);
      }
    };
    window.addEventListener("keydown", onKeyDown, true);
    return () => window.removeEventListener("keydown", onKeyDown, true);
  }, [interactingHtmlId]);

  useEffect(() => {
    if (
      interactingHtmlId &&
      !hudState.selectedIds.includes(interactingHtmlId)
    ) {
      setInteractingHtmlId(null);
    }
  }, [hudState.selectedIds, interactingHtmlId]);

  // Support dropping local .html / .htm / .md / .markdown files from Finder directly onto the canvas
  const handleCanvasDropCapture = useCallback(
    async (e: React.DragEvent<HTMLDivElement>) => {
      const files = Array.from(e.dataTransfer?.files ?? []);
      const docFiles = files.filter((f) => /\.(html?|md|markdown)$/i.test(f.name));
      if (!docFiles.length) return;
      e.preventDefault();
      e.stopPropagation();
      const api = apiRef.current;
      if (!api) return;
      const appState = api.getAppState();
      const zoom = appState.zoom?.value || 1;
      const baseX =
        (e.clientX - (appState.offsetLeft || 0)) / zoom - (appState.scrollX || 0);
      const baseY =
        (e.clientY - (appState.offsetTop || 0)) / zoom - (appState.scrollY || 0);

      const created: SceneElement[] = [];
      let offset = 0;
      for (const file of docFiles) {
        try {
          const text = await file.text();
          const now = Date.now();
          const id = `drop-${now.toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
          if (/\.html?$/i.test(file.name)) {
            const uploaded = await client.uploadHtmlPresentation(
              snapshot.projectId,
              text,
              file.name,
            );
            created.push({
              id,
              type: "embeddable",
              x: Math.round(baseX - 480 + offset),
              y: Math.round(baseY - 300 + offset),
              width: 960,
              height: 600,
              angle: 0,
              strokeColor: "transparent",
              backgroundColor: "transparent",
              fillStyle: "solid",
              strokeWidth: 1,
              strokeStyle: "solid",
              roughness: 0,
              opacity: 100,
              groupIds: [],
              frameId: null,
              roundness: null,
              seed: Math.floor(Math.random() * 2_000_000_000),
              version: 1,
              versionNonce: Math.floor(Math.random() * 2_000_000_000),
              isDeleted: false,
              boundElements: null,
              updated: now,
              link: `${PRESENTATION_PREFIX}${encodeURIComponent(uploaded.assetRef)}`,
              locked: false,
              customData: {
                presentationName: uploaded.name,
                size: uploaded.size,
              },
            });
            onNotice?.(`已导入 HTML 演示：${uploaded.name}`);
          } else {
            created.push({
              id,
              type: "embeddable",
              x: Math.round(baseX - 240 + offset),
              y: Math.round(baseY - 180 + offset),
              width: 480,
              height: 360,
              angle: 0,
              strokeColor: "transparent",
              backgroundColor: "transparent",
              fillStyle: "solid",
              strokeWidth: 1,
              strokeStyle: "solid",
              roughness: 0,
              opacity: 100,
              groupIds: [],
              frameId: null,
              roundness: null,
              seed: Math.floor(Math.random() * 2_000_000_000),
              version: 1,
              versionNonce: Math.floor(Math.random() * 2_000_000_000),
              isDeleted: false,
              boundElements: null,
              updated: now,
              link: NOTE_LINK,
              locked: false,
              customData: {
                title: file.name.replace(/\.(md|markdown)$/i, ""),
                markdown: text,
              },
            });
            onNotice?.(`已导入 Markdown 笔记：${file.name}`);
          }
          offset += 36;
        } catch (err) {
          onNotice?.(err instanceof Error ? err.message : String(err));
        }
      }

      if (created.length > 0) {
        const existing = api.getSceneElementsIncludingDeleted();
        const nextElements = [
          ...existing,
          ...(created as unknown as ExcalidrawElement[]),
        ];
        api.updateScene({
          elements: nextElements,
          appState: {
            selectedElementIds: Object.fromEntries(created.map((c) => [c.id, true])),
          },
          captureUpdate: CaptureUpdateAction.IMMEDIATELY,
        });
      }
    },
    [client, onNotice, snapshot.projectId],
  );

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
            interacting={interactingHtmlId === element.id}
            viewportMode={htmlViewports[element.id] ?? "auto"}
            onEnterInteract={() => setInteractingHtmlId(element.id)}
            onExitInteract={() =>
              setInteractingHtmlId((cur) => (cur === element.id ? null : cur))
            }
            onChangeViewport={(mode) =>
              setHtmlViewports((prev) => ({ ...prev, [element.id]: mode }))
            }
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
    [
      client,
      editingMarkdownId,
      htmlViewports,
      interactingHtmlId,
      reloadNonces,
      snapshot.projectId,
      updateMarkdownElement,
    ],
  );

  const renderSelectedShapeActions = useCallback(
    ({
      fullSelectedShapeActions,
      shouldRenderSelectedShapeActions,
    }: {
      selectedShapeActions: React.ReactNode;
      fullSelectedShapeActions: React.ReactNode;
      shouldRenderSelectedShapeActions: boolean;
    }) => {
      if (
        !shapeInspectorHost ||
        !shouldRenderSelectedShapeActions ||
        !fullSelectedShapeActions
      ) {
        return null;
      }
      return createPortal(
        <div className="excalidraw v2-shape-inspector-portal">
          {fullSelectedShapeActions}
        </div>,
        shapeInspectorHost,
      );
    },
    [shapeInspectorHost],
  );

  // Authentic v1 rule: let Excalidraw's FULL native left editing/property panel render
  // whenever drawing tools or non-media shapes are active OR during image cropping!
  // Only hijack renderSelectedShapeActions when a media file (image/HTML/MD) is selected
  // (where `.canvas-inspector` hosts `fullSelectedShapeActions` inside collapsible "元素操作").
  const useNativeShapeActions =
    (!fileSelected && !composerOpen) || isImageCropping;

  const uiOptions = useMemo(
    () => ({
      defaultSidebar: false,
      defaultToolbar: false,
      getFormFactor: () => "desktop" as const,
      helpDialogHeader: <CoreStudioHelpHeader locale={DESKTOP_LANG_CODE} />,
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
    <div
      className="v2-canvas-host"
      onDropCapture={(e) => void handleCanvasDropCapture(e)}
    >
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
        renderSelectedShapeActions={
          useNativeShapeActions ? undefined : renderSelectedShapeActions
        }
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

      {isImageCropping && (
        <div className="v2-crop-finish-bar" role="toolbar" aria-label={copy.elementActions.finishCrop}>
          <button
            type="button"
            className="image-board-button image-board-button--primary image-board-button--small"
            onClick={finishImageCropping}
          >
            {copy.elementActions.finishCrop}
          </button>
        </div>
      )}

      <CanvasFileHudOverlay
        items={hudState.items}
        viewport={hudState.viewport}
        selectedIds={hudState.selectedIds}
        selectionBounds={hudState.selectionBounds}
        editingMarkdownId={editingMarkdownId}
        interactingHtmlId={interactingHtmlId}
        onQuickLook={(ids) => onQuickLookElements?.(ids)}
        onOpenAlongside={(ids) => onSplitElements?.(ids)}
        onReloadHtml={(id) =>
          setReloadNonces((prev) => ({ ...prev, [id]: (prev[id] ?? 0) + 1 }))
        }
        onToggleInteractHtml={(id) =>
          setInteractingHtmlId((cur) => (cur === id ? null : id))
        }
        onToggleEditMarkdown={(id) =>
          setEditingMarkdownId((cur) => (cur === id ? null : id))
        }
        onInspect={onInspect}
      />
    </div>
  );
};
