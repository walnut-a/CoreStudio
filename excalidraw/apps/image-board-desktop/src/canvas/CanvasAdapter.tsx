import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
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
import {
  openAlongsideIcon,
  quickLookIcon,
  refreshIcon,
} from "../shell/CoreStudioIcons";
import { renderSafeMarkdown } from "../workspace/markdownRender";
import { BinaryImageLoader } from "./binaryImageLoader";
import {
  DesktopCanvasToolbar,
  type DesktopCanvasToolType,
} from "./DesktopCanvasToolbar";

const PRESENTATION_PREFIX = "corestudio-presentation://";
const NOTE_LINK = "corestudio-note://markdown";

const HtmlEmbedCard: React.FC<{
  title: string;
  src: string;
  onQuickLook: () => void;
  onSplitOpen: () => void;
}> = ({ title, src, onQuickLook, onSplitOpen }) => {
  const [reloadNonce, setReloadNonce] = useState(0);
  return (
    <div className="v2-html-card">
      <div className="v2-html-card__bar">
        <span className="v2-html-card__title" title={title}>
          {title}
        </span>
        <div className="v2-html-card__btns">
          <button
            type="button"
            title="重新加载"
            onClick={(e) => {
              e.stopPropagation();
              setReloadNonce((n) => n + 1);
            }}
          >
            {refreshIcon}
          </button>
          <button
            type="button"
            title="分栏打开"
            onClick={(e) => {
              e.stopPropagation();
              onSplitOpen();
            }}
          >
            {openAlongsideIcon}
          </button>
          <button
            type="button"
            title="全屏演示"
            onClick={(e) => {
              e.stopPropagation();
              onQuickLook();
            }}
          >
            {quickLookIcon}
          </button>
        </div>
      </div>
      <iframe
        key={reloadNonce}
        title={title}
        src={src}
        sandbox="allow-scripts allow-forms allow-popups"
        className="v2-html-card__frame"
      />
    </div>
  );
};

const MarkdownEmbedCard: React.FC<{
  title: string;
  markdown: string;
  onSaveMarkdown: (nextText: string) => void;
  onQuickLook: () => void;
  onSplitOpen: () => void;
}> = ({ title, markdown, onSaveMarkdown, onQuickLook, onSplitOpen }) => {
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(markdown);

  useEffect(() => {
    if (!editing) setDraft(markdown);
  }, [editing, markdown]);

  const html = useMemo(() => renderSafeMarkdown(markdown), [markdown]);

  return (
    <div
      className="v2-note-card"
      onDoubleClick={(e) => {
        e.stopPropagation();
        setEditing(true);
      }}
    >
      <div className="v2-note-card__header">
        <span className="v2-note-card__title" title={title}>
          {title}
        </span>
        <div className="v2-html-card__btns">
          <button
            type="button"
            className="v2-html-card__text-btn"
            title={editing ? "完成编辑" : "编辑 Markdown"}
            onClick={(e) => {
              e.stopPropagation();
              if (editing) {
                onSaveMarkdown(draft);
                setEditing(false);
              } else {
                setEditing(true);
              }
            }}
          >
            {editing ? "完成" : "编辑"}
          </button>
          <button
            type="button"
            title="分栏打开"
            onClick={(e) => {
              e.stopPropagation();
              onSplitOpen();
            }}
          >
            {openAlongsideIcon}
          </button>
          <button
            type="button"
            title="全屏预览"
            onClick={(e) => {
              e.stopPropagation();
              onQuickLook();
            }}
          >
            {quickLookIcon}
          </button>
        </div>
      </div>
      {editing ? (
        <textarea
          className="v2-note-card__editor"
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          onBlur={() => {
            onSaveMarkdown(draft);
            setEditing(false);
          }}
          onKeyDown={(e) => {
            e.stopPropagation();
            if (e.key === "Escape") {
              setDraft(markdown);
              setEditing(false);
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

export interface CanvasAdapterProps {
  client: KernelHttpClient;
  snapshot: ProjectSnapshotPayload;
  theme: "light" | "dark";
  remoteSceneVersion: number;
  locateSignal: {
    seq: number;
    elementId?: string;
    fileId?: string;
    force?: boolean;
  } | null;
  fitSignal?: number;
  composerOpen: boolean;
  hasRunningJobs: boolean;
  shapeInspectorHost: HTMLDivElement | null;
  onToggleComposer: () => void;
  onSceneChange: (
    elements: SceneElement[],
    appState?: Record<string, unknown>,
  ) => void;
  onViewportChange: (viewport: ClientViewportState) => void;
  onSelectionChange?: (selectedIds: string[]) => void;
  onQuickLookElement?: (elementId: string) => void;
  onSplitElement?: (elementId: string) => void;
}

/**
 * The ONLY module in CoreStudio v2 allowed to import from `@excalidraw/*`.
 * Uses strictly public Excalidraw APIs (zero deep internal path coupling).
 */
export const CanvasAdapter: React.FC<CanvasAdapterProps> = ({
  client,
  snapshot,
  theme,
  remoteSceneVersion,
  locateSignal,
  fitSignal = 0,
  composerOpen,
  hasRunningJobs,
  shapeInspectorHost,
  onToggleComposer,
  onSceneChange,
  onViewportChange,
  onSelectionChange,
  onQuickLookElement,
  onSplitElement,
}) => {
  const apiRef = useRef<ExcalidrawImperativeAPI | null>(null);
  const loaderRef = useRef<BinaryImageLoader | null>(null);
  const recordsRef = useRef<ImageRecordMap>(snapshot.imageRecords);
  const applyingRemoteRef = useRef(false);
  const lastSignatureRef = useRef<string>("");
  const lastSelectionKeyRef = useRef<string>("");

  const [activeToolType, setActiveToolType] = useState<string>("selection");
  const [toolLocked, setToolLocked] = useState<boolean>(false);
  const [zoom, setZoom] = useState<number>(1);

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
      const nextTool = appState.activeTool?.type || "selection";
      setActiveToolType((prev) => (prev === nextTool ? prev : nextTool));
      const nextLocked = Boolean(appState.activeTool?.locked);
      setToolLocked((prev) => (prev === nextLocked ? prev : nextLocked));
      const nextZoom = appState.zoom?.value || 1;
      setZoom((prev) => (Math.abs(prev - nextZoom) < 0.005 ? prev : nextZoom));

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

  const handleSelectTool = useCallback((type: DesktopCanvasToolType) => {
    const api = apiRef.current;
    if (!api) return;
    api.setActiveTool({ type: type as any });
  }, []);

  const handleToggleToolLock = useCallback(() => {
    const api = apiRef.current;
    if (!api) return;
    const cur = api.getAppState().activeTool;
    api.setActiveTool({
      type: (cur?.type || "selection") as any,
      locked: !cur?.locked,
    });
  }, []);

  const handleResetZoom = useCallback(() => {
    const api = apiRef.current;
    if (!api) return;
    api.updateScene({
      appState: { zoom: { value: 1 as AppState["zoom"]["value"] } },
      captureUpdate: CaptureUpdateAction.NEVER,
    });
  }, []);

  const handleFitToContent = useCallback(() => {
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

  useEffect(() => {
    if (fitSignal > 0) {
      handleFitToContent();
    }
  }, [fitSignal, handleFitToContent]);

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
            onQuickLook={() => onQuickLookElement?.(element.id)}
            onSplitOpen={() => onSplitElement?.(element.id)}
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
            : "Markdown 笔记";
        return (
          <MarkdownEmbedCard
            title={title}
            markdown={md}
            onSaveMarkdown={(next) => updateMarkdownElement(element.id, next)}
            onQuickLook={() => onQuickLookElement?.(element.id)}
            onSplitOpen={() => onSplitElement?.(element.id)}
          />
        );
      }
      return null;
    },
    [client, onQuickLookElement, onSplitElement, snapshot.projectId, updateMarkdownElement],
  );

  // Render Excalidraw's native shape controls inside our right Inspector panel instead of floating on the left!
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
        theme={theme}
        initialData={initialData}
        onExcalidrawAPI={(api) => {
          apiRef.current = api;
          loaderRef.current?.schedule(10);
        }}
        onChange={handleChange}
        onScrollChange={handleScrollChange}
        generateIdForFile={handleGenerateIdForFile}
        renderEmbeddable={renderEmbeddable}
        renderSelectedShapeActions={renderSelectedShapeActions}
        validateEmbeddable={(url) =>
          url.startsWith(PRESENTATION_PREFIX) || url === NOTE_LINK
        }
        UIOptions={uiOptions}
        langCode="zh-CN"
        autoFocus
      />
      <DesktopCanvasToolbar
        activeToolType={activeToolType}
        toolLocked={toolLocked}
        zoom={zoom}
        composerOpen={composerOpen}
        hasRunningJobs={hasRunningJobs}
        onToggleComposer={onToggleComposer}
        onSelectTool={handleSelectTool}
        onToggleToolLock={handleToggleToolLock}
        onResetZoom={handleResetZoom}
        onFitToContent={handleFitToContent}
      />
    </div>
  );
};
