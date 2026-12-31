import { useAppUpdate } from "../ui/useAppUpdate";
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
import { WorkbenchCanvas, type CanvasHost } from "../canvas/host";
import { readItems } from "../../kernel/sceneModel";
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
import { isSettingsShortcut } from "../ui/shortcuts";
import type { Placement } from "../ui/splitLayout";
import { collectCanvasMaterials, type MaterialList } from "../workspace/canvasMaterials";
import { copy, useDesktopLocale } from "../ui/copy";
import { projectFolderIcon } from "../ui/CoreStudioIcons";
import { ProjectCover, ProjectCoverContext, coverKey, projectCoverKey, loadProjectCovers } from "../ui/ProjectCover";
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
  const base = {
    source: "canvas" as const, elementId: item.elementId, title: item.title,
    key: item.elementId ? `canvas:${item.elementId}` : `generation:${item.fileId}`,
  };
  if (item.kind === "image" && item.fileId) {
    return { ...base, kind: item.kind, fileId: item.fileId, meta: item.meta };
  }
  if (item.kind === "html" && item.assetRef) {
    return { ...base, kind: item.kind, assetRef: item.assetRef };
  }
  if (item.kind === "markdown" || item.kind === "text") {
    return { ...base, kind: item.kind, assetRef: item.assetRef,
      markdown: item.markdown ?? "", documentBundle: item.documentBundle };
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
  const base = { id: target.key, name: target.title, sourceType: target.source, kind: target.kind };
  if (target.source === "linked") {
    return { ...base, source: target.relative, fileId: target.fileId, asset: target.fileId };
  }
  const elementId = target.elementId;
  if (target.kind === "image") {
    return { ...base, elementId, fileId: target.fileId, asset: target.fileId, meta: target.meta };
  }
  if (target.kind === "html") return { ...base, elementId, asset: target.assetRef };
  return { ...base, elementId, asset: target.assetRef ?? "", inline: target.markdown, documentBundle: target.documentBundle };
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
  layout: ReturnType<typeof createWorkspace>;
  composerOpen: boolean;
  draft: React.MutableRefObject<ComposerDraft | undefined>;
}

export const App: React.FC = () => {
  const ws = useKernelWorkspace();
  const [navCollapsed, setNavCollapsed] = useState(false);
  const [tabOrder, setTabOrder] = useState<string[]>([]);
  const [galleryMemory] = useState(() => new Map<string, import("../workspace/ImmersiveGallery").GalleryPosition>());
  const states = useRef(new Map<string, TabState>());
  const key = ws.snapshot?.roomId ?? "";
  const resume = ws.host?.updateSession;
  useEffect(() => {
    if (resume) {
      setNavCollapsed(resume.collapsed);
      setTabOrder(resume.tabs.map(t => t.path));
    }
  }, [resume]);
  const tab = useMemo(() => {
    const existing = states.current.get(key);
    if (existing) return existing;
    const previous = resume?.tabs.find(t => t.path === ws.snapshot?.projectPath);
    return {
      layout: previous?.layout ?? createWorkspace(), composerOpen: previous?.composerOpen ?? false,
      browser: previous?.browser ?? {}, draft: { current: previous?.draft },
    };
  }, [key, resume, ws.snapshot?.projectPath]);
  useLayoutEffect(() => ws.host?.updates?.onPrepare(async () => {
    if (ws.loadingProject || !(await ws.flushPendingSave()) || ws.hasPendingSave()) return null;
    const tabs = ws.tabs.flatMap(t => {
      if (!t.projectPath || t.closing) return [];
      const state = states.current.get(t.roomId);
      return [{
        path: t.projectPath, view: ws.tabViewport(t.projectId),
        layout: state?.layout, composerOpen: state?.composerOpen, draft: state?.draft.current,
        browser: state && { ...state.browser, positions: undefined },
      }];
    });
    const order = new Map(tabOrder.map((path,i) => [path,i]));
    tabs.sort((a,b) => (order.get(a.path) ?? Infinity) - (order.get(b.path) ?? Infinity));
    return { tabs, active: ws.snapshot?.projectPath ?? null, collapsed: navCollapsed };
  }), [ws, tabOrder, navCollapsed]);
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

  const active = ws.tabs.find(t => t.roomId === key);
  return (
    <ProjectCoverContext.Provider value={active && projectCoverKey(active)}>
      <ProjectShell key={key} {...{ ws, tab, covers, galleryMemory, navCollapsed, setNavCollapsed, tabOrder, setTabOrder }} />
    </ProjectCoverContext.Provider>
  );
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
        ? await native.saveFile({ defaultName: copy.projectStatus.recovery, data: new TextEncoder().encode(JSON.stringify(scene)) })
        : await native.saveRecoveryCopy(ws.snapshot.projectId, ws.snapshot.roomId, scene);
      if (file) setResult(copy.projectStatus.savedAs(file));
    } catch (error) {
      setResult(error instanceof Error ? error.message : copy.projectStatus.saveFailed);
      setFallback(true);
    } finally {
      setBusy(false);
    }
  };
  if (confirm) return <>
    <span>{copy.projectStatus.discardPrompt}</span>
    <button className="project-status-toast__action" onClick={() => {
      void ws.discardAndLeave(confirm === "reload");
      setConfirm(null);
    }}>{confirm === "reload" ? copy.projectStatus.confirmReload : copy.projectStatus.confirmClose}</button>
    <button className="project-status-toast__action" onClick={() => setConfirm(null)}>{copy.welcome.cancel}</button>
  </>;
  return <>
    {result && <span>{result}</span>}
    <button className="project-status-toast__action" disabled={busy} onClick={() => void ws.flushPendingSave()}>{copy.browse.retry}</button>
    {native && <>
      <button className="project-status-toast__action" disabled={busy} onClick={() => void saveCopy()}>{copy.projectStatus.saveCopy}</button>
      {fallback && <button className="project-status-toast__action" disabled={busy} onClick={() => void saveCopy(true)}>{copy.projectStatus.saveCanvas}</button>}
      <button className="project-status-toast__action" disabled={busy} onClick={() => setConfirm("reload")}>{copy.projectStatus.discardReload}</button>
      <button className="project-status-toast__action" disabled={busy} onClick={() => setConfirm("close")}>{copy.projectStatus.discardClose}</button>
    </>}
  </>;
}

const ImmersiveGallery = lazy(() => import("../workspace/ImmersiveGallery"));

const ProjectShell: React.FC<{
  ws: ReturnType<typeof useKernelWorkspace>;
  tab: TabState;
  galleryMemory: Map<string, import("../workspace/ImmersiveGallery").GalleryPosition>;
  covers: ReadonlyMap<string, React.ReactNode>;
  navCollapsed: boolean;
  setNavCollapsed: React.Dispatch<React.SetStateAction<boolean>>;
  tabOrder: string[];
  setTabOrder: (paths: string[]) => void;
}> = ({ ws, tab, covers, galleryMemory, navCollapsed, setNavCollapsed, tabOrder, setTabOrder }) => {
  const [gallery, setGallery] = useState<"canvas" | "project" | null>(null);
  const [comparison] = useState(() => new Comparison());
  const locale = useDesktopLocale();
  const [composerOpen, setComposerOpen] = useState(tab.composerOpen);
  const [reuseDraft, setReuseDraft] = useState<GenerationReuseDraft | null>(null);
  const update = useAppUpdate(ws.host?.updates);
  const [settingsTab, setSettingsTab] = useState<SettingsTab | null>(null);
  const [managing, setManaging] = useState<HTMLElement | null>(null);
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [isImageCropping, setIsImageCropping] = useState(false);
  const canvasHost = useRef<CanvasHost | null>(null);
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
    onReturn?: (index: number) => void;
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
      ? copy.projectStatus.openFolder : copy.projectStatus.newFolder);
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
  const committedMaterials = useRef<{ locale: string; list: MaterialList } | undefined>(undefined);
  const scene = ws.snapshot?.scene;
  const imageRecords = ws.snapshot?.imageRecords;
  const placements = useMemo(() => readItems(scene?.elements ?? []), [scene]);
  const materials = useMemo(() => collectCanvasMaterials(
    placements, imageRecords ?? {},
    committedMaterials.current?.locale === locale ? committedMaterials.current.list : undefined,
  ), [placements, imageRecords, locale]);
  useLayoutEffect(() => { committedMaterials.current = { locale, list: materials }; }, [materials, locale]);
  const canvasItems = materials.items;

  // Refresh only open projects. The home screen must never open a recent folder or take its lease.
  useEffect(() => {
    const doc = appRootRef.current?.ownerDocument;
    const view = doc?.defaultView;
    const { client } = ws;
    if (!doc || !view || !client || ws.host?.mode !== "desktop" || !ws.tabs.length) return;
    const active = ws.snapshot?.roomId;
    let disposed = false;
    const refresh = async () => {
      const { refreshCover } = await loadProjectCovers();
      const seen = new Set<string>();
      for (const t of ws.tabs) {
        if (disposed) break;
        if (t.closing || !t.projectPath || (active && t.roomId !== active)) continue;
        const key = projectCoverKey(t);
        if (!key || seen.has(key)) continue;
        seen.add(key);
        await refreshCover(key, { client, projectId: t.projectId }, doc, { previousKey: coverKey(t.projectPath, t.projectId) })
          .catch(() => {});
      }
    };
    const timer = view.setTimeout(() => void refresh().catch(() => {}), active ? 550 : 0);
    return () => { disposed = true; view.clearTimeout(timer); };
  }, [ws.client, ws.host?.mode, ws.tabs, ws.snapshot?.roomId, ws.snapshot?.seq, ws.libraryVersion]);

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

  const activePreview = quickLookState?.items[quickLookState.index];
  useEffect(() => {
    // Another client can remove the card that hosts the live preview portal.
    if (activePreview?.source === "canvas" && activePreview.kind === "html" &&
        !liveTargets.has(activePreview.key)) setQuickLookState(null);
  }, [activePreview, liveTargets]);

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
    (item: CanvasMaterialItem, sequence?: CanvasMaterialItem[], onReturn?: (index: number) => void) => {
      const items = sequence
        ? sequence.map(canvasItemToTarget).filter((target): target is PreviewTarget => target !== null)
        : canvasTargets;
      const key = canvasItemToTarget(item)?.key;
      const idx = items.findIndex(target => target.key === key);
      if (idx >= 0) {
        setQuickLookState({ items, index: idx, onReturn });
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

  // Explicit user actions reveal the canvas. Remote viewport changes leave
  // the current split layout alone.
  useLayoutEffect(() => {
    if (ws.locateSignal?.revealCanvas) workspaceDispatch({ type: "revealCanvas" });
  }, [ws.locateSignal]);

  const locateCanvasElement = (elementId: string) => ws.triggerLocate({ elementId });
  const locateFile = (fileId: string) => ws.triggerLocate({ fileId });
  const placeOnCanvas = useCallback(async (input: Parameters<CanvasHost["place"]>[0]) => {
    if (!await canvasHost.current?.place(input)) return false;
    workspaceDispatch({ type: "revealCanvas" });
    return true;
  }, []);

  // Global ⌘, shortcut opens Settings cleanly on desktop
  useEffect(() => {
    if (ws.host?.mode !== "desktop") return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (isSettingsShortcut(e) && !e.defaultPrevented && !e.isComposing) {
        e.preventDefault();
        if (!e.repeat) setSettingsTab((prev) => (prev ? null : "general"));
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
      if ((e.target as HTMLElement)?.closest?.("button,input,textarea,select,[contenteditable=true],[role=dialog],[data-source-row],.v2-split-pane")) return;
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
    for (const el of placements) {
      if (!ids.has(el.id) || el.kind !== "image" || !el.fileId) continue;
      const crop = el.crop ?? undefined;
      const ambiguous = files.has(el.fileId) && JSON.stringify(files.get(el.fileId)) !== JSON.stringify(crop);
      files.set(el.fileId, ambiguous ? null : crop);
    }
    return files;
  }, [selectedIds, placements]);

  const selectedElement = selectedIds.length === 1
    ? placements.find(item => item.id === selectedIds[0]) : undefined;

  const selectedImageRecord = useMemo(() => {
    if (
      !ws.snapshot ||
      !selectedElement ||
      selectedElement.kind !== "image" ||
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
    try { await copyText(text); ws.showNotice(copy.workbench.copySucceeded(label)); }
    catch { ws.showNotice(copy.projectStatus.clipboardDenied); }
  }, [copyText, ws.showNotice]);

  const orderedNavTabs = useMemo<DesktopProjectTabItem[]>(() => {
    const raw = ws.tabs
      .filter((t): t is typeof t & { projectPath: string } => Boolean(t.projectPath))
      .map((t) => ({
        projectPath: t.projectPath,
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

  const removeRecent = async (path: string, projectId?: string) => {
    const id = projectId ?? ws.projects.find(project => project.projectPath === path)?.projectId;
    try {
      await ws.client!.forgetProject(path);
      if (id) {
        const key = coverKey(path, id);
        await loadProjectCovers().then(cache => cache.forgetCover(key)).catch(() => {});
      }
      await ws.refreshProjects();
    } catch { ws.showNotice(copy.welcome.removeProjectFailed); }
  };

  if (ws.bootError) {
    return (
      <div className="image-board-app v2-center-state" data-theme={theme}>
        <h2>{copy.projectStatus.kernelOffline}</h2>
        <p>{ws.bootError}</p>
      </div>
    );
  }

  if (!ws.host || !ws.client) {
    return (
      <div className="image-board-app v2-center-state" data-theme={theme}>
        <p>{copy.projectStatus.connecting}</p>
      </div>
    );
  }

  const isDesktop = ws.host.mode === "desktop";
  const isMacDesktop = isDesktop && ws.host.platform === "darwin";
  const hasRunningJobs = ws.generationJobs.some((j) => j.status === "running");

  const handleLinkDirectory = async (paths?: string[]) => {
    if (paths) return ws.linkDirectories(paths);
    const dir = await ws.host?.native?.pickDirectory(copy.projectStatus.pickDirectory);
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
      lang={locale}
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
            onRemoveRecentProject={removeRecent}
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
            const doc = appRootRef.current?.ownerDocument;
            if (match) void ws.closeTab(match.projectId, async tab => {
              const key = projectCoverKey(tab);
              if (!key || !doc || !ws.client) return;
              const { refreshCover } = await loadProjectCovers();
              await refreshCover(key, { client: ws.client, projectId: tab.projectId }, doc, {
                previousKey: coverKey(projectPath, tab.projectId), closing: true,
              });
            });
          }}
          onReorderProjects={(paths) => setTabOrder(paths)}
          updateAvailable={update?.available}
          onOpenSettings={() => setSettingsTab(update?.available ? "about" : "general")}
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
            onCopyPath={path => void copyTextWithNotice(path, copy.projectStatus.projectPath)}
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
              onGallery={isDesktop ? setGallery : undefined}
              workspaceLabel={ws.snapshot.meta.workspaceId ? copy.projectMenu.switchCanvas : copy.projectMenu.switchProject}
              onWorkspace={isDesktop ? setManaging : undefined}
              projectName={orderedNavTabs.find(t => t.projectPath === activeProjectPath)?.name ?? ws.snapshot.meta.name}
              navigationToggle={navToggle}
              onFit={() => canvasHost.current?.fit()}
              onToggleGrid={WorkbenchCanvas.supports("toggleGrid") ? () => canvasHost.current?.toggleGrid?.() : undefined}
              onExport={WorkbenchCanvas.supports("exportImage") ? () => canvasHost.current?.exportImage?.() : undefined}
              onRevealProject={
                ws.host.native && ws.snapshot.projectPath
                  ? () => void ws.host!.native!.revealInFinder(ws.snapshot!.workspacePath ?? ws.snapshot!.projectPath!)
                  : undefined
              }
              onShowHelp={WorkbenchCanvas.supports("showHelp") ? () => canvasHost.current?.showHelp?.() : undefined}
              receiving={ws.snapshot.meta.agentAccess?.enabled !== false}
              onToggleReceiving={isDesktop && !ws.snapshot.readOnlyReason ? () => {
                const { projectId, roomId, meta } = ws.snapshot!;
                const enabled = meta.agentAccess?.enabled === false;
                void ws.client!.setAgentAccess(projectId, roomId, enabled).then(
                  () => ws.showNotice(enabled ? copy.projectStatus.resumed : copy.projectStatus.paused),
                  err => ws.showNotice(err instanceof Error ? err.message : String(err)),
                );
              } : undefined}
              onCopyForAgent={ws.snapshot.boardUrl ? () =>
                void copyTextWithNotice(ws.snapshot!.boardUrl, copy.applicationSettings.boardLink) : undefined
              }
              onSettings={() => setSettingsTab("general")}
            >
              {runtimeBadge}
              <WorkspaceTools captions={captions} />
            </WorkbenchTopbar>
          )}

          {gallery && <Suspense fallback={null}>
            <ImmersiveGallery ws={ws} initial={gallery} memory={galleryMemory}
              selected={selectedIds.length === 1 ? selectedIds[0] : undefined}
              onCopyText={copyTextWithNotice} onClose={() => setGallery(null)} />
          </Suspense>}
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
                          onLocateFileId={locateFile}
                          onPlaceLinked={(fileId) =>
                            placeOnCanvas([fileId])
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
                      {ws, onPlace: id => placeOnCanvas(["asset:" + id])} : undefined}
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
                    onLocateFileId={locateFile}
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
                      ? placeOnCanvas
                      : undefined}
                    onLinkDirectory={handleLinkDirectory}
                    onNotice={ws.showNotice}
                    onUnlinkDirectory={(id) => void ws.unlinkDirectory(id)}
                    onRefreshLinked={() => void ws.refreshLinked()}
                    onPlaceLinkedFiles={(files) => {
                      void placeOnCanvas(files.map((file) => file.id));
                    }}
                    onSplitLinkedFiles={(files, placement) => {
                      const slides = files
                        .map(linkedFileToTarget)
                        .map(targetToSlide);
                      openSlides(slides, materialsId, placement);
                    }}
                    onBrowseLinkedFile={file => {
                      const slide = targetToSlide(linkedFileToTarget(file));
                      workspaceDispatch({ type: "open", files: [slide], ids: [slide.id], preview: true });
                    }}
                    onQuickLookLinkedFile={(file, files, onReturn) => {
                      const index = files.findIndex(f => f.id === file.id);
                      if (index >= 0) setQuickLookState({ items: files.map(linkedFileToTarget), index, onReturn });
                    }}
                    onManageLinked={(favorites) => setSettingsTab(favorites ? "favorites" : "linked")}
                  />}
                </Suspense>
              </>
            }
          >
            <div className="image-board-canvas">
              <Suspense
                fallback={
                  <div className="v2-center-state">
                    <p>{copy.projectStatus.loadingCanvas}</p>
                  </div>
                }
              >
                <WorkbenchCanvas
                  key={ws.session}
                  hostRef={canvasHost}
                  linked={ws.linked}
                  readOnly={ws.roomClosed}
                  client={ws.client}
                  snapshot={ws.snapshot}
                  theme={theme}
                  appRootRef={appRootRef}
                  wheelZoomSensitivity={ZOOM_SENSITIVITY[trackpadZoomSpeed]}
                  remoteSceneVersion={ws.remoteSceneVersion}
                  locateSignal={ws.locateSignal}
                  composerOpen={composerOpen}
                  referenceHandle={composerOpen && selectedImageRecord && !isImageCropping && (
                    <span className="canvas-reference-handle" draggable title={copy.projectStatus.useReference}
                      onDragStart={e => {
                        e.dataTransfer.effectAllowed = "copy";
                        e.dataTransfer.setData("application/x-corestudio-reference", JSON.stringify([ws.snapshot!.projectId, selectedImageRecord.fileId, "selection"]));
                      }}>
                      <AssetThumb source="canvas" projectId={ws.snapshot.projectId} client={ws.client} fileId={selectedImageRecord.fileId} revision={selectedImageRecord.contentHash} alt={copy.projectStatus.useReference} />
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
                        onLocateFileId={locateFile}
                        onRevealPath={ws.host.native ? (path) => void ws.host?.native?.revealInFinder(path) : undefined}
                        onReuseGeneration={isDesktop && !ws.roomClosed ? reuseGeneration : undefined}
                      />
                    </Suspense>
                  )}
                  stylePopover={!composerOpen && !isImageCropping && !quickLookState && (
                    selectedElement && selectedElement.kind !== "image" ? (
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
                  onCopyReference={text => void copyTextWithNotice(text, copy.projectStatus.selectionReference)}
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
            canvasHost={canvasHost}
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
            onClose={() => {
              setQuickLookState(null);
              quickLookState.onReturn?.(quickLookState.index);
            }}
            onOpenInSplit={openSplit}
            onPlaceLinked={(fileId) => placeOnCanvas([fileId])}
            onLocate={locateCanvasElement}
            onLocateFileId={locateFile}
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
            update={update}
            directoryClient={ws.client ?? undefined}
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
          <span>{ws.saveError ? copy.projectStatus.unsaved(ws.saveError) : ws.error}</span>
          {ws.conflicted ? (
            <>
              <button className="project-status-toast__action" onClick={() => ws.resolveConflict(true)}>{copy.projectStatus.keepLocal}</button>
              <button className="project-status-toast__action" onClick={() => ws.resolveConflict(false)}>{copy.projectStatus.useIncoming}</button>
            </>
          ) : ws.saveError ? (
            <SaveActions ws={ws} />
          ) : (
            <button className="project-status-toast__action" onClick={ws.clearError}>{copy.applicationSettings.close}</button>
          )}
        </div>
      ) : !ws.loadingProject && !ws.notice && ws.deliveryNotice && (
        <div className="project-status-toast project-status-toast--success" role="status" aria-live="polite">
          <span className="project-status-toast__dot project-status-toast__dot--success" aria-hidden="true" />
          <span>
            {copy.projectStatus.delivered}
            {ws.deliveryNotice.task ||
              copy.projectStatus.deliveryCount(ws.deliveryNotice.elementIds.length)}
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
              {copy.projectStatus.locateResult}
            </button>
          )}
          <button
            type="button"
            className="project-status-toast__action"
            onClick={ws.dismissDeliveryNotice}
          >
            {copy.applicationSettings.close}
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
