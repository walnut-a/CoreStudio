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
import { useWorkspace as useKernelWorkspace } from "../client/useWorkspace";
import type { ComposerDraft, GenerationReuseDraft } from "../generation/GenerationComposer";
import {
  MaterialsBrowser,
  type CanvasMaterialItem,
} from "../workspace/MaterialsBrowser";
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
import { cardOf } from "../../kernel/cards";
import { copy } from "../ui/copy";
import type { RecentProjectEntry, Slide } from "../ui/uiTypes";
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
import "../ui/RuntimeIdentityBadge.css";
import "./App.css";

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
  if (item.kind === "markdown") {
    return {
      key: `canvas:${item.elementId}`,
      source: "canvas",
      kind: "markdown",
      elementId: item.elementId,
      assetRef: item.assetRef,
      markdown: item.markdown ?? "",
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
      kind: "markdown",
      asset: target.assetRef ?? "",
      inline: target.markdown,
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
  if (slide.kind === "markdown") {
    return {
      key: slide.id,
      source: "canvas",
      kind: "markdown",
      elementId: slide.elementId || slide.id,
      assetRef: slide.asset || undefined,
      markdown: slide.inline ?? "",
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
    layout: createWorkspace(), composerOpen: false, draft: { current: undefined },
  }, [key]);
  useLayoutEffect(() => {
    if (key) states.current.set(key, tab);
    for (const id of states.current.keys()) {
      if (!ws.tabs.some(t => t.roomId === id)) states.current.delete(id);
    }
  }, [key, tab, ws.tabs]);

  return <ProjectShell key={key} {...{ ws, tab, navCollapsed, setNavCollapsed, tabOrder, setTabOrder }} />;
};

const ProjectShell: React.FC<{
  ws: ReturnType<typeof useKernelWorkspace>;
  tab: TabState;
  navCollapsed: boolean;
  setNavCollapsed: React.Dispatch<React.SetStateAction<boolean>>;
  tabOrder: string[];
  setTabOrder: (paths: string[]) => void;
}> = ({ ws, tab, navCollapsed, setNavCollapsed, tabOrder, setTabOrder }) => {
  const [composerOpen, setComposerOpen] = useState(tab.composerOpen);
  const [reuseDraft, setReuseDraft] = useState<GenerationReuseDraft | null>(null);
  const [settingsTab, setSettingsTab] = useState<SettingsTab | null>(null);
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [fitSignal, setFitSignal] = useState(0);
  const [exportSignal, setExportSignal] = useState(0);
  const [gridToggleSignal, setGridToggleSignal] = useState(0);
  const [helpSignal, setHelpSignal] = useState(0);
  const [isImageCropping, setIsImageCropping] = useState(false);
  const placeLinked = useRef<((ids: string[]) => void) | null>(null);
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
    });
    setComposerOpen(true);
  };

  // Wire native OS menu actions (`Cmd+O`, `Cmd+Shift+N`)
  useEffect(() => {
    const native = ws.host?.native;
    if (!native) return;
    return native.onMenuAction((action) => {
      if (action === "open-project") {
        void native.pickDirectory("打开 CoreStudio 项目文件夹").then((dir) => {
          if (dir) void ws.openProjectPath(dir);
        });
      } else if (action === "new-project") {
        void native.pickDirectory("选择新建项目的文件夹").then((dir) => {
          if (dir) void ws.createProjectAtPath(dir);
        });
      }
    });
  }, [ws.host?.native, ws.openProjectPath, ws.createProjectAtPath]);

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
  const canvasItems = useMemo<CanvasMaterialItem[]>(() => {
    if (!ws.snapshot) return [];
    const items: CanvasMaterialItem[] = [];
    const seenFileIds = new Set<string>();
    for (const el of ws.snapshot.scene.elements) {
      if (el.isDeleted) continue;
      if (el.type === "image" && typeof el.fileId === "string") {
        if (seenFileIds.has(el.fileId)) continue;
        seenFileIds.add(el.fileId);
        const rec = ws.snapshot.imageRecords[el.fileId];
        const promptTitle = rec?.prompt?.trim().replace(/\s+/g, " ");
        const cleanTitle =
          rec?.fileName?.trim() ||
          (promptTitle
            ? promptTitle.length > 32
              ? `${promptTitle.slice(0, 32)}…`
              : promptTitle
            : `图片 ${el.fileId.slice(0, 6)}`);
        items.push({
          id: `img:${el.fileId}`,
          elementId: el.id,
          fileId: el.fileId,
          kind: "image",
          sourceType: rec?.sourceType === "generated" ? "generated" : "imported",
          title: cleanTitle,
          meta: rec
            ? `${Math.round(rec.width)} × ${Math.round(rec.height)} px`
            : "Image",
          revision: rec?.contentHash ?? rec?.assetPath,
          aspectRatio:
            rec && rec.width > 0 && rec.height > 0
              ? rec.width / rec.height
              : el.width > 0 && el.height > 0
              ? el.width / el.height
              : undefined,
        });
      } else if (el.type === "embeddable") {
        const card = cardOf(el);
        if (card) {
          items.push({
            ...card,
            id: `${card.kind}:${el.id}`,
            elementId: el.id,
            meta: card.kind === "html" ? "HTML 演示" : card.attachment ? "项目附件" : "Markdown",
          });
        }
      }
    }
    return items;
  }, [ws.snapshot]);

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

  const copyTextWithNotice = useCallback(
    async (text: string, label: string) => {
      if (ws.host?.native) {
        await ws.host.native.copyText(text);
      } else if (navigator.clipboard) {
        await navigator.clipboard.writeText(text);
      }
      ws.showNotice(`已复制${label}`);
    },
    [ws.host?.native, ws.showNotice],
  );

  const orderedNavTabs = useMemo<DesktopProjectTabItem[]>(() => {
    const raw = ws.tabs
      .filter((t): t is typeof t & { projectPath: string } => Boolean(t.projectPath))
      .map((t) => ({ projectPath: t.projectPath, name: t.name }));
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

  const recentProjectEntries = useMemo<RecentProjectEntry[]>(
    () =>
      ws.projects.map((p) => ({
        name: p.name,
        projectPath: p.projectPath,
        lastOpenedAt: p.updatedAt || new Date().toISOString(),
      })),
    [ws.projects],
  );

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

  const handleOpenFolder = async () => {
    const dir = await ws.host?.native?.pickDirectory("打开 CoreStudio 项目文件夹");
    if (dir) await ws.openProjectPath(dir);
  };

  const handleCreateProject = async () => {
    const dir = await ws.host?.native?.pickDirectory("选择新建项目的空文件夹");
    if (dir) await ws.createProjectAtPath(dir);
  };

  const handleLinkDirectory = async () => {
    const dir = await ws.host?.native?.pickDirectory("选择要关联的本地素材目录");
    if (dir) await ws.linkDirectory(dir);
  };

  const activeProjectPath = ws.snapshot?.projectPath ?? null;
  const materialsPane = workspaceState.panes.find(
    (p): p is GridPane => p.kind === "grid",
  );
  const filePanes = workspaceState.panes.filter(
    (p): p is FilePane => p.kind === "file",
  );

  const fileTargets = filePanes.map(pane => liveTargets.get(pane.file.id) ?? slideToTarget(pane.file));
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

  const navToggle =
    isDesktop && navCollapsed ? (
      <NavigationToggle
        collapsed={true}
        onClick={() => setNavCollapsed(false)}
      />
    ) : undefined;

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
      {/* ── Authentic v1 Left Desktop Project Navigation ── */}
      {isDesktop && (
        <ProjectNavigation
          collapsed={navCollapsed}
          tabs={orderedNavTabs}
          activeProjectPath={activeProjectPath}
          theme={theme}
          onCollapse={() => setNavCollapsed(true)}
          onShowHome={() => void ws.selectTab(null)}
          onActivateProject={(projectPath) => {
            const match = ws.tabs.find((t) => t.projectPath === projectPath);
            if (match) void ws.selectTab(match.projectId);
            else void ws.openProjectPath(projectPath);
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
            loading={false}
            onCreateProject={() => void handleCreateProject()}
            onOpenProject={() => void handleOpenFolder()}
            recentProjects={recentProjectEntries}
            openProjectPaths={orderedNavTabs.map((t) => t.projectPath)}
            recentProjectsLoadStatus="loaded"
            onOpenRecentProject={(projectPath) => void ws.openProjectPath(projectPath)}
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
              projectName={ws.snapshot.meta.name}
              navigationToggle={isDesktop && (
                <NavigationToggle collapsed={navCollapsed} onClick={() => setNavCollapsed(v => !v)} />
              )}
              onFit={() => setFitSignal((s) => s + 1)}
              onToggleGrid={() => setGridToggleSignal((s) => s + 1)}
              onExport={() => setExportSignal((s) => s + 1)}
              onRevealProject={
                ws.host.native && ws.snapshot.projectPath
                  ? () => void ws.host!.native!.revealInFinder(ws.snapshot!.projectPath!)
                  : undefined
              }
              onShowHelp={() => setHelpSignal((s) => s + 1)}
              onCopyForAgent={() =>
                void copyTextWithNotice(ws.snapshot!.boardUrl, "内嵌画布链接")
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
                            placeLinked.current?.([fileId])
                          }
                          onCopyText={(text, label) =>
                            void copyTextWithNotice(text, label)
                          }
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

                {materialsPane && (
                  <MaterialsBrowser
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
                    onCopyText={(text, label) =>
                      void copyTextWithNotice(text, label)
                    }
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
                    onLinkDirectory={() => void handleLinkDirectory()}
                    onLinkFolderPath={(folderPath) =>
                      void ws.linkDirectory(folderPath)
                    }
                    onUnlinkDirectory={(id) => void ws.unlinkDirectory(id)}
                    onRefreshLinked={() => void ws.refreshLinked()}
                    onPlaceLinkedFiles={(files) => {
                      placeLinked.current?.(files.map((file) => file.id));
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
                  />
                )}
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
                  placeLinkedRef={placeLinked}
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
                        onCopyText={(text, label) => void copyTextWithNotice(text, label)}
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
                    onStartGeneration={ws.startGeneration}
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
            onPlaceLinked={(fileId) => placeLinked.current?.([fileId])}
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
            onCopyText={(text, label) => void copyTextWithNotice(text, label)}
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
            onLinkDirectory={() => void handleLinkDirectory()}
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
      {(ws.error || ws.saveError) ? (
        <div className="project-status-toast project-status-toast--failed" role="alert">
          <span>{ws.saveError ? `尚未保存 · ${ws.saveError}` : ws.error}</span>
          {ws.conflicted ? (
            <>
              <button className="project-status-toast__action" onClick={() => ws.resolveConflict(true)}>保留本地</button>
              <button className="project-status-toast__action" onClick={() => ws.resolveConflict(false)}>采用对方</button>
            </>
          ) : ws.saveError ? (
            <button className="project-status-toast__action" onClick={() => void ws.flushPendingSave()}>重试</button>
          ) : (
            <button className="project-status-toast__action" onClick={ws.clearError}>关闭</button>
          )}
        </div>
      ) : ws.loadingProject ? (
        <div className="project-status-toast" role="status">正在打开项目…</div>
      ) : ws.deliveryNotice && (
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
      {ws.notice && !ws.deliveryNotice && !ws.error && !ws.saveError && !ws.loadingProject && (
        <div className="project-status-toast" role="status" aria-live="polite">
          <span className="project-status-toast__dot" aria-hidden="true" />
          <span>{ws.notice}</span>
        </div>
      )}
    </div>
  );
};
