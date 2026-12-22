import React, { Suspense, lazy, useEffect, useMemo, useState } from "react";
import { useWorkspace } from "../client/useWorkspace";
import "./App.css";

const LazyCanvasAdapter = lazy(async () => {
  const mod = await import("../canvas/CanvasAdapter");
  return { default: mod.CanvasAdapter };
});

const PRESENTATION_PREFIX = "corestudio-presentation://";
const NOTE_LINK = "corestudio-note://markdown";

type DrawerTab = "canvas" | "linked";

export const App: React.FC = () => {
  const ws = useWorkspace();
  const [drawerOpen, setDrawerOpen] = useState(true);
  const [drawerTab, setDrawerTab] = useState<DrawerTab>("canvas");
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [search, setSearch] = useState("");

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

  // Strict 1:1 live on-canvas items (images + HTML cards + Markdown notes)
  const canvasItems = useMemo(() => {
    if (!ws.snapshot) return [];
    const items: Array<{
      id: string;
      elementId: string;
      fileId?: string;
      kind: "image" | "html" | "markdown";
      title: string;
      meta: string;
    }> = [];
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
          title: rec?.fileName || `${el.fileId.slice(0, 8)}`,
          meta: rec ? `${rec.width} × ${rec.height}` : "Image",
        });
      } else if (el.type === "embeddable") {
        const link = el.link ?? "";
        if (link.startsWith(PRESENTATION_PREFIX)) {
          const title =
            typeof el.customData?.presentationName === "string"
              ? el.customData.presentationName
              : "HTML 演示";
          items.push({
            id: `html:${el.id}`,
            elementId: el.id,
            kind: "html",
            title,
            meta: "HTML",
          });
        } else if (link === NOTE_LINK) {
          const md =
            typeof el.customData?.markdown === "string"
              ? el.customData.markdown
              : "";
          const firstLine =
            md
              .split("\n")
              .map((l) => l.replace(/^#+\s*/, "").trim())
              .find(Boolean) || "Markdown 笔记";
          items.push({
            id: `md:${el.id}`,
            elementId: el.id,
            kind: "markdown",
            title: firstLine.slice(0, 40),
            meta: "Markdown",
          });
        }
      }
    }
    const q = search.trim().toLocaleLowerCase();
    return q ? items.filter((i) => i.title.toLocaleLowerCase().includes(q)) : items;
  }, [search, ws.snapshot]);

  const filteredLinkedFiles = useMemo(() => {
    const q = search.trim().toLocaleLowerCase();
    return q
      ? ws.linked.files.filter(
          (f) =>
            f.name.toLocaleLowerCase().includes(q) ||
            f.relative.toLocaleLowerCase().includes(q),
        )
      : ws.linked.files;
  }, [search, ws.linked.files]);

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

  const handleCopyBoardUrl = async () => {
    if (!ws.snapshot?.boardUrl) return;
    if (ws.host?.native) {
      await ws.host.native.copyText(ws.snapshot.boardUrl);
    } else if (navigator.clipboard) {
      await navigator.clipboard.writeText(ws.snapshot.boardUrl);
    }
    ws.showNotice("已复制内嵌画布链接（可在浏览器或 Agent 中打开）");
  };

  return (
    <div className="v2-root">
      {/* ── Unified Pure-CSS Single-Window Top Bar ── */}
      <header
        className={`v2-topbar ${isMacDesktop ? "v2-topbar--mac" : ""}`}
      >
        <div className="v2-topbar__left">
          {ws.snapshot && (
            <button
              type="button"
              className={`v2-icon-btn ${drawerOpen ? "is-active" : ""}`}
              title={drawerOpen ? "收起侧栏" : "展开侧栏"}
              onClick={() => setDrawerOpen((v) => !v)}
            >
              ☰
            </button>
          )}
          {isDesktop && (
            <button
              type="button"
              className={`v2-tab ${ws.activeProjectId === null ? "is-active" : ""}`}
              onClick={() => void ws.selectTab(null)}
            >
              首页
            </button>
          )}
          {ws.tabs.map((tab) => (
            <div
              key={tab.projectId}
              className={`v2-tab ${
                ws.activeProjectId === tab.projectId ? "is-active" : ""
              }`}
            >
              <button
                type="button"
                className="v2-tab__label"
                onClick={() => void ws.selectTab(tab.projectId)}
              >
                {tab.name}
              </button>
              {isDesktop && (
                <button
                  type="button"
                  className="v2-tab__close"
                  title="关闭标签"
                  onClick={() => void ws.closeTab(tab.projectId)}
                >
                  ×
                </button>
              )}
            </div>
          ))}
          {isDesktop && (
            <button
              type="button"
              className="v2-icon-btn"
              title="打开项目文件夹 (⌘O)"
              onClick={() => void handleOpenFolder()}
            >
              +
            </button>
          )}
        </div>

        <div className="v2-topbar__right">
          {ws.snapshot && (
            <button
              type="button"
              className="v2-pill-btn"
              onClick={() => void handleCopyBoardUrl()}
            >
              复制内嵌页链接
            </button>
          )}
          {ws.host.runtimeLabel && (
            <span className="v2-runtime-badge">
              {ws.host.runtimeLabel} · {ws.host.buildId}
            </span>
          )}
        </div>
      </header>

      {/* ── Main Content: Welcome Home OR Unified Workspace ── */}
      {!ws.snapshot ? (
        <main className="v2-home">
          <div className="v2-home__hero">
            <h1>CoreStudio v2</h1>
            <p>统一本地内核 · 原生二进制流画布 · 桌面与内嵌页同构工作台</p>
            {isDesktop && (
              <div className="v2-home__actions">
                <button
                  type="button"
                  className="v2-primary-btn"
                  onClick={() => void handleOpenFolder()}
                >
                  打开项目文件夹
                </button>
                <button
                  type="button"
                  className="v2-secondary-btn"
                  onClick={() => void handleCreateProject()}
                >
                  新建项目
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
                  暂无最近项目，点击上方“打开项目文件夹”可无损打开任意已有项目。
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
          {/* Pure-CSS zero-jank collapsible drawer (0 Electron IPC!) */}
          <aside className={`v2-drawer ${drawerOpen ? "is-open" : "is-closed"}`}>
            <div className="v2-drawer__inner">
              <div className="v2-drawer__tabs">
                <button
                  type="button"
                  className={drawerTab === "canvas" ? "is-active" : ""}
                  onClick={() => setDrawerTab("canvas")}
                >
                  画布 ({canvasItems.length})
                </button>
                <button
                  type="button"
                  className={drawerTab === "linked" ? "is-active" : ""}
                  onClick={() => {
                    setDrawerTab("linked");
                    void ws.refreshLinked();
                  }}
                >
                  关联目录 ({ws.linked.files.length})
                </button>
              </div>

              <div className="v2-drawer__search">
                <input
                  type="search"
                  placeholder="筛选素材…"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                />
                {drawerTab === "linked" && isDesktop && (
                  <button
                    type="button"
                    className="v2-small-btn"
                    onClick={() => void handleLinkDirectory()}
                  >
                    + 目录
                  </button>
                )}
              </div>

              <div className="v2-drawer__list">
                {drawerTab === "canvas" ? (
                  canvasItems.length === 0 ? (
                    <p className="v2-muted">画布暂无图片或卡片</p>
                  ) : (
                    canvasItems.map((item) => {
                      const isSel = selectedIds.includes(item.elementId);
                      return (
                        <button
                          key={item.id}
                          type="button"
                          className={`v2-item-row ${isSel ? "is-selected" : ""}`}
                          onClick={() =>
                            ws.triggerLocate({ elementId: item.elementId })
                          }
                        >
                          <span className="v2-item-row__badge">{item.kind}</span>
                          <span className="v2-item-row__body">
                            <span className="v2-item-row__title">{item.title}</span>
                            <span className="v2-item-row__meta">{item.meta}</span>
                          </span>
                        </button>
                      );
                    })
                  )
                ) : (
                  <>
                    {ws.linked.roots.length > 0 && (
                      <div className="v2-linked-roots">
                        {ws.linked.roots.map((r) => (
                          <div key={r.id} className="v2-linked-root">
                            <span>
                              📁 {r.name} ({r.fileCount})
                            </span>
                            {isDesktop && (
                              <button
                                type="button"
                                onClick={() => void ws.unlinkDirectory(r.id)}
                              >
                                移除
                              </button>
                            )}
                          </div>
                        ))}
                      </div>
                    )}
                    {filteredLinkedFiles.length === 0 ? (
                      <p className="v2-muted">暂无关联目录文件</p>
                    ) : (
                      filteredLinkedFiles.map((f) => (
                        <div key={f.id} className="v2-item-row">
                          <span className="v2-item-row__badge">{f.kind}</span>
                          <span className="v2-item-row__body">
                            <span className="v2-item-row__title">{f.name}</span>
                            <span className="v2-item-row__meta">{f.relative}</span>
                          </span>
                          <button
                            type="button"
                            className="v2-small-btn"
                            onClick={() => void ws.placeLinkedFile(f.id)}
                          >
                            上画布
                          </button>
                        </div>
                      ))
                    )}
                  </>
                )}
              </div>
            </div>
          </aside>

          {/* Excalidraw Canvas (via strict lazy CanvasAdapter boundary) */}
          <section className="v2-stage">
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
                remoteSceneVersion={ws.remoteSceneVersion}
                locateSignal={ws.locateSignal}
                onSceneChange={ws.scheduleSceneSave}
                onViewportChange={ws.reportViewport}
                onSelectionChange={setSelectedIds}
              />
            </Suspense>
          </section>
        </main>
      )}

      {/* ── Floating Toasts ── */}
      {ws.deliveryNotice && (
        <div className="v2-toast">
          <span>
            Agent 已交付：{ws.deliveryNotice.task || `${ws.deliveryNotice.elementIds.length} 项产物`}
          </span>
          {ws.deliveryNotice.elementIds[0] && (
            <button
              type="button"
              onClick={() => {
                ws.triggerLocate({ elementId: ws.deliveryNotice!.elementIds[0] });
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
