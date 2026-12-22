import React, {
  Suspense,
  lazy,
  useCallback,
  useEffect,
  useMemo,
  useState,
} from "react";
import type { LinkedFileEntry } from "../client/types";
import { useWorkspace } from "../client/useWorkspace";
import { GenerationComposer } from "../generation/GenerationComposer";
import { InspectorPanel } from "../workspace/InspectorPanel";
import {
  MaterialsDrawer,
  type CanvasMaterialItem,
  type DrawerTab,
} from "../workspace/MaterialsDrawer";
import type { PreviewTarget } from "../workspace/SplitPaneViewer";
import {
  agentBridgeIcon,
  imageAssetsIcon,
  leftSidebarIcon,
  paneExpandIcon,
  paneMinimizeIcon,
  plusIcon,
  projectFolderIcon,
  rightDockIcon,
  themeDarkIcon,
  themeLightIcon,
} from "./CoreStudioIcons";
import { ProjectNavigation } from "./ProjectNavigation";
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

const LazyProviderSettingsModal = lazy(async () => {
  const mod = await import("../generation/ProviderSettingsModal");
  return { default: mod.ProviderSettingsModal };
});

const PRESENTATION_PREFIX = "corestudio-presentation://";
const NOTE_LINK = "corestudio-note://markdown";

function canvasItemToTarget(item: CanvasMaterialItem): PreviewTarget | null {
  if (item.kind === "image" && item.fileId) {
    return {
      key: `canvas:${item.elementId}`,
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

export const App: React.FC = () => {
  const ws = useWorkspace();
  const [navCollapsed, setNavCollapsed] = useState(false);
  const [drawerOpen, setDrawerOpen] = useState(true);
  const [drawerTab, setDrawerTab] = useState<DrawerTab>("canvas");
  const [inspectorEnabled, setInspectorEnabled] = useState(true);
  const [composerOpen, setComposerOpen] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [search, setSearch] = useState("");
  const [splitPanes, setSplitPanes] = useState<PreviewTarget[]>([]);
  const [canvasMinimized, setCanvasMinimized] = useState(false);
  const [shapeInspectorHost, setShapeInspectorHost] =
    useState<HTMLDivElement | null>(null);
  const [quickLookState, setQuickLookState] = useState<{
    items: PreviewTarget[];
    index: number;
  } | null>(null);
  const [theme, setTheme] = useState<"light" | "dark">(() =>
    window.localStorage.getItem("corestudio.v2.theme") === "dark" ? "dark" : "light",
  );

  useEffect(() => {
    document.documentElement.dataset.theme = theme;
    window.localStorage.setItem("corestudio.v2.theme", theme);
  }, [theme]);

  // Reset split panes & selection when switching active project
  useEffect(() => {
    setSplitPanes([]);
    setCanvasMinimized(false);
    setSelectedIds([]);
    setQuickLookState(null);
  }, [ws.activeProjectId]);

  // Automatically restore canvas if all split panes are closed
  useEffect(() => {
    if (splitPanes.length === 0 && canvasMinimized) {
      setCanvasMinimized(false);
    }
  }, [canvasMinimized, splitPanes.length]);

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
  }, [ws]);

  // Global workbench keyboard shortcuts (`⌘G`, `⌘B`, `⌘\`)
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const mod = e.metaKey || e.ctrlKey;
      if (!mod || e.altKey) return;
      const key = e.key.toLowerCase();
      if (key === "g" && ws.snapshot) {
        e.preventDefault();
        setComposerOpen((v) => !v);
      } else if (key === "b" && ws.snapshot) {
        e.preventDefault();
        setDrawerOpen((v) => !v);
      } else if (key === "\\" && ws.host?.mode === "desktop") {
        e.preventDefault();
        setNavCollapsed((v) => !v);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [ws.host?.mode, ws.snapshot]);

  // Silently refresh linked directories when returning to window on the Linked tab
  useEffect(() => {
    if (!drawerOpen || drawerTab !== "linked" || !ws.activeProjectId) return;
    const onFocus = () => void ws.refreshLinked();
    window.addEventListener("focus", onFocus);
    return () => window.removeEventListener("focus", onFocus);
  }, [drawerOpen, drawerTab, ws]);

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
        items.push({
          id: `img:${el.fileId}`,
          elementId: el.id,
          fileId: el.fileId,
          kind: "image",
          title: rec?.fileName || el.fileId.slice(0, 8),
          meta: rec ? `${rec.width} × ${rec.height} px` : "Image",
          revision: rec?.contentHash ?? rec?.assetPath,
        });
      } else if (el.type === "embeddable") {
        const link = el.link ?? "";
        if (link.startsWith(PRESENTATION_PREFIX)) {
          const assetRef = decodeURIComponent(
            link.slice(PRESENTATION_PREFIX.length),
          );
          const title =
            typeof el.customData?.presentationName === "string"
              ? el.customData.presentationName
              : assetRef;
          items.push({
            id: `html:${el.id}`,
            elementId: el.id,
            assetRef,
            kind: "html",
            title,
            meta: "HTML 演示",
          });
        } else if (link === NOTE_LINK) {
          const md =
            typeof el.customData?.markdown === "string"
              ? el.customData.markdown
              : "";
          const firstLine =
            (typeof el.customData?.title === "string" && el.customData.title) ||
            md
              .split("\n")
              .map((l) => l.replace(/^#+\s*/, "").trim())
              .find(Boolean) ||
            "Markdown 笔记";
          items.push({
            id: `md:${el.id}`,
            elementId: el.id,
            markdown: md,
            kind: "markdown",
            title: firstLine.slice(0, 48),
            meta: "Markdown",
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

  const openSplit = useCallback((target: PreviewTarget) => {
    setSplitPanes((prev) => {
      if (prev.some((p) => p.key === target.key)) return prev;
      return [...prev.slice(-1), target];
    });
  }, []);

  const closeSplit = useCallback((key: string) => {
    setSplitPanes((prev) => prev.filter((p) => p.key !== key));
  }, []);

  const openQuickLookForCanvasItem = useCallback(
    (item: CanvasMaterialItem) => {
      const idx = canvasTargets.findIndex(
        (t) => t.source === "canvas" && t.elementId === item.elementId,
      );
      if (idx >= 0) {
        setQuickLookState({ items: canvasTargets, index: idx });
      }
    },
    [canvasTargets],
  );

  const openQuickLookForElementId = useCallback(
    (elementId: string) => {
      const item = canvasItems.find((i) => i.elementId === elementId);
      if (item) openQuickLookForCanvasItem(item);
    },
    [canvasItems, openQuickLookForCanvasItem],
  );

  const openSplitForElementId = useCallback(
    (elementId: string) => {
      const item = canvasItems.find((i) => i.elementId === elementId);
      const target = item ? canvasItemToTarget(item) : null;
      if (target) openSplit(target);
    },
    [canvasItems, openSplit],
  );

  // Locate element; if canvas is minimized, smoothly expand first then locate!
  const locateCanvasElement = useCallback(
    (elementId: string) => {
      if (canvasMinimized) {
        setCanvasMinimized(false);
        setTimeout(() => ws.triggerLocate({ elementId }), 230);
      } else {
        ws.triggerLocate({ elementId });
      }
    },
    [canvasMinimized, ws],
  );

  // Spacebar opens Quick Look for selected image/HTML/Markdown card (when not editing text)
  useEffect(() => {
    if (!ws.snapshot || quickLookState || selectedIds.length !== 1) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key !== " " || e.metaKey || e.ctrlKey || e.altKey || e.shiftKey) return;
      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === "INPUT" ||
          target.tagName === "TEXTAREA" ||
          target.isContentEditable)
      ) {
        return;
      }
      const match = canvasItems.find((i) => i.elementId === selectedIds[0]);
      if (match) {
        e.preventDefault();
        openQuickLookForCanvasItem(match);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [canvasItems, openQuickLookForCanvasItem, quickLookState, selectedIds, ws.snapshot]);

  const selectedImageFileIds = useMemo(() => {
    if (!ws.snapshot || selectedIds.length === 0) return [];
    const selectedSet = new Set(selectedIds);
    const out: string[] = [];
    for (const el of ws.snapshot.scene.elements) {
      if (
        !el.isDeleted &&
        selectedSet.has(el.id) &&
        el.type === "image" &&
        typeof el.fileId === "string" &&
        !out.includes(el.fileId)
      ) {
        out.push(el.fileId);
      }
    }
    return out;
  }, [selectedIds, ws.snapshot]);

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
    [ws],
  );

  if (ws.bootError) {
    return (
      <div className="v2-center-state">
        <h2>无法连接 CoreStudio Kernel</h2>
        <p>{ws.bootError}</p>
      </div>
    );
  }

  if (!ws.host || !ws.client) {
    return (
      <div className="v2-center-state">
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

  return (
    <div className="v2-shell">
      {/* ── Restored Left Desktop Project Navigation Sidebar ── */}
      {isDesktop && (
        <ProjectNavigation
          collapsed={navCollapsed}
          isMac={isMacDesktop}
          tabs={ws.tabs}
          recentProjects={ws.projects}
          activeProjectId={ws.activeProjectId}
          theme={theme}
          onToggleCollapse={() => setNavCollapsed((v) => !v)}
          onSelectHome={() => void ws.selectTab(null)}
          onSelectTab={(id) => void ws.selectTab(id)}
          onCloseTab={(id) => void ws.closeTab(id)}
          onOpenRecent={(projectPath) => void ws.openProjectPath(projectPath)}
          onOpenFolder={() => void handleOpenFolder()}
          onCreateProject={() => void handleCreateProject()}
          onOpenSettings={() => setSettingsOpen(true)}
          onToggleTheme={() => setTheme((t) => (t === "dark" ? "light" : "dark"))}
        />
      )}

      {/* ── Main Content Column (Header + Home OR Workbench) ── */}
      <div className="v2-main">
        <header
          className={`v2-topbar ${
            isMacDesktop && navCollapsed ? "v2-topbar--mac-clear" : ""
          }`}
        >
          <div className="v2-topbar__left">
            {isDesktop && navCollapsed && (
              <button
                type="button"
                className="v2-icon-btn"
                title="展开项目侧栏 (⌘\\)"
                onClick={() => setNavCollapsed(false)}
              >
                {leftSidebarIcon}
              </button>
            )}
            {ws.snapshot ? (
              <>
                <button
                  type="button"
                  className={`v2-icon-btn ${drawerOpen ? "is-active" : ""}`}
                  title={drawerOpen ? "收起素材目录 (⌘B)" : "展开素材目录 (⌘B)"}
                  onClick={() => setDrawerOpen((v) => !v)}
                >
                  {imageAssetsIcon}
                </button>
                <span className="v2-topbar__project-title" title={ws.snapshot.projectPath}>
                  {ws.snapshot.meta.name}
                </span>
              </>
            ) : (
              <span className="v2-topbar__project-title">首页</span>
            )}
          </div>

          <div className="v2-topbar__right">
            {ws.snapshot && splitPanes.length > 0 && (
              <button
                type="button"
                className={`v2-pill-btn v2-btn-with-icon ${
                  canvasMinimized ? "is-active" : ""
                }`}
                onClick={() => setCanvasMinimized((v) => !v)}
              >
                {canvasMinimized ? paneExpandIcon : paneMinimizeIcon}
                <span>{canvasMinimized ? "展开画布" : "最小化画布"}</span>
              </button>
            )}
            {ws.snapshot && (
              <button
                type="button"
                className="v2-pill-btn v2-btn-with-icon"
                title="复制内嵌画布链接（可供 Agent / 浏览器打开）"
                onClick={() =>
                  void copyTextWithNotice(ws.snapshot!.boardUrl, "内嵌画布链接")
                }
              >
                {agentBridgeIcon}
                <span>内嵌页链接</span>
              </button>
            )}
            {ws.snapshot && (
              <button
                type="button"
                className={`v2-icon-btn ${inspectorEnabled ? "is-active" : ""}`}
                title={inspectorEnabled ? "隐藏右侧属性面板" : "显示右侧属性面板"}
                onClick={() => setInspectorEnabled((v) => !v)}
              >
                {rightDockIcon}
              </button>
            )}
            {!isDesktop && (
              <button
                type="button"
                className="v2-icon-btn"
                title={theme === "dark" ? "切换浅色主题" : "切换深色主题"}
                onClick={() => setTheme((t) => (t === "dark" ? "light" : "dark"))}
              >
                {theme === "dark" ? themeLightIcon : themeDarkIcon}
              </button>
            )}
            {ws.host.runtimeLabel && (
              <span className="v2-runtime-badge">
                {ws.host.runtimeLabel} · {ws.host.buildId}
              </span>
            )}
          </div>
        </header>

        {/* ── Welcome Home OR Unified Split Workbench ── */}
        {!ws.snapshot ? (
          <main className="v2-home">
            <div className="v2-home__hero">
              <h1>CoreStudio</h1>
              <p>本地项目工作台 · 二进制流画布 · Agent 同构协作</p>
              {isDesktop && (
                <div className="v2-home__actions">
                  <button
                    type="button"
                    className="v2-primary-btn v2-btn-with-icon"
                    onClick={() => void handleOpenFolder()}
                  >
                    {projectFolderIcon}
                    <span>打开项目文件夹</span>
                  </button>
                  <button
                    type="button"
                    className="v2-secondary-btn v2-btn-with-icon"
                    onClick={() => void handleCreateProject()}
                  >
                    {plusIcon}
                    <span>新建项目</span>
                  </button>
                </div>
              )}
            </div>

            {ws.error && (
              <div className="v2-banner v2-banner--error">
                <span>{ws.error}</span>
                <button type="button" onClick={ws.clearError}>
                  关闭
                </button>
              </div>
            )}

            {isDesktop && (
              <section className="v2-recent">
                <h2>最近项目</h2>
                {ws.projects.length === 0 ? (
                  <p className="v2-muted">
                    暂无最近项目，点击上方“打开项目文件夹”即可无损打开已有项目。
                  </p>
                ) : (
                  <div className="v2-recent__grid">
                    {ws.projects.map((p) => (
                      <button
                        key={p.projectPath}
                        type="button"
                        className="v2-project-card"
                        onClick={() => void ws.openProjectPath(p.projectPath)}
                      >
                        <div className="v2-project-card__name">{p.name}</div>
                        <div className="v2-project-card__path">{p.projectPath}</div>
                      </button>
                    ))}
                  </div>
                )}
              </section>
            )}
          </main>
        ) : (
          <main className="v2-workspace">
            <MaterialsDrawer
              open={drawerOpen}
              tab={drawerTab}
              onTabChange={setDrawerTab}
              search={search}
              onSearchChange={setSearch}
              client={ws.client}
              projectId={ws.snapshot.projectId}
              isDesktop={isDesktop}
              canvasItems={canvasItems}
              selectedIds={selectedIds}
              linked={ws.linked}
              onLocateCanvasItem={(item) => locateCanvasElement(item.elementId)}
              onSplitCanvasItem={(item) => {
                const target = canvasItemToTarget(item);
                if (target) openSplit(target);
              }}
              onQuickLookCanvasItem={openQuickLookForCanvasItem}
              onLinkDirectory={() => void handleLinkDirectory()}
              onUnlinkDirectory={(id) => void ws.unlinkDirectory(id)}
              onRefreshLinked={() => void ws.refreshLinked()}
              onPlaceLinkedFile={(file) => void ws.placeLinkedFile(file.id)}
              onSplitLinkedFile={(file) => openSplit(linkedFileToTarget(file))}
              onQuickLookLinkedFile={(file) => {
                const linkedTargets = ws.linked.files.map(linkedFileToTarget);
                const idx = linkedTargets.findIndex(
                  (t) => t.source === "linked" && t.fileId === file.id,
                );
                setQuickLookState({
                  items: linkedTargets,
                  index: idx >= 0 ? idx : 0,
                });
              }}
            />

            {/* Horizontal Split Workbench: Canvas + up to 2 side-by-side Split Panes */}
            <div className="v2-workbench-splits">
              <section
                className={`v2-stage ${canvasMinimized ? "is-minimized" : ""}`}
              >
                <Suspense
                  fallback={
                    <div className="v2-center-state">
                      <p>正在加载画布…</p>
                    </div>
                  }
                >
                  <LazyCanvasAdapter
                    client={ws.client}
                    snapshot={ws.snapshot}
                    theme={theme}
                    remoteSceneVersion={ws.remoteSceneVersion}
                    locateSignal={ws.locateSignal}
                    composerOpen={composerOpen}
                    hasRunningJobs={hasRunningJobs}
                    shapeInspectorHost={shapeInspectorHost}
                    onToggleComposer={() => setComposerOpen((v) => !v)}
                    onSceneChange={ws.scheduleSceneSave}
                    onViewportChange={ws.reportViewport}
                    onSelectionChange={setSelectedIds}
                    onQuickLookElement={openQuickLookForElementId}
                    onSplitElement={openSplitForElementId}
                  />
                </Suspense>

                <GenerationComposer
                  open={composerOpen}
                  onClose={() => setComposerOpen(false)}
                  client={ws.client}
                  projectId={ws.snapshot.projectId}
                  imageRecords={ws.snapshot.imageRecords}
                  selectedImageFileIds={selectedImageFileIds}
                  providerConfig={ws.providerConfig}
                  jobs={ws.generationJobs}
                  isDesktop={isDesktop}
                  onStartGeneration={ws.startGeneration}
                  onCancelJob={ws.cancelGeneration}
                  onRetryJob={ws.retryGeneration}
                  onLocateElement={locateCanvasElement}
                  onOpenSettings={() => setSettingsOpen(true)}
                />
              </section>

              {splitPanes.map((pane) => (
                <Suspense key={pane.key} fallback={null}>
                  <LazySplitPaneViewer
                    client={ws.client!}
                    projectId={ws.snapshot!.projectId}
                    pane={pane}
                    onClose={() => closeSplit(pane.key)}
                    onQuickLook={(target) =>
                      setQuickLookState({ items: [target], index: 0 })
                    }
                    onLocate={locateCanvasElement}
                    onPlaceLinked={(fileId) => void ws.placeLinkedFile(fileId)}
                  />
                </Suspense>
              ))}
            </div>

            <InspectorPanel
              visible={inspectorEnabled && !canvasMinimized}
              element={selectedElement}
              imageRecord={selectedImageRecord}
              selectedCount={selectedIds.length}
              projectPath={ws.snapshot.projectPath}
              isDesktop={isDesktop}
              shapeSlotRef={setShapeInspectorHost}
              onCopyText={(text, label) => void copyTextWithNotice(text, label)}
              onRevealPath={
                ws.host.native
                  ? (fullPath) => void ws.host!.native!.revealInFinder(fullPath)
                  : undefined
              }
              onSplitOpen={() => {
                if (selectedElement) openSplitForElementId(selectedElement.id);
              }}
              onQuickLook={() => {
                if (selectedElement) openQuickLookForElementId(selectedElement.id);
              }}
              onClose={() => setInspectorEnabled(false)}
            />
          </main>
        )}
      </div>

      {/* ── Fullscreen Quick Look Deck ── */}
      {quickLookState && ws.client && ws.snapshot && (
        <Suspense fallback={null}>
          <LazyQuickLookModal
            client={ws.client}
            projectId={ws.snapshot.projectId}
            items={quickLookState.items}
            activeIndex={quickLookState.index}
            onIndexChange={(index) =>
              setQuickLookState((prev) => (prev ? { ...prev, index } : null))
            }
            onClose={() => setQuickLookState(null)}
            onOpenInSplit={openSplit}
            onPlaceLinked={(fileId) => void ws.placeLinkedFile(fileId)}
          />
        </Suspense>
      )}

      {/* ── AI Provider Settings Modal ── */}
      {settingsOpen && isDesktop && (
        <Suspense fallback={null}>
          <LazyProviderSettingsModal
            config={ws.providerConfig}
            onSave={ws.saveProvider}
            onDelete={ws.deleteProvider}
            onClose={() => setSettingsOpen(false)}
          />
        </Suspense>
      )}

      {/* ── Floating Toasts ── */}
      {ws.deliveryNotice && (
        <div className="v2-toast">
          <span>
            Agent 已交付：
            {ws.deliveryNotice.task ||
              `${ws.deliveryNotice.elementIds.length} 项产物`}
          </span>
          {ws.deliveryNotice.elementIds[0] && (
            <button
              type="button"
              onClick={() => {
                locateCanvasElement(ws.deliveryNotice!.elementIds[0]);
                ws.dismissDeliveryNotice();
              }}
            >
              定位查看
            </button>
          )}
          <button type="button" onClick={ws.dismissDeliveryNotice}>
            ×
          </button>
        </div>
      )}
      {ws.notice && <div className="v2-toast v2-toast--subtle">{ws.notice}</div>}
    </div>
  );
};
