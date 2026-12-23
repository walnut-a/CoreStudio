import React, {
  useCallback,
  useEffect,
  useLayoutEffect,
  useImperativeHandle,
  useMemo,
  useRef,
  useState,
  type RefObject,
} from "react";
import { createPortal } from "react-dom";
import { CaptureUpdateAction, Excalidraw } from "@excalidraw/excalidraw";
import { copyToClipboard, type ClipboardData } from "@excalidraw/excalidraw/clipboard";
import { dataURLToFile } from "@excalidraw/excalidraw/data/blob";
import { getNonDeletedElements } from "@excalidraw/element";
import type { ExcalidrawElement, FileId } from "@excalidraw/element/types";
import type {
  AppState,
  BinaryFiles,
  ExcalidrawImperativeAPI,
  ExcalidrawInitialDataState,
} from "@excalidraw/excalidraw/types";
import type { KernelHttpClient } from "../client/kernelClient";
import type {
  ClientViewportState,
  LinkedDirectorySnapshot,
  ImageRecord,
  ImageRecordMap,
  ProjectSnapshotPayload,
  SceneElement,
} from "../client/types";
import { CoreStudioHelpHeader } from "../ui/CoreStudioHelp";
import { copy, DESKTOP_LANG_CODE } from "../ui/copy";
import { cardOf, htmlCard, imageCard, noteCard, textFileKind } from "../../kernel/cards";
import { PresentationFrame } from "../workspace/PresentationFrame";
import { MarkdownBody } from "../workspace/MarkdownBody";
import { originalFiles } from "./originalFiles";
import { linkedDocumentDrop } from "./documentDrop";
import { isDocumentFile } from "../../documentEntry";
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

type HtmlViewportMode = "auto" | "desktop" | "slides" | "phone";

const HTML_VIEWPORT_WIDTH: Record<HtmlViewportMode, string> = {
  auto: "100%",
  desktop: "1280px",
  slides: "100%",
  phone: "390px",
};

const HtmlEmbedCard: React.FC<{
  title: string;
  client: KernelHttpClient;
  projectId: string;
  asset: string;
  reloadNonce: number;
  interacting: boolean;
  viewportMode: HtmlViewportMode;
  onEnterInteract: () => void;
  onExitInteract: () => void;
  onChangeViewport: (mode: HtmlViewportMode) => void;
}> = ({
  title,
  client,
  projectId,
  asset,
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
      <PresentationFrame
        key={reloadNonce}
        title={title}
        client={client}
        projectId={projectId}
        asset={asset}
        onExit={interacting ? onExitInteract : undefined}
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

export const MarkdownEmbedCard: React.FC<{
  markdown: string;
  client: KernelHttpClient;
  projectId: string;
  documentBundle?: string;
  plainText: boolean;
  editing: boolean;
  onStartEdit: () => void;
  onChange: (text: string) => void;
  onFinishEdit: (commitText?: string) => void;
}> = ({ markdown, client, projectId, documentBundle, plainText, editing, onStartEdit, onChange, onFinishEdit }) => {
  const edit = useRef<{ original: string; latest: string } | null>(null);
  useLayoutEffect(() => {
    // A new value not echoed from this textarea is a new cancellation boundary.
    if (!editing || edit.current?.latest !== markdown) edit.current = null;
  }, [editing, markdown]);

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
          value={markdown}
          onChange={(e) => {
            const latest = e.target.value;
            edit.current = { original: edit.current?.original ?? markdown, latest };
            onChange(latest);
          }}
          onBlur={() => {
            const session = edit.current;
            edit.current = null;
            onFinishEdit(session && session.latest !== session.original ? session.latest : undefined);
          }}
          onKeyDown={(e) => {
            e.stopPropagation();
            if (e.key !== "Escape" || e.nativeEvent.isComposing || e.nativeEvent.keyCode === 229) return;
            const session = edit.current;
            edit.current = null;
            if (session && session.original !== markdown) onChange(session.original);
            onFinishEdit();
          }}
          autoFocus
        />
      ) : (
        <MarkdownBody
          inline={markdown}
          client={client}
          projectId={projectId}
          documentBundle={documentBundle}
          plainText={plainText}
          className="v2-note-card__rendered"
        />
      )}
    </div>
  );
};

type CanvasDrop = string | File | { folder: string };

export interface CanvasAdapterProps {
  client: KernelHttpClient;
  snapshot: ProjectSnapshotPayload;
  linked: LinkedDirectorySnapshot;
  theme: "light" | "dark";
  appRootRef: RefObject<HTMLElement | null>;
  wheelZoomSensitivity?: number;
  remoteSceneVersion: number;
  readOnly?: boolean;
  placeLinkedRef: RefObject<((ids: string[]) => void) | null>;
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
  onToggleComposer?: () => void;
  referenceHandle?: React.ReactNode;
  imageInfo: React.ReactNode;
  stylePopover: React.ReactNode;
  onSceneChange: (
    elements: SceneElement[],
    appState?: Record<string, unknown>,
  ) => void;
  onEditEnd: () => void;
  onRestoreFailure: () => void;
  onViewportChange: (viewport: ClientViewportState) => void;
  onSelectionChange?: (selectedIds: string[]) => void;
  onQuickLookElements?: (elementIds: string[]) => void;
  onSplitElements?: (elementIds: string[], below?: boolean) => void;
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
  linked: linkedSnapshot,
  theme,
  appRootRef,
  wheelZoomSensitivity = 0.0065,
  remoteSceneVersion,
  readOnly,
  placeLinkedRef,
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
  referenceHandle,
  imageInfo,
  stylePopover,
  onSceneChange,
  onEditEnd,
  onRestoreFailure,
  onViewportChange,
  onSelectionChange,
  onQuickLookElements,
  onSplitElements,
  onNotice,
}) => {
  const apiRef = useRef<ExcalidrawImperativeAPI | null>(null);
  const loaderRef = useRef<BinaryImageLoader | null>(null);
  const recordsRef = useRef<ImageRecordMap>(snapshot.imageRecords);
  // Excalidraw repairs missing fractional indices on restore. Remember the native
  // versions so an unrelated edit does not resend every restored element.
  const restored = useRef(new Map<string, { version: number; nonce: number; original: SceneElement }>());
  const source = useRef(snapshot.scene.elements);
  const observed = useRef<{
    revisions: [string, number, number][];
    background: string;
    grid: boolean;
  } | null>(null);
  const lastSelectionKeyRef = useRef<string>("");
  const lastViewport = useRef("");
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

  useLayoutEffect(() => {
    const loader = new BinaryImageLoader(
      client,
      snapshot.projectId,
      () => apiRef.current,
      () => recordsRef.current,
      snapshot.roomId,
    );
    loaderRef.current = loader;
    // Fallback for a replacement loader on an already mounted canvas.
    loader.schedule(20);
    return () => {
      loader.dispose();
      if (loaderRef.current === loader) loaderRef.current = null;
    };
  }, [client, snapshot.projectId, snapshot.roomId]);

  useEffect(() => {
    loaderRef.current?.schedule(30);
  }, [snapshot.imageRecords]);

  useLayoutEffect(() => {
    if (!remoteSceneVersion) return;
    const api = apiRef.current;
    if (!api) return;
    // The next onChange establishes the native (normalized) revision, never echo it.
    observed.current = null;
    source.current = snapshot.scene.elements;
    const { viewBackgroundColor, gridModeEnabled } = snapshot.scene.appState;
    api.updateScene({
      elements: snapshot.scene.elements.map(el => ({ ...el })) as unknown as ExcalidrawElement[],
      appState: {
        viewBackgroundColor: typeof viewBackgroundColor === "string" ? viewBackgroundColor : api.getAppState().viewBackgroundColor,
        gridModeEnabled: typeof gridModeEnabled === "boolean" ? gridModeEnabled : api.getAppState().gridModeEnabled,
      },
      captureUpdate: CaptureUpdateAction.NEVER,
    });
    loaderRef.current?.schedule(20);
    // Local scene edits also update snapshot, but do not belong on this path.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [remoteSceneVersion]);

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
      let mediaCount = 0;
      if (selectedIds.length) {
        for (const el of sceneEls) {
          if (el.isDeleted || !appState.selectedElementIds[el.id]) continue;
          if ((el.type === "image" && el.fileId) || (el.type === "embeddable" && cardOf(el))) mediaCount++;
          else break;
        }
      }
      const nextFileSelected = mediaCount > 0 && mediaCount === selectedIds.length;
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
        .map((it) => `${it.id}:${it.name}:${it.editable}:${Math.round(it.x)},${Math.round(it.y)},${Math.round(it.width)},${Math.round(it.height)}`)
        .join(";");
      const boundsSig = selectionBounds
        ? `${Math.round(selectionBounds.x)},${Math.round(selectionBounds.y)},${Math.round(selectionBounds.width)},${Math.round(selectionBounds.height)}`
        : "";
      const camera = `${selKey}|${viewportSnap.scrollX},${viewportSnap.scrollY},${viewportSnap.zoom},${viewportSnap.width},${viewportSnap.height}`;
      const hudSig = items.length || selectionBounds
        ? `${itemsSig}|${boundsSig}|${camera},${viewportSnap.offsetLeft},${viewportSnap.offsetTop}`
        : "";
      if (hudSig !== lastHudSigRef.current) {
        lastHudSigRef.current = hudSig;
        setHudState({
          items,
          viewport: viewportSnap,
          selectedIds,
          selectionBounds,
        });
      }

      if (lastViewport.current !== camera) {
        lastViewport.current = camera;
        onViewportChange({
          scrollX: appState.scrollX,
          scrollY: appState.scrollY,
          zoom: nextZoom,
          width: appState.width || 1280,
          height: appState.height || 800,
          selectedElementIds: selectedIds,
        });
      }

      const prev = observed.current;
      const { viewBackgroundColor: background, gridModeEnabled: grid } = appState;
      if (prev && prev.background === background && prev.grid === grid &&
          prev.revisions.length === elements.length && elements.every((el, i) => {
            const last = prev.revisions[i];
            return last[0] === el.id && last[1] === el.version && last[2] === el.versionNonce;
          })) return;
      observed.current = {
        revisions: elements.map(el => [el.id, el.version, el.versionNonce]),
        background, grid,
      };
      if (!prev) {
        // Excalidraw emits the first change after restoring the scene and fitting
        // the viewport. Start the existing pool now, before the first paint.
        if (appState.width && appState.height) void loaderRef.current?.sync();
        restored.current.clear();
        const originals = new Map(source.current.map(el => [el.id, el]));
        for (const el of elements) {
          const original = originals.get(el.id);
          if (!el.isDeleted) originals.delete(el.id);
          if (original && (original.version !== el.version || original.versionNonce !== el.versionNonce)) {
            restored.current.set(el.id, { version: el.version, nonce: el.versionNonce, original });
          }
        }
        // A newer or malformed native element can be silently dropped by restore.
        // Never interpret that as a user deletion on the next edit.
        if ([...originals.values()].some(el => !el.isDeleted)) onRestoreFailure();
      } else {
        const changed = restored.current.size ? sceneEls.map(el => {
          const native = restored.current.get(el.id);
          return native && native.version === el.version && native.nonce === el.versionNonce ? native.original : el;
        }) : sceneEls;
        onSceneChange(changed, { viewBackgroundColor: background, gridModeEnabled: grid });
        loaderRef.current?.schedule(40);
      }
    },
    [onSceneChange, onSelectionChange, onViewportChange, onRestoreFailure],
  );

  const handleScrollChange = useCallback(
    () => loaderRef.current?.schedule(45),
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
      return originalFiles(client, snapshot.projectId, elements, existingFiles, recordsRef.current);
    },
    [client, snapshot.projectId],
  );

  // The clipboard can outlive the source tab and its short-lived object URLs.
  const copyElements = useCallback(async (elements: readonly ExcalidrawElement[], files: BinaryFiles) => {
    if (!elements.some((el) => el.type === "image" && el.fileId)) return true;
    await copyToClipboard(getNonDeletedElements(elements), await prepareImageExportFiles(elements, files));
    return false;
  }, [prepareImageExportFiles]);

  const pasteElements = useCallback(async (data: ClipboardData) => {
    if (!data.elements) return true;
    const imported = new Map<FileId, FileId>();
    try {
      for (const el of data.elements) {
        if (el.type === "embeddable") {
          const card = cardOf(el);
          if (card?.assetRef && !apiRef.current?.getSceneElementsIncludingDeleted().some((item) => item.link === el.link)) {
            throw new Error("此卡片引用了其他项目的文件，请拖入源文件。");
          }
        }
        if (el.type !== "image" || !el.fileId || imported.has(el.fileId) || recordsRef.current[el.fileId]) continue;
        const url = data.files?.[el.fileId]?.dataURL;
        if (!url?.startsWith("data:image/")) throw new Error("剪贴板缺少图片原件，请重新复制。");
        const blob = dataURLToFile(url);
        const record = await client.uploadImageBlob(snapshot.projectId, blob);
        if (!loaderRef.current) return false;
        imported.set(el.fileId, record.fileId as FileId);
        onImageRecordAdded?.(record);
      }
      data.elements = data.elements.map((el) =>
        el.type === "image" && el.fileId && imported.has(el.fileId)
          ? { ...el, fileId: imported.get(el.fileId)! } : el,
      );
      // Load using the destination project's normal rendition pipeline.
      data.files = undefined;
      return true;
    } catch (error) {
      onNotice?.(error instanceof Error ? error.message : String(error));
      return false;
    }
  }, [client, onImageRecordAdded, onNotice, snapshot.projectId]);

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

  const updateMarkdownElement = useCallback((elementId: string, nextText: string, commit = false) => {
    const api = apiRef.current;
    if (!api || readOnly) return;
    const all = api.getSceneElementsIncludingDeleted();
    // The store compares an imperative update to the live scene, not to the
    // history snapshot. Capture a fresh version only for our own pending edit.
    if (commit && !all.some(el => el.id === elementId && !el.isDeleted && el.customData?.markdown === nextText)) return;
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
      captureUpdate: commit ? CaptureUpdateAction.IMMEDIATELY : CaptureUpdateAction.EVENTUALLY,
    });
  }, [readOnly]);

  const finishMarkdown = useCallback((commitText?: string) => {
    if (editingMarkdownId && commitText !== undefined) updateMarkdownElement(editingMarkdownId, commitText, true);
    setEditingMarkdownId(null);
  }, [editingMarkdownId, updateMarkdownElement]);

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

  const placeFiles = useCallback(async (
    files: CanvasDrop[],
    point?: { x: number; y: number },
  ) => {
    const api = apiRef.current;
    if (!api || readOnly) return;
    const created: SceneElement[] = [];
    const placed = new Set(api.getSceneElements().map((el) => el.customData?.linkedFileId));
    for (const file of files) {
      if (!loaderRef.current) return;
      try {
        if (typeof file === "string") {
          if (placed.has(file)) continue;
          const { element, record } = await client.prepareLinkedFile(snapshot.projectId, file);
          placed.add(file);
          if (record) onImageRecordAdded?.(record);
          created.push(element);
        } else if ("folder" in file) {
          const { element } = await client.prepareDocumentFolder(snapshot.projectId, snapshot.roomId, file.folder);
          created.push(element);
        } else if (/\.html?$/i.test(file.name)) {
          created.push(htmlCard(await client.uploadHtmlPresentation(snapshot.projectId, await file.text(), file.name)));
        } else if (/\.(md|markdown|txt)$/i.test(file.name)) {
          created.push(noteCard(await file.text(), file.name, textFileKind(file.name)));
        } else if (file.type.startsWith("image/")) {
          const record = await client.uploadImageBlob(snapshot.projectId, file, file.name);
          onImageRecordAdded?.(record);
          created.push(imageCard(record));
        }
      } catch (err) {
        onNotice?.(err instanceof Error ? err.message : String(err));
      }
    }
    if (!loaderRef.current) return;
    if (!created.length) {
      if (files.every((id) => typeof id === "string" && placed.has(id))) onNotice?.("所选文件已在画布上");
      return;
    }
    const state = api.getAppState();
    let x = Math.round((point?.x ?? (state.width / 2 / state.zoom.value - state.scrollX)) - created[0].width / 2);
    const y = Math.round((point?.y ?? (state.height / 2 / state.zoom.value - state.scrollY)) - created[0].height / 2);
    if (!point) {
      for (const el of api.getSceneElements()) x = Math.max(x, el.x + el.width + 32);
    }
    for (const el of created) {
      el.x = x;
      el.y = y;
      x += el.width + 32;
    }
    const added = created as unknown as ExcalidrawElement[];
    api.updateScene({
      elements: [...api.getSceneElementsIncludingDeleted(), ...added],
      appState: { selectedElementIds: Object.fromEntries(added.map((c) => [c.id, true])) },
      captureUpdate: CaptureUpdateAction.IMMEDIATELY,
    });
    if (!point) api.setViewport({ target: added, fit: "scale-down", animation: { duration: 180 } });
  }, [client, onImageRecordAdded, onNotice, readOnly, snapshot.projectId, snapshot.roomId]);

  useImperativeHandle(placeLinkedRef, () => (ids) => void placeFiles(ids), [placeFiles]);

  const handleCanvasDropCapture = (e: React.DragEvent<HTMLDivElement>) => {
    const linked = e.dataTransfer.getData("application/x-corestudio-linked-file");
    const files = Array.from(e.dataTransfer.files);
    const items = Array.from(e.dataTransfer.items).filter(item => item.kind === "file");
    const folders = items.map(item => item.webkitGetAsEntry?.()?.isDirectory === true);
    if (!linked && !folders.includes(true) && !files.some(f => isDocumentFile(f.name))) return;
    e.preventDefault();
    e.stopPropagation();
    const state = apiRef.current?.getAppState();
    if (!state) return;
    const incoming: CanvasDrop[] = linked ? linked.split(",") : [];
    if (!linked) {
      const host = e.currentTarget.ownerDocument.defaultView?.corestudioHost;
      for (const [index, file] of files.entries()) {
        const folder = folders[index] === true;
        try {
          const path = (folder || isDocumentFile(file.name)) && host?.getPathForFile?.(file);
          const id = path && linkedDocumentDrop(linkedSnapshot, path, folder);
          if (id) incoming.push(id);
          else if (folder && path) incoming.push({ folder: path });
          else if (folder) onNotice?.("请在桌面端拖入文档目录。");
          else incoming.push(file);
        } catch (error) {
          onNotice?.(error instanceof Error ? error.message : String(error));
        }
      }
    }
    if (!incoming.length) return;
    void placeFiles(incoming, {
      x: (e.clientX - state.offsetLeft) / state.zoom.value - state.scrollX,
      y: (e.clientY - state.offsetTop) / state.zoom.value - state.scrollY,
    });
  };

  const renderEmbeddable = useCallback(
    (element: {
      id: string;
      link?: string | null;
      customData?: Record<string, unknown>;
    }) => {
      const card = cardOf(element);
      if (card?.kind === "html") {
        const { title, assetRef } = card;
        return (
          <HtmlEmbedCard
            title={title}
            client={client}
            projectId={snapshot.projectId}
            asset={assetRef}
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
      if (card?.kind === "markdown" || card?.kind === "text") {
        if (card.assetRef || card.attachment) {
          return (
            <div className="v2-note-card">
              <MarkdownBody
                className="v2-note-card__rendered"
                client={client}
                projectId={snapshot.projectId}
                asset={card.assetRef}
                inline={card.markdown}
                plainText={card.kind === "text"}
              />
            </div>
          );
        }
        return (
          <MarkdownEmbedCard
            markdown={card.markdown ?? ""}
            client={client}
            projectId={snapshot.projectId}
            documentBundle={card.documentBundle}
            plainText={card.kind === "text"}
            editing={editingMarkdownId === element.id}
            onStartEdit={() => { if (!readOnly) setEditingMarkdownId(element.id); }}
            onChange={(text) => updateMarkdownElement(element.id, text)}
            onFinishEdit={finishMarkdown}
          />
        );
      }
      return null;
    },
    [
      client,
      editingMarkdownId,
      readOnly,
      htmlViewports,
      interactingHtmlId,
      reloadNonces,
      snapshot.projectId,
      updateMarkdownElement,
      finishMarkdown,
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
  // Media elements expose the native actions in the selection toolbar's style popover.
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
        saveAsImage: false,
      },
    }),
    [],
  );

  return (
    <div
      className="v2-canvas-host"
      onDragOverCapture={(e) => {
        if (e.dataTransfer.types.includes("application/x-corestudio-linked-file")) {
          e.preventDefault();
          e.dataTransfer.dropEffect = "copy";
        }
      }}
      onDropCapture={handleCanvasDropCapture}
    >
      <Excalidraw
        key={snapshot.projectId}
        name={snapshot.meta.name}
        viewModeEnabled={readOnly || undefined}
        theme={theme}
        wheelZoomSensitivity={wheelZoomSensitivity}
        initialData={initialData}
        initialState={initialData.elements?.length ? {
          viewport: { target: initialData.elements, fit: "scale-down" },
        } : undefined}
        onExcalidrawAPI={(api) => {
          apiRef.current = api;
          loaderRef.current?.schedule(10);
        }}
        onChange={handleChange}
        onPointerUp={() => setTimeout(onEditEnd, 0)}
        onScrollChange={handleScrollChange}
        onCopy={copyElements}
        onPaste={pasteElements}
        onCopyAsPng={prepareImageExportFiles}
        generateIdForFile={handleGenerateIdForFile}
        renderEmbeddable={renderEmbeddable}
        renderSelectedShapeActions={
          useNativeShapeActions ? undefined : renderSelectedShapeActions
        }
        validateEmbeddable={(link) => !!cardOf({ link })}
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
        onOpenAlongside={(ids, below) => onSplitElements?.(ids, below)}
        onReloadHtml={(id) =>
          setReloadNonces((prev) => ({ ...prev, [id]: (prev[id] ?? 0) + 1 }))
        }
        onToggleInteractHtml={(id) =>
          setInteractingHtmlId((cur) => (cur === id ? null : id))
        }
        onToggleEditMarkdown={readOnly ? undefined : (id) =>
          editingMarkdownId === id ? finishMarkdown() : setEditingMarkdownId(id)
        }
        referenceHandle={referenceHandle}
        imageInfo={imageInfo}
        stylePopover={stylePopover}
      />
    </div>
  );
};
