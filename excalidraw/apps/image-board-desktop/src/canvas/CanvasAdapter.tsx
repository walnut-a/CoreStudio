import type { CanvasSurfaceProps, LocateTarget } from "./host";
import React, {
  useCallback,
  useEffect,
  useLayoutEffect,
  useImperativeHandle,
  useMemo,
  useRef,
  useState,
} from "react";
import { createPortal } from "react-dom";
import { CaptureUpdateAction, Excalidraw } from "@excalidraw/excalidraw";
import { HistoryDelta } from "@excalidraw/excalidraw/history";
import { copyToClipboard, type ClipboardData } from "@excalidraw/excalidraw/clipboard";
import { dataURLToFile } from "@excalidraw/excalidraw/data/blob";
import { getNonDeletedElements } from "@excalidraw/element";
import type { ExcalidrawElement, FileId } from "@excalidraw/element/types";
import type {
  AppState,
  BinaryFiles,
  ExcalidrawImperativeAPI,
  ExcalidrawInitialDataState,
  ExcalidrawProps,
} from "@excalidraw/excalidraw/types";
import type { KernelHttpClient } from "../client/kernelClient";
import type {
  ImageRecord,
  ImageRecordMap,
  SceneElement,
} from "../client/types";
import { CoreStudioHelpHeader } from "../ui/CoreStudioHelp";
import { copy, useDesktopLocale } from "../ui/copy";
import { cardOf, htmlCard, imageCard, noteCard, textFileKind } from "../../kernel/cards";
import { canvasOrder } from "./canvasOrder";
import { arrangeMaterials, batchInsets, layoutBatch, type Arrangement } from "./materialLayout";
import { readItems } from "../../kernel/sceneModel";
import { PlacementViews } from "./placementView";
import { HtmlSurface, useHtmlWorkspace } from "./HtmlWorkspace";
import { MarkdownBody } from "../workspace/MarkdownBody";
import { originalFiles } from "./originalFiles";
import { exportMaterials } from "./exportMaterials";
import { linkedDocumentDrop } from "./documentDrop";
import { MAX_PATCH_TEXT_BYTES, MAX_TEXT_BYTES } from "../../sceneDocuments";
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

export const MarkdownEmbedCard: React.FC<{
  markdown: string;
  client: KernelHttpClient;
  projectId: string;
  documentBundle?: string;
  plainText: boolean;
  editing: boolean;
  onNotice?: (message: string) => void;
  onStartEdit: () => void;
  onChange: (text: string) => void;
  onFinishEdit: (commitText?: string) => void;
}> = ({ markdown, client, projectId, documentBundle, plainText, editing, onNotice, onStartEdit, onChange, onFinishEdit }) => {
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
            if (latest.length > MAX_TEXT_BYTES / 3 && new TextEncoder().encode(latest).length > MAX_TEXT_BYTES) {
              onNotice?.(copy.canvasTools.documentLimit);
              return;
            }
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
type CanvasPoint = { x: number; y: number };

function acceptsFileTransfer(e: React.SyntheticEvent<HTMLDivElement>) {
  const win = e.currentTarget.ownerDocument.defaultView;
  return win && e.target instanceof win.Element &&
    e.currentTarget.contains(e.target) &&
    !e.target.closest('input, textarea, select, [contenteditable]:not([contenteditable="false"]), [role="textbox"]');
}

function dropPoint(e: React.DragEvent, state: AppState): CanvasPoint {
  return {
    x: (e.clientX - state.offsetLeft) / state.zoom.value - state.scrollX,
    y: (e.clientY - state.offsetTop) / state.zoom.value - state.scrollY,
  };
}

/**
 * The ONLY directory in CoreStudio v2 allowed to import from `@excalidraw/*`.
 * Hosts native ProjectCanvasToolbar (ZoomMenu/UndoRedo/Minimap), ExcalidrawThemeTokenBridge,
 * ProjectImageExportDialog, CanvasFileHudOverlay, and pure binary 3-tier image streaming.
 */
export const CanvasAdapter: React.FC<CanvasSurfaceProps> = ({
  client,
  snapshot,
  linked: linkedSnapshot,
  theme,
  appRootRef,
  wheelZoomSensitivity = 0.0065,
  remoteSceneVersion,
  readOnly,
  hostRef,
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
  onCopyReference,
  onQuickLookElements,
  onSplitElements,
  onNotice,
}) => {
  const locale = useDesktopLocale();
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
  const placementViews = useRef(new PlacementViews());
  const historyChange = useRef(false);

  const [presenting, setPresenting] = useState<{ id: string; close: () => void }>();
  const [reloadNonces, setReloadNonces] = useState<Record<string, number>>({});
  const reloadPage = useCallback((id: string) =>
    setReloadNonces(prev => ({ ...prev, [id]: (prev[id] ?? 0) + 1 })), []);
  const [editingMarkdownId, setEditingMarkdownId] = useState<string | null>(null);
  const [drawing, setDrawing] = useState(false);
  const [transforming, setTransforming] = useState(false);
  const [isImageCropping, setIsImageCropping] = useState(false);
  const [fileSelected, setFileSelected] = useState(false);
  const [hudState, setHudState] = useState<{
    items: ReturnType<typeof extractCanvasFileOverlayItems>;
    viewport: CanvasViewportSnapshot | null;
    canArrange: boolean;
    selectedIds: string[];
    selectionBounds: ReturnType<typeof getSelectionOverlayBounds>;
  }>({
    items: [],
    viewport: null,
    canArrange: false,
    selectedIds: [],
    selectionBounds: null,
  });

  const html = useHtmlWorkspace(apiRef, snapshot, hudState.selectedIds, onCopyReference, onNotice);
  const { mode, pair, exit, startHand, focusCanvas } = html;

  recordsRef.current = snapshot.imageRecords;

  const initialData = useMemo<ExcalidrawInitialDataState>(
    () => ({
      elements: snapshot.scene.elements as unknown as ExcalidrawElement[],
      appState: {
        ...(snapshot.scene.appState as Partial<AppState>),
        collaborators: new Map(),
      },
      files: {},
      scrollToContent: !(snapshot.meta.workspaceId && snapshot.scene.appState.zoom) && snapshot.scene.elements.some((e) => !e.isDeleted),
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
    placementViews.current = new PlacementViews();
    historyChange.current = false;
    source.current = snapshot.scene.elements;
    const { viewBackgroundColor, gridModeEnabled } = snapshot.scene.appState;
    api.updateScene({
      elements: canvasOrder(snapshot.scene.elements.map(el => ({ ...el })) as unknown as ExcalidrawElement[]),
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
  const fit = useCallback(() => {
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
  }, []);

  // Image export dialog trigger from WorkbenchTopbar menu
  const exportImage = useCallback(() => {
    const api = apiRef.current;
    if (!api) return;
    api.updateScene({
      appState: { openDialog: { name: "imageExport" } },
      captureUpdate: CaptureUpdateAction.NEVER,
    });
  }, []);

  // Grid mode toggle trigger from WorkbenchTopbar menu
  const toggleGrid = useCallback(() => {
    const api = apiRef.current;
    if (!api) return;
    const cur = Boolean(api.getAppState().gridModeEnabled);
    api.updateScene({
      appState: { gridModeEnabled: !cur },
      captureUpdate: CaptureUpdateAction.NEVER,
    });
  }, []);

  // Help / Shortcuts dialog trigger from WorkbenchTopbar menu
  const showHelp = useCallback(() => {
    const api = apiRef.current;
    if (!api) return;
    api.updateScene({
      appState: { openDialog: { name: "help" } },
      captureUpdate: CaptureUpdateAction.NEVER,
    });
  }, []);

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
  const locateReady = useCallback((api: ExcalidrawImperativeAPI, locateSignal: LocateTarget) => {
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
      target.width * curZoom >= Math.min(target.width, 240);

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
  }, []);

  // The host ref can be attached before the lazy editor even mounts. Don't
  // lose the search hit or let a restored selection overwrite it.
  const initialized = useRef(false);
  const pendingLocate = useRef<LocateTarget | null>(null);
  const locate = useCallback((target: LocateTarget) => {
    const api = apiRef.current;
    if (api && initialized.current) locateReady(api, target);
    else pendingLocate.current = target;
  }, [locateReady]);

  const handleChange = useCallback(
    (elements: readonly ExcalidrawElement[], appState: AppState) => {
      const sceneEls = elements as unknown as SceneElement[];
      const replay = historyChange.current;
      historyChange.current = false;
      if (!replay && !appState.shouldCacheIgnoreZoom) placementViews.current.observe(appState);
      const nextZoom = appState.zoom?.value || 1;
      setDrawing(appState.activeTool.type !== "selection" || !!appState.croppingElementId);
      setTransforming(appState.selectedElementsAreBeingDragged || appState.isResizing || appState.isRotating);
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
      const nextFileSelected = (mediaCount > 0 && mediaCount === selectedIds.length) ||
        (selectedIds.length > 1 && sceneEls.some(el => appState.selectedElementIds[el.id] && cardOf(el)?.kind === "html"));
      setFileSelected((prev) =>
        prev === nextFileSelected ? prev : nextFileSelected,
      );

      const selKey = selectedIds.join(",");
      if (selKey !== lastSelectionKeyRef.current) {
        lastSelectionKeyRef.current = selKey;
        onSelectionChange?.(selectedIds);
      }

      const items = extractCanvasFileOverlayItems(sceneEls, appState.selectedElementIds);
      const selectionBounds = getSelectionOverlayBounds(sceneEls, selectedIds);
      const arrangeable = selectionBounds && selectedIds.length > 1
        ? readItems(sceneEls.filter(el => appState.selectedElementIds[el.id]))
        : [];
      const canArrange = arrangeable.length > 1 && arrangeable.length === selectedIds.length &&
        arrangeable.every(item => item.canEditLayout);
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
        ? `${itemsSig}|${boundsSig}|${camera},${viewportSnap.offsetLeft},${viewportSnap.offsetTop},${canArrange}`
        : "";
      if (hudSig !== lastHudSigRef.current) {
        lastHudSigRef.current = hudSig;
        setHudState({
          items,
          canArrange,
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
        const before = replay && placementViews.current.restore(sceneEls, appState);
        if (before) {
          apiRef.current?.setViewport(null);
          apiRef.current?.updateScene({
            appState: before as Pick<AppState, "scrollX" | "scrollY" | "zoom">,
            captureUpdate: CaptureUpdateAction.NEVER,
          });
        }
        const changed = restored.current.size ? sceneEls.map(el => {
          const native = restored.current.get(el.id);
          return native && native.version === el.version && native.nonce === el.versionNonce ? native.original : el;
        }) : sceneEls;
        onSceneChange({ kind: "complete", elements: changed, appState: { viewBackgroundColor: background, gridModeEnabled: grid } });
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

  const prepareClipboardImage = useCallback<NonNullable<ExcalidrawProps["onCopyAsImage"]>>(
    async ({ elements, files, renderEnvironment }) => {
      const projected = exportMaterials(elements, renderEnvironment);
      try {
        return { elements: projected, files: await prepareImageExportFiles(elements, files) };
      } catch (error) {
        if (!onNotice) throw error;
        if (!apiRef.current?.isDestroyed) onNotice(copy.clipboard.originalUnavailable);
        return false;
      }
    },
    [onNotice, prepareImageExportFiles],
  );

  // The clipboard can outlive the source tab and its short-lived object URLs.
  const copyElements = useCallback(async (elements: readonly ExcalidrawElement[], files: BinaryFiles) => {
    const tokens = new Map<string, string>();
    if (snapshot.projectPath) {
      for (const el of elements) {
        const bundle = el.type === "embeddable" && cardOf(el)?.documentBundle;
        if (bundle && !tokens.has(bundle)) {
          tokens.set(bundle, await client.copyBundle(snapshot.projectId, snapshot.roomId, bundle));
        }
      }
    }
    if (!tokens.size && !elements.some((el) => el.type === "image" && el.fileId)) return true;
    const copied = elements.map(el => {
      const bundle = el.type === "embeddable" && cardOf(el)?.documentBundle;
      return bundle && tokens.has(bundle)
        ? { ...el, customData: { ...el.customData, clipboardBundle: tokens.get(bundle) } } : el;
    });
    await copyToClipboard(getNonDeletedElements(copied), await prepareImageExportFiles(elements, files));
    return false;
  }, [client, prepareImageExportFiles, snapshot.projectId, snapshot.projectPath, snapshot.roomId]);

  const pasteElements = useCallback(async (data: ClipboardData) => {
    if (!data.elements) return true;
    const imported = new Map<FileId, FileId>();
    const bundles = new Set<string>();
    try {
      for (const el of data.elements) {
        if (el.type === "embeddable") {
          const card = cardOf(el);
          if (card?.documentBundle && !bundles.has(card.documentBundle)) {
            const bundle = card.documentBundle;
            if (!apiRef.current?.getSceneElementsIncludingDeleted().some(item => cardOf(item)?.documentBundle === bundle)) {
              const token = el.customData?.clipboardBundle;
              if (typeof token !== "string") throw new Error(copy.canvasTools.imageMissing);
              await client.pasteBundle(snapshot.projectId, snapshot.roomId, bundle, token);
              if (!loaderRef.current) return false;
            }
            bundles.add(bundle);
          }
          if (card?.assetRef && !apiRef.current?.getSceneElementsIncludingDeleted().some((item) => item.link === el.link)) {
            throw new Error(copy.canvasTools.outsideProject);
          }
        }
        if (el.type !== "image" || !el.fileId || imported.has(el.fileId) || recordsRef.current[el.fileId]) continue;
        const url = data.files?.[el.fileId]?.dataURL;
        if (!url?.startsWith("data:image/")) throw new Error(copy.canvasTools.originalMissing);
        const blob = dataURLToFile(url);
        const record = await client.uploadImageBlob(snapshot.projectId, blob);
        if (!loaderRef.current) return false;
        imported.set(el.fileId, record.fileId as FileId);
        onImageRecordAdded?.(record);
      }
      data.elements = data.elements.map((el) => {
        if (el.type === "embeddable" && el.customData?.clipboardBundle) {
          const {clipboardBundle: _, ...customData} = el.customData;
          return { ...el, customData };
        }
        return el.type === "image" && el.fileId && imported.has(el.fileId)
          ? { ...el, fileId: imported.get(el.fileId)! } : el;
      });
      // Load using the destination project's normal rendition pipeline.
      data.files = undefined;
      return true;
    } catch (error) {
      onNotice?.(error instanceof Error ? error.message : String(error));
      return false;
    }
  }, [client, onImageRecordAdded, onNotice, snapshot.projectId, snapshot.roomId]);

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
        if (savedPath) onNotice?.(copy.canvasTools.exported(safeName));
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

  const arrange = (mode: Arrangement) => {
    const api = apiRef.current;
    if (readOnly || !api) return;
    focusCanvas();
    const scene = api.getSceneElementsIncludingDeleted() as unknown as SceneElement[];
    try {
      const next = arrangeMaterials(scene, hudState.selectedIds, api.getAppState(), mode);
      if (next === scene) return;
      const elements = next as unknown as ExcalidrawElement[];
      const ids = new Set(hudState.selectedIds);
      const target = elements.filter(el => ids.has(el.id));
      placementViews.current.remember(target, api.getAppState(), scene.filter(el => ids.has(el.id)));
      api.updateScene({ elements, captureUpdate: CaptureUpdateAction.IMMEDIATELY });
      api.setViewport({ target, offsets: batchInsets,
        fit: "scale-down", animation: { duration: 180 } });
    } catch (error) {
      onNotice?.(error instanceof Error ? error.message : String(error));
    }
  };

  const placeElements = useCallback((created: SceneElement[], point?: CanvasPoint) => {
    const api = apiRef.current;
    if (!api || !created.length) return;
    const state = api.getAppState();
    let x = Math.round((point?.x ?? (state.width / 2 / state.zoom.value - state.scrollX)) - created[0].width / 2);
    const y = Math.round((point?.y ?? (state.height / 2 / state.zoom.value - state.scrollY)) - created[0].height / 2);
    if (!point) {
      for (const el of api.getSceneElements()) x = Math.max(x, el.x + el.width + 32);
    }
    const positions = layoutBatch(created, state);
    created.forEach((el, i) => {
      el.x = x + positions[i].x;
      el.y = y + positions[i].y;
    });
    const added = created as unknown as ExcalidrawElement[];
    if (!point) placementViews.current.remember(created, state);
    api.updateScene({
      elements: canvasOrder([...api.getSceneElementsIncludingDeleted(), ...added]),
      appState: { selectedElementIds: Object.fromEntries(added.map((c) => [c.id, true])) },
      captureUpdate: CaptureUpdateAction.IMMEDIATELY,
    });
    if (!point) api.setViewport({ target: added, fit: "scale-down",
      offsets: added.length > 3 ? batchInsets : undefined, animation: { duration: 180 } });
  }, []);

  const placeFiles = useCallback(async (
    files: CanvasDrop[],
    point?: CanvasPoint,
  ) => {
    const api = apiRef.current;
    const loader = loaderRef.current;
    if (!api || !loader || readOnly) return;
    const texts = files.filter((file): file is File =>
      typeof file !== "string" && !("folder" in file) && /\.(md|markdown|txt)$/i.test(file.name));
    if (texts.some(file => file.size > MAX_TEXT_BYTES) ||
        texts.reduce((sum, file) => sum + file.size, 0) > MAX_PATCH_TEXT_BYTES) {
      onNotice?.(copy.canvasTools.importLimit);
      return;
    }
    const created: SceneElement[] = [];
    for (const file of files) {
      if (loaderRef.current !== loader) return;
      try {
        if (typeof file === "string") {
          const { element, record } = file.startsWith("asset:")
            ? await client.workspace<{ element: SceneElement; record?: ImageRecord }>({
                action: "prepare", workspaceId: snapshot.meta.workspaceId, boardId: snapshot.projectId, assetId: file.slice(6),
              })
            : await client.prepareLinkedFile(snapshot.projectId, file);
          if (record) onImageRecordAdded?.(record);
          created.push(element);
        } else if ("folder" in file) {
          const { element } = await client.prepareDocumentFolder(snapshot.projectId, snapshot.roomId, file.folder);
          created.push(element);
        } else if (/\.html?$/i.test(file.name)) {
          created.push(htmlCard(await client.uploadHtmlPresentation(snapshot.projectId, await file.text(), file.name)));
        } else if (/\.(md|markdown|txt)$/i.test(file.name)) {
          const text = new TextDecoder("utf-8", { fatal: true }).decode(await file.arrayBuffer());
          created.push(noteCard(text, file.name, textFileKind(file.name)));
        } else if (file.type.startsWith("image/")) {
          const record = await client.uploadImageBlob(snapshot.projectId, file, file.name);
          onImageRecordAdded?.(record);
          created.push(imageCard(record));
        }
      } catch (err) {
        onNotice?.(err instanceof Error ? err.message : String(err));
      }
    }
    if (loaderRef.current !== loader) return;
    placeElements(created, point);
    return created.length > 0;
  }, [client, onImageRecordAdded, onNotice, placeElements, readOnly, snapshot.projectId, snapshot.roomId]);

  const requestFiles = useCallback((
    source: "pick" | "paste" | React.ClipboardEvent<HTMLDivElement> | React.DragEvent<HTMLDivElement>,
  ) => {
    const loader = loaderRef.current;
    const api = apiRef.current;
    const event = typeof source === "string" ? undefined : source;
    if (!api || !loader || readOnly || (event && !acceptsFileTransfer(event))) return;
    const host = html.host.current?.ownerDocument.defaultView?.corestudioHost;
    const pending = host?.takeCanvasFiles?.(snapshot.projectId, snapshot.roomId,
      typeof source === "string" ? source : undefined);
    if (!pending) return;
    event?.preventDefault();
    event?.stopPropagation();
    const point = event && "dataTransfer" in event ? dropPoint(event, api.getAppState()) : undefined;
    return pending.then(({ items, error }) => {
      if (loaderRef.current !== loader) return false;
      if (error) onNotice?.(error);
      for (const { record } of items) if (record) onImageRecordAdded?.(record);
      placeElements(items.map(item => item.element), point);
      return items.length > 0;
    }).catch((error) => {
      if (loaderRef.current === loader) onNotice?.(error instanceof Error ? error.message : String(error));
      return false;
    });
  }, [html.host, onImageRecordAdded, onNotice, placeElements, readOnly, snapshot.projectId, snapshot.roomId]);

  useImperativeHandle(hostRef, () => ({
    focus: focusCanvas, locate, fit, exportImage, toggleGrid, showHelp,
    present(id, close) {
      const surface = Array.from(html.host.current?.querySelectorAll<HTMLElement>(".v2-html-card") ?? [])
        .find(node => node.dataset.placement === id);
      if (!surface?.showPopover || !surface.getClientRects().length) return;
      // Top-layer promotion leaves the browsing context and its JS heap intact.
      surface.popover = "manual";
      surface.showPopover();
      setPresenting({ id, close });
      return {
        surface, reload: () => reloadPage(id),
        release() {
          if (surface.matches(":popover-open")) surface.hidePopover();
          surface.removeAttribute("popover");
          setPresenting(prev => prev?.id === id ? undefined : prev);
        },
      };
    },
    async place(input) {
      if (!Array.isArray(input)) return requestFiles(input) ?? false;
      return !!(await placeFiles(input));
    },
  }), [focusCanvas, locate, fit, exportImage, toggleGrid, showHelp, placeFiles, requestFiles, html.host, reloadPage]);

  const handleCanvasDropCapture = (e: React.DragEvent<HTMLDivElement>) => {
    const linked = e.dataTransfer.getData("application/x-corestudio-linked-file");
    const files = Array.from(e.dataTransfer.files);
    if (!linked && !files.length && requestFiles(e)) return;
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
          else if (folder) onNotice?.(copy.canvasTools.folderDrag);
          else incoming.push(file);
        } catch (error) {
          onNotice?.(error instanceof Error ? error.message : String(error));
        }
      }
    }
    if (!incoming.length) return;
    void placeFiles(incoming, dropPoint(e, state));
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
          <HtmlSurface
            reload={reloadNonces[element.id] ?? 0}
            presenting={presenting?.id === element.id}
            placement={element.id}
            title={title} client={client} projectId={snapshot.projectId} asset={assetRef}
            width={mode(element.id)} slot={pair.indexOf(element.id)} onExit={presenting?.id === element.id ? presenting.close : exit} onHand={startHand} focus={focusCanvas}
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
            onNotice={onNotice}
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
      onNotice,
      readOnly,
      mode, pair, exit, startHand, focusCanvas,
      reloadNonces, presenting,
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
      getEmbeddableInteraction: html.getEmbeddableInteraction,
      getFormFactor: () => "desktop" as const,
      helpDialogHeader: <CoreStudioHelpHeader />,
      canvasActions: {
        clearCanvas: false,
        loadScene: false,
        saveToActiveFile: false,
        export: false as const,
        saveAsImage: false,
      },
    }),
    [html.getEmbeddableInteraction],
  );

  return (
    <div
      ref={html.host}
      className="v2-canvas-host"
      data-html-live={!!presenting || html.comparing || (!drawing && !transforming && !html.space)}
      data-transforming={transforming}
      data-compare={html.comparing}
      onPasteCapture={e => void requestFiles(e)}
      onDragOverCapture={(e) => {
        const { types } = e.dataTransfer;
        if (types.includes("application/x-corestudio-linked-file") ||
            (!readOnly && e.currentTarget.ownerDocument.defaultView?.corestudioHost &&
              !types.includes("Files") && acceptsFileTransfer(e) &&
              (types.includes("text/uri-list") || types.includes("text/plain")))) {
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
        initialState={initialData.scrollToContent && initialData.elements?.length ? {
          viewport: { target: initialData.elements, fit: "scale-down" },
        } : undefined}
        onExcalidrawAPI={(api) => {
          apiRef.current = api;
          if (!api) initialized.current = false;
          loaderRef.current?.schedule(10);
        }}
        onInitialize={api => {
          initialized.current = true;
          const target = pendingLocate.current;
          pendingLocate.current = null;
          if (target) locateReady(api, target);
        }}
        onChange={handleChange}
        onIncrement={event => {
          if ("delta" in event && event.delta instanceof HistoryDelta) historyChange.current = true;
        }}
        onPointerUp={() => setTimeout(onEditEnd, 0)}
        onScrollChange={handleScrollChange}
        onCopy={copyElements}
        onPaste={pasteElements}
        onCopyAsImage={prepareClipboardImage}
        generateIdForFile={handleGenerateIdForFile}
        renderEmbeddable={renderEmbeddable}
        renderSelectedShapeActions={
          useNativeShapeActions ? undefined : renderSelectedShapeActions
        }
        validateEmbeddable={(link) => !!cardOf({ link })}
        UIOptions={uiOptions}
        langCode={locale}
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

      {html.controls}
      <CanvasFileHudOverlay
        items={hudState.items}
        viewport={hudState.viewport}
        selectedIds={hudState.selectedIds}
        selectionBounds={hudState.selectionBounds}
        editingMarkdownId={editingMarkdownId}
        {...html.hud}
        onArrange={!readOnly && hudState.canArrange ? arrange : undefined}
        onQuickLook={(ids) => onQuickLookElements?.(ids)}
        onOpenAlongside={(ids, below) => onSplitElements?.(ids, below)}
        onReloadHtml={reloadPage}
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
