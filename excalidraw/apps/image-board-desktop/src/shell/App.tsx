import React, {
  Suspense,
  lazy,
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useReducer,
  useRef,
  useState,
} from "react";
import type { ImageCrop, ImageRecord, LinkedFileEntry } from "../client/types";
import { tabLabel, useWorkspace as useKernelWorkspace } from "../client/useWorkspace";
import type { ComposerDraft, GenerationReuseDraft } from "../generation/GenerationComposer";
import type { PlaceOnCanvas } from "../canvas/CanvasAdapter";
import type { BrowseMemory, CanvasMaterialItem } from "../workspace/MaterialsBrowser";
import { Comparison } from "../workspace/comparison";
import type { PreviewTarget } from "../workspace/SplitPaneViewer";
import { AssetThumb } from "../workspace/AssetThumb";
import { paneTitles } from "../ui/paneTitles";
import type {
  InputDeviceMode,
  SettingsTab,
  ThemePreference,
  TrackpadZoomSpeed,
} from "../ui/ApplicationSettingsDialog";

const ZOOM_SENSITIVITY: Record<TrackpadZoomSpeed, number> = {
  gentle: 0.005,
  standard: 0.0065,
  fast: 0.0085,
};
import {
  NavigationToggle,
  ProjectNavigation,
  type DesktopProjectTabItem,
} from "../ui/ProjectNavigation";
import { WelcomePane } from "../ui/WelcomePane";
import { WorkbenchTopbar } from "../ui/WorkbenchTopbar";
import { WorkspacePanel, WorkspaceProvider, WorkspaceRail, WorkspaceTools } from "../ui/Workspace";
import type { Placement } from "../ui/splitLayout";
import { collectCanvasMaterials, type MaterialList } from "../workspace/canvasMaterials";
import { copy } from "../ui/copy";
import { projectFolderIcon } from "../ui/CoreStudioIcons";
import { ProjectCover, coverKey, forgetCover, saveCover } from "../ui/ProjectCover";
import type { Slide } from "../ui/uiTypes";
import {
  createWorkspace,
  materialsId,
  updateWorkspace,
  workspaceLayout,
  type FilePane,
  type GridPane,
} from "../ui/workspaceState";
import "../styles/designTokens.css";
import "../styles/desktopToolbarTheme.css";
import "../styles/dialogPrimitives.css";
import "../ui/ProjectStatusToast.css";
import "../ui/ProjectLoading.css";
import "../ui/RuntimeIdentityBadge.css";
import "./App.css";

const LazyWorkspaceManager = lazy(async () => {
  const mod = await import("../workspace/WorkspaceManager");
  return { default: mod.WorkspaceManager };
});

const LazyMaterialsBrowser = lazy(async () => {
  const mod = await import("../workspace/MaterialsBrowser");
  return { default: mod.MaterialsBrowser };
});

const LazyCanvasAdapter = lazy(async () => {
  const mod = await import("../canvas/CanvasAdapter");
  return { default: mod.CanvasAdapter };
});

const LazySplitPaneViewer = lazy(async () => {
  const mod = await import("../workspace/SplitPaneViewer");
  return { default: mod.SplitPaneViewer };
});

const LazyQuickLookModal = lazy(async () => {
  const mod = await import("../workspace/QuickLookModal");
  return { default: mod.QuickLookModal };
});

const LazyImageInfoCard = lazy(async () => {
  const mod = await import("../workspace/InspectorPanel");
  return { default: mod.ImageInfoCard };
});
const LazyInspectorPanel = lazy(async () => {
  const mod = await import("../workspace/InspectorPanel");
  return { default: mod.InspectorPanel };
});

const LazyGenerationComposer = lazy(async () => {
  const mod = await import("../generation/GenerationComposer");
  return { default: mod.GenerationComposer };
});

const LazyApplicationSettingsDialog = lazy(async () => {
  const mod = await import("../ui/ApplicationSettingsDialog");
  return { default: mod.ApplicationSettingsDialog };
});


function canvasItemToTarget(item: CanvasMaterialItem): PreviewTarget | null {
  if (item.kind === "image" && item.fileId) {
    return {
      key: item.elementId ? `canvas:${item.elementId}` : `generation:${item.fileId}`,
      source: "canvas",
      kind: "image",
      elementId: item.elementId,
      fileId: item.fileId,
      title: item.title,
      meta: item.meta,
    };
  }
  if (item.kind === "html" && item.assetRef) {
    return {
      key: `canvas:${item.elementId}`,
      source: "canvas",
      kind: "html",
      elementId: item.elementId,
      assetRef: item.assetRef,
      title: item.title,
    };
  }
  if (item.kind === "markdown" || item.kind === "text") {
    return {
      key: `canvas:${item.elementId}`,
      source: "canvas",
      kind: item.kind,
      elementId: item.elementId,
      assetRef: item.assetRef,
      markdown: item.markdown ?? "",
      documentBundle: item.documentBundle,
      title: item.title,
    };
  }
  return null;
}

function linkedFileToTarget(file: LinkedFileEntry): PreviewTarget {
  return {
    key: `linked:${file.id}`,
    source: "linked",
    kind: file.kind,
    fileId: file.id,
    title: file.name,
    relative: file.relative,
  };
}

function targetToSlide(target: PreviewTarget): Slide {
  if (target.source === "canvas") {
    if (target.kind === "image") {
      return {
        id: target.key,
        sourceType: "canvas",
        elementId: target.elementId,
        fileId: target.fileId,
        name: target.title,
        kind: "image",
        asset: target.fileId,
        meta: target.meta,
      };
    }
    if (target.kind === "html") {
      return {
        id: target.key,
        sourceType: "canvas",
        elementId: target.elementId,
        name: target.title,
        kind: "html",
        asset: target.assetRef,
      };
    }
    return {
      id: target.key,
      sourceType: "canvas",
      elementId: target.elementId,
      name: target.title,
      kind: target.kind,
      asset: target.assetRef ?? "",
      inline: target.markdown,
      documentBundle: target.documentBundle,
    };
  }
  return {
    id: target.key,
    sourceType: "linked",
    source: target.relative,
    fileId: target.fileId,
    name: target.title,
    kind: target.kind,
    asset: target.fileId,
  };
}

function slideToTarget(slide: Slide): PreviewTarget {
  if (slide.sourceType === "linked") {
    return {
      key: slide.id,
      source: "linked",
      kind: slide.kind === "svg" ? "image" : slide.kind,
      fileId: slide.fileId || slide.asset,
      title: slide.name,
      relative: slide.source || slide.name,
    };
  }
  if (slide.kind === "html") {
    return {
      key: slide.id,
      source: "canvas",
      kind: "html",
      elementId: slide.elementId || slide.id,
      assetRef: slide.asset,
      title: slide.name,
    };
  }
  if (slide.kind === "markdown" || slide.kind === "text") {
    return {
      key: slide.id,
      source: "canvas",
      kind: slide.kind,
      elementId: slide.elementId || slide.id,
      assetRef: slide.asset || undefined,
      markdown: slide.inline ?? "",
      documentBundle: slide.documentBundle,
      title: slide.name,
    };
  }
  return {
    key: slide.id,
    source: "canvas",
    kind: "image",
    elementId: slide.elementId ?? slide.id,
    fileId: slide.fileId || slide.asset,
    title: slide.name,
    meta: slide.meta,
  };
}

interface TabState {
  browser: BrowseMemory;
  cover?: { fileId: string; revision?: string }[];
  layout: ReturnType<typeof createWorkspace>;
  composerOpen: boolean;
  draft: React.MutableRefObject<ComposerDraft | undefined>;
}

export const App: React.FC = () => {
  const ws = useKernelWorkspace();
  const [navCollapsed, setNavCollapsed] = useState(false);
  const [tabOrder, setTabOrder] = useState<string[]>([]);
  const states = useRef(new Map<string, TabState>());
  const key = ws.snapshot?.roomId ?? "";
  const tab = useMemo(() => states.current.get(key) ?? {
    layout: createWorkspace(), composerOpen: false, browser: {}, draft: { current: undefined },
  }, [key]);
  useLayoutEffect(() => {
    if (key) states.current.set(key, tab);
    for (const id of states.current.keys()) {
      if (!ws.tabs.some(t => t.roomId === id)) states.current.delete(id);
    }
  }, [key, tab, ws.tabs]);

  const covers = useMemo(() => {
    const result = new Map<string, React.ReactNode>();
    if (key || !ws.client) return result;
    for (const { projectPath, projectId, selectionAvailability } of ws.projects) {
      if (!projectId || selectionAvailability === "unavailable") continue;
      const id = coverKey(projectPath, projectId);
      result.set(projectPath, <ProjectCover key={id} cacheKey={id} fallback={
        <span className="welcome-pane__recent-emblem welcome-pane__recent-emblem--sage">{projectFolderIcon}</span>
      } />);
    }
    return result;
  }, [key, ws.client, ws.projects]);

  return <ProjectShell key={key} {...{ ws, tab, covers, navCollapsed, setNavCollapsed, tabOrder, setTabOrder }} />;
};

function SaveActions({ ws }: { ws: ReturnType<typeof useKernelWorkspace> }) {
  const [confirm, setConfirm] = useState<"reload" | "close" | null>(null);
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState("");
  const [fallback, setFallback] = useState(false);
  const native = ws.host?.native;
  const saveCopy = async (sceneOnly = false) => {
    const scene = ws.getLocalScene();
    if (!native || !ws.snapshot || !scene) return;
    setBusy(true);
    try {
      const file = sceneOnly
        ? await native.saveFile({ defaultName: "画布恢复.excalidraw", data: new TextEncoder().encode(JSON.stringify(scene)) })
        : await native.saveRecoveryCopy(ws.snapshot.projectId, ws.snapshot.roomId, scene);
      if (file) setResult(`已另存到 ${file}`);
    } catch (error) {
      setResult(error instanceof Error ? error.message : "另存失败");
      setFallback(true);
    } finally {
      setBusy(false);
    }
  };
  if (confirm) return <>
    <span>放弃未保存的修改？此操作无法撤销。</span>
    <button className="project-status-toast__action" onClick={() => {
      void ws.discardAndLeave(confirm === "reload");
      setConfirm(null);
    }}>确认放弃并{confirm === "reload" ? "重载" : "关闭"}</button>
    <button className="project-status-toast__action" onClick={() => setConfirm(null)}>取消</button>
  </>;
  return <>
    {result && <span>{result}</span>}
    <button className="project-status-toast__action" disabled={busy} onClick={() => void ws.flushPendingSave()}>重试</button>
    {native && <>
      <button className="project-status-toast__action" disabled={busy} onClick={() => void saveCopy()}>另存项目副本</button>
      {fallback && <button className="project-status-toast__action" disabled={busy} onClick={() => void saveCopy(true)}>仅存画布（不含外部素材）</button>}
      <button className="project-status-toast__action" disabled={busy} onClick={() => setConfirm("reload")}>放弃并重载</button>
      <button className="project-status-toast__action" disabled={busy} onClick={() => setConfirm("close")}>放弃并关闭</button>
    </>}
  </>;
}

const ProjectShell: React.FC<{
  ws: ReturnType<typeof useKernelWorkspace>;
  tab: TabState;
  covers: ReadonlyMap<string, React.ReactNode>;
  navCollapsed: boolean;
  setNavCollapsed: React.Dispatch<React.SetStateAction<boolean>>;
  tabOrder: string[];
  setTabOrder: (paths: string[]) => void;
}> = ({ ws, tab, covers, navCollapsed, setNavCollapsed, tabOrder, setTabOrder }) => {
  const [comparison] = useState(() => new Comparison());
  const [composerOpen, setComposerOpen] = useState(tab.composerOpen);
  const [reuseDraft, setReuseDraft] = useState<GenerationReuseDraft | null>(null);
  const [settingsTab, setSettingsTab] = useState<SettingsTab | null>(null);
  const [managing, setManaging] = useState<HTMLElement | null>(null);
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [fitSignal, setFitSignal] = useState(0);
  const [exportSignal, setExportSignal] = useState(0);
  const [gridToggleSignal, setGridToggleSignal] = useState(0);
  const [helpSignal, setHelpSignal] = useState(0);
  const [isImageCropping, setIsImageCropping] = useState(false);
  const placeOnCanvas = useRef<PlaceOnCanvas | null>(null);
  const appRootRef = useRef<HTMLDivElement | null>(null);
  const { hasPendingSave, flushPendingSave, host } = ws;
  useEffect(() => {
    const view = appRootRef.current?.ownerDocument.defaultView;
    if (!view) return;
    const beforeUnload = (event: BeforeUnloadEvent) => {
      if (!hasPendingSave()) return;
      event.preventDefault();
      event.returnValue = true;
      void flushPendingSave().then(saved => host?.native?.finishClose?.(saved));
    };
    const save = () => { if (hasPendingSave()) void flushPendingSave(); };
    view.addEventListener("beforeunload", beforeUnload);
    view.addEventListener("pagehide", save);
    view.addEventListener("blur", save);
    return () => {
      view.removeEventListener("beforeunload", beforeUnload);
      view.removeEventListener("pagehide", save);
      view.removeEventListener("blur", save);
    };
  }, [host, hasPendingSave, flushPendingSave]);

  const [shapeInspectorHost, setShapeInspectorHost] =
    useState<HTMLDivElement | null>(null);
  const [quickLookState, setQuickLookState] = useState<{
    items: PreviewTarget[];
    index: number;
  } | null>(null);
  const [themePreference, setThemePreference] = useState<ThemePreference>(() => {
    const saved = window.localStorage.getItem("corestudio.v2.theme");
    return saved === "dark" || saved === "light" || saved === "system"
      ? saved
      : "system";
  });
  const [systemDark, setSystemDark] = useState<boolean>(() =>
    typeof window !== "undefined" &&
    window.matchMedia?.("(prefers-color-scheme: dark)").matches,
  );
  const [trackpadZoomSpeed, setTrackpadZoomSpeed] = useState<TrackpadZoomSpeed>(
    () => {
      const saved = window.localStorage.getItem("corestudio.v2.zoomSpeed");
      return saved === "gentle" || saved === "fast" ? saved : "standard";
    },
  );
  const [inputDeviceMode, setInputDeviceMode] = useState<InputDeviceMode>(() => {
    const saved = window.localStorage.getItem("corestudio.v2.inputDevice");
    return saved === "trackpad" || saved === "mouse" ? saved : "auto";
  });
  const theme: "light" | "dark" =
    themePreference === "system"
      ? systemDark
        ? "dark"
        : "light"
      : themePreference;

  useEffect(() => {
    const mq = window.matchMedia?.("(prefers-color-scheme: dark)");
    if (!mq) return;
    const onChange = () => setSystemDark(mq.matches);
    mq.addEventListener("change", onChange);
    return () => mq.removeEventListener("change", onChange);
  }, []);

  useEffect(() => {
    document.documentElement.dataset.theme = theme;
    window.localStorage.setItem("corestudio.v2.theme", themePreference);
  }, [theme, themePreference]);

  useEffect(() => {
    window.localStorage.setItem("corestudio.v2.zoomSpeed", trackpadZoomSpeed);
  }, [trackpadZoomSpeed]);

  // Authentic v1 multi-column Workspace reducer (resize dividers, drag reorder, minimize pills, Solo fullscreen, list<->gallery swap!)
  const [rawWorkspaceState, workspaceDispatch] = useReducer(
    updateWorkspace,
    tab.layout,
  );
  const workspaceState = useMemo(
    () => workspaceLayout(rawWorkspaceState),
    [rawWorkspaceState],
  );
  const workspaceController = useMemo(
    () => ({ state: workspaceState, dispatch: workspaceDispatch }),
    [workspaceState, workspaceDispatch],
  );

  useLayoutEffect(() => {
    tab.layout = rawWorkspaceState;
    tab.composerOpen = composerOpen;
  }, [tab, rawWorkspaceState, composerOpen]);

  const reuseGeneration = (rec: ImageRecord) => {
    if (ws.host?.mode !== "desktop") return;
    setReuseDraft({
      seq: Date.now(), prompt: rec.prompt ?? "", model: rec.model,
      provider: rec.provider as GenerationReuseDraft["provider"],
      referenceFileIds: rec.referenceFileIds?.length ? rec.referenceFileIds : rec.parentFileId ? [rec.parentFileId] : undefined,
      referenceCrops: rec.referenceCrops,
      negativePrompt: rec.negativePrompt,
      aspectRatio: rec.aspectRatio, resolution: rec.resolution,
    });
    setComposerOpen(true);
  };

  const pickProject = useCallback(async (action: "open" | "create") => {
    const path = await ws.host?.native?.pickDirectory(action === "open"
      ? "打开 CoreStudio 项目文件夹" : "选择新建项目的空文件夹");
    if (!path) return;
    if (action === "create") await ws.createProjectAtPath(path);
    else await ws.openProjectPath(path);
  }, [ws.host?.native, ws.createProjectAtPath, ws.openProjectPath]);

  useEffect(() => ws.host?.native?.onMenuAction(action => {
    if (action === "open-project") void pickProject("open");
    if (action === "new-project") void pickProject("create");
  }), [ws.host?.native, pickProject]);

  // Global workbench keyboard shortcuts (`⌘G`, `⌘B`, `⌘\`)
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const mod = e.metaKey || e.ctrlKey;
      if (!mod || e.altKey) return;
      const key = e.key.toLowerCase();
      if (key === "g" && ws.snapshot && !ws.roomClosed && ws.host?.mode === "desktop") {
        e.preventDefault();
        setComposerOpen((v) => !v);
      } else if (key === "b" && ws.snapshot) {
        e.preventDefault();
        const materialsPane = rawWorkspaceState.panes.find(
          (p) => p.id === materialsId,
        );
        if (materialsPane?.hidden) {
          workspaceDispatch({ type: "restore", id: materialsId });
        } else {
          workspaceDispatch({ type: "hide", id: materialsId });
        }
      } else if (key === "\\" && ws.host?.mode === "desktop") {
        e.preventDefault();
        setNavCollapsed((v) => !v);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [rawWorkspaceState.panes, ws.host?.mode, ws.snapshot, ws.roomClosed]);

  // Silently refresh linked directories when returning to window
  useEffect(() => {
    if (!ws.activeProjectId) return;
    const onFocus = () => void ws.refreshLinked();
    window.addEventListener("focus", onFocus);
    return () => window.removeEventListener("focus", onFocus);
  }, [ws.activeProjectId, ws.refreshLinked]);

  // Strict 1:1 live on-canvas items (images + HTML cards + Markdown notes)
  const committedMaterials = useRef<MaterialList | undefined>(undefined);
  const scene = ws.snapshot?.scene;
  const imageRecords = ws.snapshot?.imageRecords;
  const materials = useMemo(() => collectCanvasMaterials(
    scene?.elements ?? [], imageRecords ?? {}, committedMaterials.current,
  ), [scene, imageRecords]);
  useLayoutEffect(() => { committedMaterials.current = materials; }, [materials]);
  const canvasItems = materials.items;

  // Only remember thumbnail references for live tabs. Never open a project
  // or request an original just to render the home screen.
  useLayoutEffect(() => {
    const cover: NonNullable<TabState["cover"]> = [];
    for (let i = canvasItems.length - 1; i >= 0 && cover.length < 3; i--) {
      const item = canvasItems[i];
      if (item.kind === "image" && item.fileId) {
        cover.push({ fileId: item.fileId, revision: item.revision });
      }
    }
    const { projectPath, projectId, workspacePath, meta } = ws.snapshot ?? {};
    if (!ws.client || !projectPath || !projectId || ws.host?.mode !== "desktop") return;
    if (JSON.stringify(tab.cover) === JSON.stringify(cover)) return;
    tab.cover = cover;
    void saveCover(coverKey(workspacePath ?? projectPath, String(meta?.workspaceId ?? projectId)), { client: ws.client, projectId }, cover).catch(() => { tab.cover = undefined; });
  }, [canvasItems, tab, ws.client, ws.host?.mode, ws.snapshot?.projectPath, ws.snapshot?.projectId, ws.snapshot?.workspacePath, ws.snapshot?.meta.workspaceId]);

  const canvasTargets = useMemo(
    () =>
      canvasItems
        .map(canvasItemToTarget)
        .filter((t): t is PreviewTarget => t !== null),
    [canvasItems],
  );

  const liveTargets = useMemo(
    () => new Map(canvasTargets.map((target) => [target.key, target])),
    [canvasTargets],
  );

  const openSlides = useCallback((files: Slide[], source?: string, placement?: Placement) => {
    if (!files.length) return;
    workspaceDispatch({
      type: "open",
      files,
      ids: files.map((s) => s.id),
      replace: files.length === 2 ? source : undefined,
      placement,
    });
  }, []);

  const openSplit = useCallback(
    (target: PreviewTarget) => openSlides([targetToSlide(target)]),
    [openSlides],
  );

  const openQuickLookForCanvasItem = useCallback(
    (item: CanvasMaterialItem, sequence?: CanvasMaterialItem[]) => {
      const items = sequence
        ? sequence.map(canvasItemToTarget).filter((target): target is PreviewTarget => target !== null)
        : canvasTargets;
      const key = canvasItemToTarget(item)?.key;
      const idx = items.findIndex(target => target.key === key);
      if (idx >= 0) {
        setQuickLookState({ items, index: idx });
      }
    },
    [canvasTargets],
  );

  const openSplitElements = useCallback(
    (elementIds: string[], below = false) => {
      const targets = elementIds
        .map((id) => canvasItems.find((i) => i.elementId === id))
        .filter((i): i is CanvasMaterialItem => Boolean(i))
        .map(canvasItemToTarget)
        .filter((t): t is PreviewTarget => t !== null);
      openSlides(targets.map(targetToSlide), "canvas", below ? { target: "canvas", edge: "bottom" } : undefined);
    },
    [canvasItems, openSlides],
  );

  const openQuickLookForElements = useCallback(
    (elementIds: string[]) => {
      if (!elementIds.length) return;
      const item = canvasItems.find((i) => i.elementId === elementIds[0]);
      if (item) openQuickLookForCanvasItem(item);
    },
    [canvasItems, openQuickLookForCanvasItem],
  );

  // Locate element; if canvas pane is minimized in Workspace rail, restore it smoothly first!
  const locateCanvasElement = useCallback(
    (elementId: string) => {
      const canvasPane = workspaceState.panes[0];
      if (canvasPane?.hidden) {
        workspaceDispatch({ type: "restore", id: "canvas" });
        setTimeout(() => ws.triggerLocate({ elementId }), 200);
      } else {
        workspaceDispatch({ type: "focus", id: "canvas" });
        ws.triggerLocate({ elementId });
      }
    },
    [workspaceState.panes, ws],
  );

  // Global ⌘, shortcut opens Settings cleanly on desktop
  useEffect(() => {
    if (ws.host?.mode !== "desktop") return;
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key === ",") {
        e.preventDefault();
        setSettingsTab((prev) => (prev ? null : "general"));
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [ws.host?.mode]);

  // Excalidraw owns Space while panning. Only a short tap opens Quick Look.
  useEffect(() => {
    const doc = appRootRef.current?.ownerDocument;
    if (!doc || settingsTab || quickLookState || selectedIds.length !== 1) return;
    const item = canvasItems.find((i) => i.elementId === selectedIds[0]);
    if (!item) return;
    let start: number | null = null;
    const cancel = () => { start = null; };
    const down = (e: KeyboardEvent) => {
      if (e.code !== "Space" || e.repeat || e.isComposing || e.metaKey || e.ctrlKey || e.altKey || e.shiftKey) return;
      if ((e.target as HTMLElement)?.closest?.("button,input,textarea,select,[contenteditable=true],[role=dialog],.v2-split-pane")) return;
      start = e.timeStamp;
    };
    const up = (e: KeyboardEvent) => {
      if (e.code !== "Space") return;
      if (start !== null && e.timeStamp - start < 250) openQuickLookForCanvasItem(item);
      cancel();
    };
    doc.addEventListener("keydown", down);
    doc.addEventListener("keyup", up);
    doc.addEventListener("pointerdown", cancel, true);
    return () => {
      doc.removeEventListener("keydown", down);
      doc.removeEventListener("keyup", up);
      doc.removeEventListener("pointerdown", cancel, true);
    };
  }, [canvasItems, openQuickLookForCanvasItem, quickLookState, selectedIds, settingsTab]);

  const selectedImages = useMemo(() => {
    const ids = new Set(selectedIds);
    // Undefined is an uncropped selection. Null marks competing crops of one file.
    const files = new Map<string, ImageCrop | null | undefined>();
    if (!ids.size) return files;
    for (const el of ws.snapshot?.scene.elements ?? []) {
      if (el.isDeleted || !ids.has(el.id) || el.type !== "image" || !el.fileId) continue;
      const crop = el.crop ?? undefined;
      const ambiguous = files.has(el.fileId) && JSON.stringify(files.get(el.fileId)) !== JSON.stringify(crop);
      files.set(el.fileId, ambiguous ? null : crop);
    }
    return files;
  }, [selectedIds, ws.snapshot?.scene.elements]);

  const selectedElement = useMemo(() => {
    if (!ws.snapshot || selectedIds.length !== 1) return null;
    return (
      ws.snapshot.scene.elements.find(
        (el) => !el.isDeleted && el.id === selectedIds[0],
      ) ?? null
    );
  }, [selectedIds, ws.snapshot]);

  const selectedImageRecord = useMemo(() => {
    if (
      !ws.snapshot ||
      !selectedElement ||
      selectedElement.type !== "image" ||
      typeof selectedElement.fileId !== "string"
    ) {
      return null;
    }
    return ws.snapshot.imageRecords[selectedElement.fileId] ?? null;
  }, [selectedElement, ws.snapshot]);

  const copyText = useCallback(async (text: string) => {
    if (ws.host?.native) await ws.host.native.copyText(text);
    else await navigator.clipboard.writeText(text);
  }, [ws.host?.native]);
  const copyTextWithNotice = useCallback(async (text: string, label: string) => {
    try { await copyText(text); ws.showNotice(`已复制${label}`); }
    catch { ws.showNotice("复制失败，请检查剪贴板权限"); }
  }, [copyText, ws.showNotice]);

  const orderedNavTabs = useMemo<DesktopProjectTabItem[]>(() => {
    const raw = ws.tabs
      .filter((t): t is typeof t & { projectPath: string } => Boolean(t.projectPath))
      .map((t) => ({
        projectPath: t.projectPath,
        coverKey: coverKey(t.workspacePath ?? t.projectPath, t.workspaceId ?? t.projectId),
        name: tabLabel(t, ws.tabs),
        activity: t.activity,
      }));
    if (tabOrder.length === 0) return raw;
    const map = new Map(raw.map((t) => [t.projectPath, t]));
    const ordered: DesktopProjectTabItem[] = [];
    for (const p of tabOrder) {
      const hit = map.get(p);
      if (hit) {
        ordered.push(hit);
        map.delete(p);
      }
    }
    for (const rest of map.values()) ordered.push(rest);
    return ordered;
  }, [tabOrder, ws.tabs]);

  const removeRecent = async (path: string) => {
    const entry = ws.projects.find(project => project.projectPath === path);
    try {
      await ws.client!.forgetProject(path);
      if (entry?.projectId) await forgetCover(coverKey(path, entry.projectId)).catch(() => {});
      await ws.refreshProjects();
    } catch { ws.showNotice("未能移除最近项目，请重试"); }
  };

  if (ws.bootError) {
    return (
      <div className="image-board-app v2-center-state" data-theme={theme}>
        <h2>无法连接 CoreStudio Kernel</h2>
        <p>{ws.bootError}</p>
      </div>
    );
  }

  if (!ws.host || !ws.client) {
    return (
      <div className="image-board-app v2-center-state" data-theme={theme}>
        <p>正在连接 CoreStudio 内核…</p>
      </div>
    );
  }

  const isDesktop = ws.host.mode === "desktop";
  const isMacDesktop = isDesktop && ws.host.platform === "darwin";
  const hasRunningJobs = ws.generationJobs.some((j) => j.status === "running");

  const handleLinkDirectory = async (paths?: string[]) => {
    if (paths) return ws.linkDirectories(paths);
    const dir = await ws.host?.native?.pickDirectory("选择要关联的本地素材目录");
    return dir ? ws.linkDirectories([dir]) : [];
  };

  const activeProjectPath = ws.snapshot?.projectPath ?? null;
  const feedback = ws.projectFeedback;
  const centerLoading = feedback?.source === "open" ||
    (feedback?.source === "create" && !!ws.snapshot) ||
    (feedback?.source === "sidebar" && (navCollapsed || !orderedNavTabs.some(t => t.projectPath === feedback.path))) ||
    (feedback?.source === "home" && navCollapsed);
  const materialsPane = workspaceState.panes.find(
    (p): p is GridPane => p.kind === "grid",
  );
  const filePanes = workspaceState.panes.filter(
    (p): p is FilePane => p.kind === "file",
  );

  const fileTargets = filePanes.map(pane => liveTargets.get(pane.file.id) ?? slideToTarget(pane.file));
  const compareImages = !workspaceState.solo && filePanes.filter((p, i) => !p.hidden && fileTargets[i]?.kind === "image").length === 2;
  const fileLabels = paneTitles(fileTargets, ws.snapshot?.imageRecords ?? {});
  const captions = new Map(filePanes.map((pane, index) => {
    const target = fileTargets[index]!;
    const record = target.kind === "image" && target.source === "canvas"
      ? ws.snapshot?.imageRecords[target.fileId] : undefined;
    return [pane.id, {
      label: fileLabels[index]!,
      fullTitle: record?.prompt || target.title,
      paneIcon: target.kind === "image" && ws.snapshot && ws.client ? (
        <AssetThumb key={target.fileId} client={ws.client} projectId={ws.snapshot.projectId}
          source={target.source} fileId={target.fileId} alt="" revision={record?.contentHash} />
      ) : undefined,
    }] as const;
  }));

  const navToggle = isDesktop && (
    <NavigationToggle collapsed={navCollapsed} onClick={() => setNavCollapsed(v => !v)} />
  );

  const runtimeBadge = ws.host.runtimeLabel ? (
    <span className="runtime-identity-badge" data-kind={ws.host.runtimeLabel.includes("PREVIEW") ? "packaged-preview" : "source-dev"}>
      {ws.host.runtimeLabel} · {ws.host.buildId}
    </span>
  ) : null;

  return (
    <div
      ref={appRootRef}
      className={[
        "image-board-app",
        "image-board-app--desktop-project",
        ws.snapshot ? "image-board-app--project-open" : "image-board-app--home",
        isDesktop ? "desktop-shell" : "",
        navCollapsed ? "image-board-app--nav-collapsed" : "",
        workspaceState.solo === materialsId ? "image-board-app--immersive-gallery" : "",
      ]
        .filter(Boolean)
        .join(" ")}
      data-theme={theme}
      style={
        {
          "--project-navigation-regular-width": "208px",
          "--project-navigation-width":
            isDesktop && !navCollapsed ? "var(--project-navigation-expanded-width)" : "0px",
          "--desktop-window-control-safe-left": isMacDesktop ? "80px" : "0px",
        } as React.CSSProperties
      }
    >
      {isDesktop && managing && (
        <Suspense fallback={null}>
          <LazyWorkspaceManager
            anchor={managing}
            ws={ws}
            selectedIds={selectedIds}
            onPickProject={pickProject}
            onClose={() => setManaging(null)}
          />
        </Suspense>
      )}
      {isDesktop && (
        <ProjectNavigation
          collapsed={navCollapsed}
          tabs={orderedNavTabs}
          activeProjectPath={activeProjectPath}
          loadingPath={feedback?.source === "sidebar" ? feedback.path : undefined}
          loadingHome={feedback?.source === "home"}
          theme={theme}
          onCollapse={() => setNavCollapsed(true)}
          onShowHome={() => void ws.selectTab(null)}
          onActivateProject={(projectPath) => {
            const match = ws.tabs.find((t) => t.projectPath === projectPath);
            if (match) void ws.selectTab(match.projectId);
            else void ws.openProjectPath(projectPath, "sidebar");
          }}
          onCloseProject={(projectPath) => {
            const match = ws.tabs.find((t) => t.projectPath === projectPath);
            if (match) void ws.closeTab(match.projectId);
          }}
          onReorderProjects={(paths) => setTabOrder(paths)}
          onOpenSettings={() => setSettingsTab("general")}
        />
      )}

      {/* ── Home (WelcomePane) OR Full Multi-Column Workspace ── */}
      {!ws.snapshot ? (
        <div className="v2-home-host">
          {runtimeBadge && <div className="v2-home-badge-float">{runtimeBadge}</div>}
          <WelcomePane
            navigationToggle={navToggle}
            loading={ws.loadingProject}
            loadingPath={feedback?.source === "recent" ? feedback.path : undefined}
            creating={feedback?.source === "create"}
            covers={covers}
            onCreateProject={() => void pickProject("create")}
            onOpenProject={() => void pickProject("open")}
            recentProjects={ws.projects}
            onRemoveRecentProject={isDesktop ? removeRecent : undefined}
            onCopyPath={path => void copyTextWithNotice(path, "项目路径")}
            openProjectPaths={ws.tabs.flatMap(t => t.workspacePath ?? t.projectPath ?? [])}
            recentProjectsLoadStatus={isDesktop ? ws.libraryStatus : "loaded"}
            onReloadRecentProjects={ws.refreshProjects}
            onOpenRecentProject={(projectPath) => void ws.openProjectPath(projectPath, "recent")}
            onRevealProject={
              ws.host.native
                ? (projectPath) => ws.host!.native!.revealInFinder(projectPath)
                : undefined
            }
          />
        </div>
      ) : (
        <WorkspaceProvider workspace={workspaceController}>
          {workspaceState.solo !== materialsId && (
            <WorkbenchTopbar
              workspaceLabel={ws.snapshot.meta.workspaceId ? "切换画布" : "切换项目"}
              onWorkspace={isDesktop ? setManaging : undefined}
              projectName={orderedNavTabs.find(t => t.projectPath === activeProjectPath)?.name ?? ws.snapshot.meta.name}
              navigationToggle={navToggle}
              onFit={() => setFitSignal((s) => s + 1)}
              onToggleGrid={() => setGridToggleSignal((s) => s + 1)}
              onExport={() => setExportSignal((s) => s + 1)}
              onRevealProject={
                ws.host.native && ws.snapshot.projectPath
                  ? () => void ws.host!.native!.revealInFinder(ws.snapshot!.workspacePath ?? ws.snapshot!.projectPath!)
                  : undefined
              }
              onShowHelp={() => setHelpSignal((s) => s + 1)}
              receiving={ws.snapshot.meta.agentAccess?.enabled !== false}
              onToggleReceiving={isDesktop && !ws.snapshot.readOnlyReason ? () => {
                const { projectId, roomId, meta } = ws.snapshot!;
                const enabled = meta.agentAccess?.enabled === false;
                void ws.client!.setAgentAccess(projectId, roomId, enabled).then(
                  () => ws.showNotice(enabled ? "已恢复接收，请 Agent 重新确认项目" : "此项目已停止接收 Agent 投递"),
                  err => ws.showNotice(err instanceof Error ? err.message : String(err)),
                );
              } : undefined}
              onCopyForAgent={ws.snapshot.boardUrl ? () =>
                void copyTextWithNotice(ws.snapshot!.boardUrl, "内嵌画布链接") : undefined
              }
              onSettings={() => setSettingsTab("general")}
            >
              {runtimeBadge}
              <WorkspaceTools captions={captions} />
            </WorkbenchTopbar>
          )}

          <WorkspaceRail
            onCanvasMove={() => {
              window.dispatchEvent(new Event("resize"));
            }}
            panels={
              <>
                {filePanes.map((pane, index) => {
                  const target = fileTargets[index]!;
                  return (
                    <WorkspacePanel
                      key={pane.id}
                      pane={pane}
                      {...captions.get(pane.id)}
                    >
                      <Suspense fallback={null}>
                        <LazySplitPaneViewer
                          client={ws.client!}
                          projectId={ws.snapshot!.projectId}
                          pane={target}
                          comparison={compareImages && !pane.hidden ? comparison : undefined}
                          toolbarHidden={pane.toolbarHidden}
                          onHideToolbar={() => workspaceDispatch({ type: "toolbar", id: pane.id, hidden: true })}
                          imageRecords={ws.snapshot!.imageRecords}
                          projectPath={ws.snapshot!.projectPath}
                          isDesktop={isDesktop}
                          onClose={() =>
                            workspaceDispatch({ type: "close", id: pane.id })
                          }
                          onExitFullscreen={workspaceState.solo === pane.id
                            ? () => workspaceDispatch({ type: "solo", id: null })
                            : undefined}
                          onQuickLook={(t) => {
                            if (t.kind === "html") {
                              workspaceDispatch({ type: "solo", id: workspaceState.solo ? null : pane.id });
                            } else {
                              setQuickLookState({ items: [t], index: 0 });
                            }
                          }}
                          onLocate={locateCanvasElement}
                          onLocateFileId={(fileId) => {
                            const canvasPane = workspaceState.panes[0];
                            if (canvasPane?.hidden) {
                              workspaceDispatch({ type: "restore", id: "canvas" });
                              setTimeout(() => ws.triggerLocate({ fileId }), 200);
                            } else {
                              workspaceDispatch({ type: "focus", id: "canvas" });
                              ws.triggerLocate({ fileId });
                            }
                          }}
                          onPlaceLinked={(fileId) =>
                            placeOnCanvas.current?.([fileId])
                          }
                          onCopyText={copyText}
                          onRevealPath={
                            ws.host?.native
                              ? (fullPath) =>
                                  void ws.host!.native!.revealInFinder(fullPath)
                              : undefined
                          }
                          onReuseGeneration={isDesktop && !ws.roomClosed ? reuseGeneration : undefined}
                        />
                      </Suspense>
                    </WorkspacePanel>
                  );
                })}

                <Suspense fallback={null}>
                  {materialsPane && <LazyMaterialsBrowser
                    library={isDesktop && !!ws.snapshot.meta.workspaceId ?
                      {ws, onPlace: id => placeOnCanvas.current?.(["asset:" + id])} : undefined}
                    memory={tab.browser}
                    linkedReady={ws.linkedReady}
                    pane={materialsPane}
                    client={ws.client}
                    projectId={ws.snapshot.projectId}
                    isDesktop={isDesktop}
                    navigationToggle={
                      workspaceState.solo === materialsId && navCollapsed
                        ? navToggle
                        : undefined
                    }
                    canvasItems={canvasItems}
                    imageRecords={ws.snapshot.imageRecords}
                    projectPath={ws.snapshot.projectPath}
                    selectedIds={selectedIds}
                    linked={ws.linked}
                    onLocateCanvasItem={(item) =>
                      locateCanvasElement(item.elementId)
                    }
                    onLocateFileId={(fileId) => {
                      const canvasPane = workspaceState.panes[0];
                      if (canvasPane?.hidden) {
                        workspaceDispatch({ type: "restore", id: "canvas" });
                        setTimeout(() => ws.triggerLocate({ fileId }), 200);
                      } else {
                        workspaceDispatch({ type: "focus", id: "canvas" });
                        ws.triggerLocate({ fileId });
                      }
                    }}
                    onCopyText={copyText}
                    onRevealPath={
                      ws.host?.native
                        ? (fullPath) =>
                            void ws.host!.native!.revealInFinder(fullPath)
                        : undefined
                    }
                    onReuseGeneration={isDesktop && !ws.roomClosed ? reuseGeneration : undefined}
                    onSplitCanvasItems={(items, placement) => {
                      const slides = items
                        .map(canvasItemToTarget)
                        .filter((t): t is PreviewTarget => t !== null)
                        .map(targetToSlide);
                      openSlides(slides, materialsId, placement);
                    }}
                    onQuickLookCanvasItem={openQuickLookForCanvasItem}
                    onAddFiles={isDesktop && !ws.roomClosed && !ws.snapshot.readOnlyReason
                      ? action => placeOnCanvas.current?.(action) ?? Promise.resolve(false)
                      : undefined}
                    onLinkDirectory={handleLinkDirectory}
                    onNotice={ws.showNotice}
                    onUnlinkDirectory={(id) => void ws.unlinkDirectory(id)}
                    onRefreshLinked={() => void ws.refreshLinked()}
                    onPlaceLinkedFiles={(files) => {
                      placeOnCanvas.current?.(files.map((file) => file.id));
                    }}
                    onSplitLinkedFiles={(files, placement) => {
                      const slides = files
                        .map(linkedFileToTarget)
                        .map(targetToSlide);
                      openSlides(slides, materialsId, placement);
                    }}
                    onQuickLookLinkedFile={(file) => {
                      const linkedTargets =
                        ws.linked.files.map(linkedFileToTarget);
                      const idx = linkedTargets.findIndex(
                        (t) => t.source === "linked" && t.fileId === file.id,
                      );
                      setQuickLookState({
                        items: linkedTargets,
                        index: idx >= 0 ? idx : 0,
                      });
                    }}
                    onManageLinked={() => setSettingsTab("linked")}
                  />}
                </Suspense>
              </>
            }
          >
            <div className="image-board-canvas">
              <Suspense
                fallback={
                  <div className="v2-center-state">
                    <p>正在加载画布…</p>
                  </div>
                }
              >
                <LazyCanvasAdapter
                  key={ws.session}
                  placeOnCanvasRef={placeOnCanvas}
                  linked={ws.linked}
                  readOnly={ws.roomClosed}
                  client={ws.client}
                  snapshot={ws.snapshot}
                  theme={theme}
                  appRootRef={appRootRef}
                  wheelZoomSensitivity={ZOOM_SENSITIVITY[trackpadZoomSpeed]}
                  remoteSceneVersion={ws.remoteSceneVersion}
                  locateSignal={ws.locateSignal}
                  fitSignal={fitSignal}
                  exportSignal={exportSignal}
                  gridToggleSignal={gridToggleSignal}
                  helpSignal={helpSignal}
                  composerOpen={composerOpen}
                  referenceHandle={composerOpen && selectedImageRecord && !isImageCropping && (
                    <span className="canvas-reference-handle" draggable title="拖到生成框作为参考图"
                      onDragStart={e => {
                        e.dataTransfer.effectAllowed = "copy";
                        e.dataTransfer.setData("application/x-corestudio-reference", JSON.stringify([ws.snapshot!.projectId, selectedImageRecord.fileId, "selection"]));
                      }}>
                      <AssetThumb source="canvas" projectId={ws.snapshot.projectId} client={ws.client} fileId={selectedImageRecord.fileId} revision={selectedImageRecord.contentHash} alt="拖到生成框作为参考图" />
                    </span>
                  )}
                  shapeInspectorHost={shapeInspectorHost}
                  onImageRecordAdded={ws.upsertImageRecord}
                  onCroppingChange={setIsImageCropping}
                  onToggleComposer={isDesktop && !ws.roomClosed ? () => setComposerOpen(v => !v) : undefined}
                  imageInfo={!composerOpen && !isImageCropping && !quickLookState && selectedImageRecord && selectedElement && (
                    <Suspense fallback={null}>
                      <LazyImageInfoCard
                        client={ws.client}
                        projectId={ws.snapshot.projectId}
                        imageRecord={selectedImageRecord}
                        onCopyText={copyText}
                        allImageRecords={ws.snapshot.imageRecords}
                        projectPath={ws.snapshot.projectPath}
                        isDesktop={isDesktop}
                        onLocateFileId={(fileId) => ws.triggerLocate({ fileId })}
                        onRevealPath={ws.host.native ? (path) => void ws.host?.native?.revealInFinder(path) : undefined}
                        onReuseGeneration={isDesktop && !ws.roomClosed ? reuseGeneration : undefined}
                      />
                    </Suspense>
                  )}
                  stylePopover={!composerOpen && !isImageCropping && !quickLookState && (
                    selectedElement?.type === "embeddable" ? (
                      <Suspense fallback={null}>
                        <LazyInspectorPanel
                          element={selectedElement}
                          shapeSlotRef={setShapeInspectorHost}
                        />
                      </Suspense>
                    ) : <div ref={setShapeInspectorHost} />
                  )}
                  onSceneChange={ws.scheduleSceneSave}
                  onRestoreFailure={ws.onRestoreFailure}
                  onEditEnd={() => void flushPendingSave()}
                  onViewportChange={ws.reportViewport}
                  onSelectionChange={setSelectedIds}
                  onQuickLookElements={openQuickLookForElements}
                  onSplitElements={openSplitElements}
                  onCopyReference={text => void copyTextWithNotice(text, "选区引用")}
                  onNotice={ws.showNotice}
                />
              </Suspense>

              {isDesktop && !ws.roomClosed && (composerOpen || hasRunningJobs) && (
                <Suspense fallback={null}>
                  <LazyGenerationComposer
                    open={composerOpen}
                    onClose={() => { setReuseDraft(null); setComposerOpen(false); }}
                    client={ws.client}
                    projectId={ws.snapshot.projectId}
                    imageRecords={ws.snapshot.imageRecords}
                    draft={tab.draft}
                    selectedImages={selectedImages}
                    providerConfig={ws.providerConfig}
                    jobs={ws.generationJobs}
                    isDesktop={isDesktop}
                    reuseDraft={reuseDraft}
                    onStartGeneration={async input => {
                      await ws.startGeneration(input);
                      setReuseDraft(null);
                    }}
                    onCancelJob={ws.cancelGeneration}
                    onRetryJob={ws.retryGeneration}
                    onLocateElement={locateCanvasElement}
                    onOpenSettings={() => setSettingsTab("generation")}
                  />
                </Suspense>
              )}

            </div>
          </WorkspaceRail>
        </WorkspaceProvider>
      )}

      {/* ── Fullscreen Quick Look Deck ── */}
      {quickLookState && ws.client && ws.snapshot && (
        <Suspense fallback={null}>
          <LazyQuickLookModal
            client={ws.client}
            projectId={ws.snapshot.projectId}
            items={quickLookState.items.map((t) => liveTargets.get(t.key) ?? t)}
            activeIndex={quickLookState.index}
            imageRecords={ws.snapshot.imageRecords}
            projectPath={ws.snapshot.projectPath}
            isDesktop={isDesktop}
            onIndexChange={(index) =>
              setQuickLookState((prev) => (prev ? { ...prev, index } : null))
            }
            onClose={() => setQuickLookState(null)}
            onOpenInSplit={openSplit}
            onPlaceLinked={(fileId) => placeOnCanvas.current?.([fileId])}
            onLocate={locateCanvasElement}
            onLocateFileId={(fileId) => {
              const canvasPane = workspaceState.panes[0];
              if (canvasPane?.hidden) {
                workspaceDispatch({ type: "restore", id: "canvas" });
                setTimeout(() => ws.triggerLocate({ fileId }), 200);
              } else {
                workspaceDispatch({ type: "focus", id: "canvas" });
                ws.triggerLocate({ fileId });
              }
            }}
            onCopyText={copyText}
            onRevealPath={
              ws.host.native
                ? (fullPath) => void ws.host!.native!.revealInFinder(fullPath)
                : undefined
            }
            onReuseGeneration={isDesktop && !ws.roomClosed ? reuseGeneration : undefined}
          />
        </Suspense>
      )}

      {/* ── Authentic 5-Tab Application Settings Dialog ── */}
      {settingsTab && isDesktop && (
        <Suspense fallback={null}>
          <LazyApplicationSettingsDialog
            initialTab={settingsTab}
            themePreference={themePreference}
            onThemePreferenceChange={setThemePreference}
            trackpadZoomSpeed={trackpadZoomSpeed}
            onTrackpadZoomSpeedChange={setTrackpadZoomSpeed}
            inputDeviceMode={inputDeviceMode}
            onInputDeviceModeChange={(mode) => {
              setInputDeviceMode(mode);
              window.localStorage.setItem("corestudio.v2.inputDevice", mode);
            }}
            providerConfig={ws.providerConfig}
            onSaveProvider={ws.saveProvider}
            onDeleteProvider={ws.deleteProvider}
            onTestProvider={
              ws.client
                ? (provider, draft) =>
                    ws.client!.testGenerationProvider(provider, draft)
                : undefined
            }
            kernelBaseUrl={ws.host.kernelBaseUrl}
            activeProjectName={ws.snapshot?.meta.name}
            activeBoardUrl={ws.snapshot?.boardUrl}
            linked={ws.linked}
            onLinkDirectory={handleLinkDirectory}
            onPauseDirectory={async (id, paused) => {
              if (!ws.activeProjectId) return;
              await ws.client!.pauseDirectory(ws.activeProjectId, id, paused);
              await ws.refreshLinked();
            }}
            onUnlinkDirectory={(id) => void ws.unlinkDirectory(id)}
            onRefreshLinked={() => void ws.refreshLinked()}
            onRevealPath={
              ws.host.native
                ? (fullPath) => void ws.host!.native!.revealInFinder(fullPath)
                : undefined
            }
            onCopyText={(text, label) => void copyTextWithNotice(text, label)}
            appVersion={ws.host.appVersion}
            buildId={ws.host.buildId}
            onClose={() => setSettingsTab(null)}
          />
        </Suspense>
      )}

      {/* ── Authentic v1 Status Toast & Agent Delivery Notice ── */}
      {feedback && (
        <div role="status" className={centerLoading ? "project-loading-center" : "project-loading-announcement"}>
          {centerLoading && <span className="project-spinner" aria-hidden="true" />}
          {feedback.source === "create" ? copy.welcome.creating : copy.welcome.opening}
        </div>
      )}
      {(ws.error || ws.saveError) ? (
        <div className="project-status-toast project-status-toast--failed" role="alert">
          <span>{ws.saveError ? `尚未保存 · ${ws.saveError}` : ws.error}</span>
          {ws.conflicted ? (
            <>
              <button className="project-status-toast__action" onClick={() => ws.resolveConflict(true)}>保留本地</button>
              <button className="project-status-toast__action" onClick={() => ws.resolveConflict(false)}>采用对方</button>
            </>
          ) : ws.saveError ? (
            <SaveActions ws={ws} />
          ) : (
            <button className="project-status-toast__action" onClick={ws.clearError}>关闭</button>
          )}
        </div>
      ) : !ws.loadingProject && !ws.notice && ws.deliveryNotice && (
        <div className="project-status-toast project-status-toast--success" role="status" aria-live="polite">
          <span className="project-status-toast__dot project-status-toast__dot--success" aria-hidden="true" />
          <span>
            Agent 已交付：
            {ws.deliveryNotice.task ||
              `${ws.deliveryNotice.elementIds.length} 项产物`}
          </span>
          {ws.deliveryNotice.elementIds[0] && (
            <button
              type="button"
              className="project-status-toast__action"
              onClick={() => {
                locateCanvasElement(ws.deliveryNotice!.elementIds[0]);
                ws.dismissDeliveryNotice();
              }}
            >
              定位查看
            </button>
          )}
          <button
            type="button"
            className="project-status-toast__action"
            onClick={ws.dismissDeliveryNotice}
          >
            关闭
          </button>
        </div>
      )}
      {ws.notice && !ws.error && !ws.saveError && !ws.loadingProject && (
        <div className="project-status-toast project-status-toast--notice" role="status" aria-live="polite">
          {ws.notice}
        </div>
      )}
    </div>
  );
};
