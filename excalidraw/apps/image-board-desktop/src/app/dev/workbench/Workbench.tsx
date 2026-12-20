import { WorkbenchTopbar } from "../../components/WorkbenchTopbar";
import { CanvasGenerationPanel } from "../../components/CanvasGenerationPanel";
import { buildDefaultGenerationRequest } from "../../generatePromptRequest";
import { getDefaultModel } from "../../../shared/providerCatalog";
import type { PublicProviderSettings } from "../../../shared/desktopBridgeTypes";
import type { GenerationRequest } from "../../../shared/providerTypes";
import {
  useCallback,
  useLayoutEffect,
  useMemo,
  useReducer,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { CaptureUpdateAction } from "@excalidraw/element";
import type {
  BinaryFiles,
  ExcalidrawImperativeAPI as Editor,
  ExcalidrawInitialDataState,
} from "@excalidraw/excalidraw/types";
import { WorkspaceProvider, WorkspaceRail } from "../../components/Workspace";
import {
  NavigationToggle,
  ProjectNavigation,
} from "../../components/ProjectNavigation";
import {
  PresentationDeck,
  type OpenLinkedPreview,
} from "../../components/PresentationDeck";
import type { DesktopBridgeApi } from "../../../shared/desktopBridgeTypes";
import { workspaceLayout, type WorkspaceAction } from "../../workspace";
import {
  closeIcon,
  projectFolderIcon,
  LineIcon,
} from "../../components/CoreStudioIcons";

import { Board, fitBoard } from "./Board";
import {
  Materials,
  emptyView,
  type BrowserState,
  type BrowserActions,
} from "./Materials";
import { IconButton } from "./IconButton";
import {
  createCatalog,
  roots,
  fileId,
  images,
  type Source,
  type Material,
  type Catalog,
} from "./assets";
import { sampleBoard, assetOf, place } from "./scene";
import { reduceLab, initialLab, type Lab } from "./model";

// The lab submits locally and never connects to a provider.
const demoProviders: PublicProviderSettings = {
  gemini: {
    defaultModel: getDefaultModel("gemini"),
    isConfigured: true,
    lastStatus: "unknown",
    lastCheckedAt: null,
    lastError: null,
  },
};

const projects = [
  { projectPath: "radio", name: "桌面收音机" },
  { projectPath: "lamp", name: "阅读灯" },
];
type Saved = {
  catalog: Catalog;
  scene: ExcalidrawInitialDataState;
  lab: Lab;
  shelf: BrowserState;
  enabled: Source[];
  draft: GenerationRequest;
};
type ModalName = "home" | "settings" | null;

function Modal({
  title,
  close,
  children,
}: {
  title: string;
  close: () => void;
  children: ReactNode;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  useLayoutEffect(() => {
    const el = ref.current!;
    el.showModal();
    return () => el.close();
  }, []);
  return (
    <dialog
      className="lab-modal"
      ref={ref}
      aria-label={title}
      onCancel={close}
      onClick={(e) => {
        if (e.target === e.currentTarget) close();
      }}
    >
      <div>
        <div className="lab-title">
          <strong>{title}</strong>
          <span className="lab-flex" />
          <IconButton name="关闭" icon={closeIcon} onClick={close} />
        </div>
        {children}
      </div>
    </dialog>
  );
}

const grab = (editor: Editor): ExcalidrawInitialDataState => {
  const {
    viewBackgroundColor,
    scrollX,
    scrollY,
    zoom,
    selectedElementIds,
    currentItemStrokeColor,
    currentItemFontFamily,
  } = editor.getAppState();
  return {
    elements: editor.getSceneElements(),
    files: editor.getFiles(),
    appState: {
      viewBackgroundColor,
      scrollX,
      scrollY,
      zoom,
      selectedElementIds,
      currentItemStrokeColor,
      currentItemFontFamily,
    },
  };
};

export function Workbench({ files }: { files: BinaryFiles }) {
  const [active, setActive] = useState("radio");
  const [nav, setNav] = useState(false);
  const [tabs, setTabs] = useState(projects);
  const [modal, setModal] = useState<ModalName>(null);
  const cache = useRef(new Map<string, Saved>());
  const getCurrent = useRef<() => Saved | undefined>(() => undefined);
  const switchTo = (next: string, closing = false) => {
    setModal(null);
    if (!tabs.some((tab) => tab.projectPath === next))
      setTabs((list) => [
        ...list,
        projects.find((p) => p.projectPath === next)!,
      ]);
    if (active === next) return;
    const data = getCurrent.current();
    if (data)
      cache.current.set(
        active,
        closing ? { ...data, lab: initialLab() } : data,
      );
    setActive(next);
  };
  const closeTab = (path: string) => {
    const rest = tabs.filter((tab) => tab.projectPath !== path);
    if (!rest.length) {
      setModal("home");
      return;
    }
    if (path === active) switchTo(rest[0].projectPath, true);
    else {
      const old = cache.current.get(path);
      if (old) cache.current.set(path, { ...old, lab: initialLab() });
    }
    setTabs(rest);
  };
  return (
    <div
      className="image-board-app image-board-app--project-open lab-desktop"
      data-nav={nav}
    >
      <ProjectNavigation
        tabs={tabs}
        collapsed={!nav}
        activeProjectPath={active}
        onCollapse={() => setNav(false)}
        onActivateProject={(id) => switchTo(id)}
        onCloseProject={closeTab}
        onShowHome={() => setModal("home")}
        onOpenSettings={() => setModal("settings")}
        onReorderProjects={(order) =>
          setTabs(
            order.map((id) => projects.find((p) => p.projectPath === id)!),
          )
        }
      />
      <Surface
        key={active}
        project={active}
        nav={nav}
        toggleNav={() => setNav((v) => !v)}
        files={files}
        saved={cache.current.get(active)}
        getCurrent={getCurrent}
        modal={modal}
        setModal={setModal}
        switchTo={switchTo}
      />
    </div>
  );
}

function Surface({
  project,
  nav,
  toggleNav,
  files,
  saved,
  getCurrent,
  modal,
  setModal,
  switchTo,
}: {
  project: string;
  nav: boolean;
  toggleNav: () => void;
  files: BinaryFiles;
  saved?: Saved;
  getCurrent: { current: () => Saved | undefined };
  modal: ModalName;
  setModal: (modal: ModalName) => void;
  switchTo: (id: string) => void;
}) {
  const root = useRef<HTMLDivElement>(null);
  const api = useRef<Editor | null>(null);
  const preview = useRef<OpenLinkedPreview | null>(null);
  const quick = useRef<((ids: string[]) => void) | null>(null);
  const [catalog] = useState(
    () => saved?.catalog ?? createCatalog(project, { ...files }),
  );
  const [scene] = useState(() => saved?.scene ?? sampleBoard(files, project));
  const [lab, dispatch] = useReducer(reduceLab, saved?.lab ?? initialLab());
  const [shelf, change] = useState(saved?.shelf ?? emptyView);
  const [enabled, setEnabled] = useState<Source[]>(
    saved?.enabled ?? ["library", "samples"],
  );
  const [placed, setPlaced] = useState<string[]>([]);
  const [generating, setGenerating] = useState(false);
  const [draft, setDraft] = useState(
    () => saved?.draft ?? buildDefaultGenerationRequest(demoProviders, null),
  );
  const selectReference = useCallback(
    (items: Material[]) => {
      const item = items.find((m) => m.kind === "image");
      const file = item && catalog.files[fileId(item.id)];
      const reference: GenerationRequest["reference"] =
        file && item
          ? {
              enabled: true,
              elementCount: 1,
              textCount: 0,
              items: [
                {
                  id: item.id,
                  index: 1,
                  kind: "image",
                  label: item.name,
                  fileId: file.id,
                  thumbnailDataUrl: file.dataURL,
                },
              ],
              image: {
                mimeType: file.mimeType,
                dataBase64: file.dataURL.split(",")[1],
              },
            }
          : null;
      setDraft((current) => ({ ...current, reference }));
    },
    [catalog],
  );
  const [notice, setNotice] = useState("");
  const projectName = projects.find((p) => p.projectPath === project)!.name;
  const solo = lab.layout.solo;
  const setSolo = useCallback(
    (id: string | null) =>
      dispatch({ type: "panel", action: { type: "solo", id } }),
    [],
  );
  const layout = useMemo(() => workspaceLayout(lab.layout), [lab.layout]);
  const hidden = layout.panes[0].hidden;
  const panel = useCallback(
    (action: WorkspaceAction) => dispatch({ type: "panel", action }),
    [],
  );
  const controller = useMemo(
    () => ({ state: layout, dispatch: panel }),
    [layout, panel],
  );
  const readOriginal = useCallback(
    async (id: string) => {
      const item = catalog.byId(id),
        file = catalog.files[fileId(id)];
      if (!item || !file) return;
      return {
        fileId: id,
        mimeType: file.mimeType,
        dataBase64: file.dataURL.split(",")[1],
        width: item.width,
        height: item.height,
        createdAt: new Date(file.created).toISOString(),
      };
    },
    [catalog],
  );
  const bridge = useMemo<Partial<DesktopBridgeApi>>(
    () => ({
      presentationCover: async () => images.radio,
      openHtmlPresentation: async () =>
        new URL("workbench-story.html", root.current!.ownerDocument.baseURI)
          .href,
    }),
    [],
  );
  const getSlides = useCallback(
    () =>
      api.current?.getSceneElements().flatMap((el) => {
        const file = catalog.byId(assetOf(el) ?? "");
        const inline =
          typeof el.customData?.markdown === "string"
            ? el.customData.markdown
            : file?.inline;
        return file ? [{ ...file, inline, id: el.id, x: el.x, y: el.y }] : [];
      }) ?? [],
    [catalog],
  );
  const previewSlides = useCallback(() => {
    const selected = api.current?.getAppState().selectedElementIds;
    return getSlides()
      .filter((file) => selected?.[file.id])
      .slice(0, 1);
  }, [getSlides]);
  const selectedIds = useCallback(() => {
    const focus = root.current?.ownerDocument.activeElement;
    if (focus?.closest(".lab-browser,.lab-compose,.lab-modal")) return [];
    return Object.keys(api.current?.getAppState().selectedElementIds ?? {});
  }, []);
  const registerPreview = useCallback((fn: OpenLinkedPreview | null) => {
    preview.current = fn;
  }, []);
  const registerQuick = useCallback((fn: ((ids: string[]) => void) | null) => {
    quick.current = fn;
  }, []);

  useLayoutEffect(() => {
    getCurrent.current = () =>
      api.current
        ? {
            scene: grab(api.current),
            catalog,
            lab,
            shelf,
            enabled,
            draft,
          }
        : undefined;
  }, [getCurrent, catalog, lab, shelf, enabled, draft]);
  useLayoutEffect(() => {
    if (!notice) return;
    const win = root.current!.ownerDocument.defaultView!;
    const id = win.setTimeout(() => setNotice(""), 2200);
    return () => win.clearTimeout(id);
  }, [notice]);

  const clipboard = async (text: string) => {
    try {
      await root.current!.ownerDocument.defaultView!.navigator.clipboard.writeText(
        text,
      );
      setNotice("已复制");
    } catch {
      setNotice("浏览器未允许写入剪贴板");
    }
  };
  const exportScene = () => {
    if (!api.current) return;
    const doc = root.current!.ownerDocument;
    const data = {
      type: "excalidraw",
      version: 2,
      source: "CoreStudio",
      ...grab(api.current),
    };
    const url = URL.createObjectURL(
      new Blob([JSON.stringify(data)], { type: "application/json" }),
    );
    const link = doc.createElement("a");
    link.href = url;
    link.download = projectName + ".excalidraw";
    link.click();
    doc.defaultView!.setTimeout(() => URL.revokeObjectURL(url), 1000);
  };
  const returnToBoard = (work?: (editor: Editor) => void) => {
    if (solo !== "canvas") setSolo(null);
    if (hidden) panel({ type: "restore", id: "canvas" });
    root.current?.ownerDocument.defaultView?.requestAnimationFrame(() => {
      const editor = api.current;
      if (!editor) return;
      editor.refresh();
      root.current
        ?.querySelector<HTMLElement>(".lab-board .excalidraw-container")
        ?.focus({ preventScroll: true });
      work?.(editor);
    });
  };
  const put = (items: Material[]) => {
    returnToBoard((editor) => place(editor, catalog.files, items));
  };
  const placement: BrowserActions["placement"] = (items) => ({
    onBoard: items.every((m) => placed.includes(m.id)),
    add: async () => {
      const unique = items.filter((m) => !placed.includes(m.id));
      if (!api.current || !unique.length) return false;
      put(unique);
      return true;
    },
    locate: () =>
      returnToBoard((editor) => {
        const targets = editor
          .getSceneElements()
          .filter((el) => items.some((item) => item.id === assetOf(el)));
        if (!targets.length) return;
        editor.updateScene({
          appState: {
            selectedElementIds: Object.fromEntries(
              targets.map((el) => [el.id, true as const]),
            ),
            editingGroupId: null,
            selectedGroupIds: {},
          },
          captureUpdate: CaptureUpdateAction.NEVER,
        });
        editor.setViewport({
          target: targets,
          fit: "scale-down",
          animation: false,
        });
      }),
  });
  const generate = (item?: Material) => {
    setGenerating(true);
    if (item) {
      selectReference([item]);
      setDraft((current) =>
        current.prompt || current.promptParts?.length
          ? current
          : {
              ...current,
              prompt:
                "暖白色桌面收音机，浅灰色网罩。保留旋钮的刻度和金属质感。",
            },
      );
    }
  };
  const submitImage = () => {
    put([catalog.byId(project)!]);
    setGenerating(false);
    setNotice("示例图片已放到画布");
  };
  const toggleDirectory = (id: Source) => {
    setEnabled((prev) =>
      prev.includes(id) ? prev.filter((entry) => entry !== id) : [...prev, id],
    );
    if (shelf.source === id) change(emptyView);
  };
  return (
    <div
      className="image-board-app image-board-app--project-open image-board-app--desktop-project lab-app"
      ref={root}
      data-solo={solo ?? undefined}
      onKeyDownCapture={(e) => {
        if (
          e.key === "Escape" &&
          generating &&
          !hidden &&
          !modal &&
          !e.nativeEvent.isComposing
        ) {
          e.stopPropagation();
          setGenerating(false);
          return;
        }
        if (solo === "canvas" && e.key === "Escape" && !modal) {
          e.stopPropagation();
          setSolo(null);
        }
      }}
      onKeyDown={(e) => {
        if (e.key !== "Escape" || e.defaultPrevented || modal) return;
        if (solo) {
          setSolo(null);
          return;
        }
        if (generating && !e.nativeEvent.isComposing) setGenerating(false);
      }}
    >
      <WorkspaceProvider workspace={controller}>
        <WorkbenchTopbar
          projectName={projectName}
          navigationToggle={
            !nav && <NavigationToggle collapsed onClick={toggleNav} />
          }
          onFit={() => returnToBoard(fitBoard)}
          onExport={exportScene}
          exportLabel="导出 Excalidraw 文件"
          onCopyForAgent={() =>
            void clipboard(
              "请在 CoreStudio 中打开「" +
                projectName +
                "」的内嵌画布，连接后再逐件投递本次完成的产物。（交互原型示例，无真实连接）",
            )
          }
          onSettings={() => setModal("settings")}
        >
          <span className="lab-demo" title="示例项目 · 刷新后重置">
            交互原型
          </span>
        </WorkbenchTopbar>
        <div
          className="lab-main"
          onPointerDownCapture={(e) => {
            if (
              generating &&
              (e.target as Element).closest(".desktop-canvas-toolbar")
            )
              setGenerating(false);
          }}
        >
          <WorkspaceRail
            onCanvasMove={() => api.current?.refresh()}
            panels={
              <>
                {layout.panes.map((p) => {
                  if (p.kind !== "grid") return null;
                  return (
                    <Materials
                      key={p.id}
                      pane={p}
                      catalog={catalog}
                      preview={(item) => preview.current?.([item], item.id)}
                      placement={placement}
                      copyText={clipboard}
                      settings={() => setModal("settings")}
                      activeSources={enabled}
                      view={shelf}
                      change={change}
                    />
                  );
                })}
                <PresentationDeck
                  project={project}
                  bridge={bridge as DesktopBridgeApi}
                  getSlides={previewSlides}
                  original={readOriginal}
                  registerLinkedPreview={registerPreview}
                  registerQuickLook={registerQuick}
                  getSelectedIds={selectedIds}
                  imageTools={{
                    records: {},
                    onCopyText: clipboard,
                    onCopyColor: clipboard,
                  }}
                  disabled={hidden || !!modal}
                  placement={(file) => {
                    const item = catalog.byId(file.asset);
                    return item ? placement([item]) : undefined;
                  }}
                />
              </>
            }
          >
            <Board
              api={api}
              root={root}
              catalog={catalog}
              project={project}
              bridge={bridge as DesktopBridgeApi}
              initial={scene}
              fitInitially={!saved}
              hidden={hidden}
              generating={generating}
              generate={generate}
              drop={(items, point) => {
                if (api.current)
                  place(api.current, catalog.files, items, point);
              }}
              onSelection={selectReference}
              onBoard={setPlaced}
              open={(items, isPreview) => {
                const ids = Object.keys(
                  api.current?.getAppState().selectedElementIds ?? {},
                );
                if (isPreview) {
                  quick.current?.(ids);
                  return;
                }
                setSolo(null);
                dispatch({
                  type: "alongside",
                  files: getSlides(),
                  ids: ids.length ? ids : items.map((m) => m.id),
                });
              }}
            />
            {generating && !hidden && (
              <CanvasGenerationPanel
                badge={
                  <small title="原型使用预置样图，不调用图片服务">模拟</small>
                }
                open
                focusToken={1}
                initialRequest={draft}
                providerSettings={demoProviders}
                loading={false}
                error={null}
                onClose={() => setGenerating(false)}
                onRequestChange={setDraft}
                onReferenceCommit={async () => draft.reference ?? null}
                onReferenceRemove={() => selectReference([])}
                onSubmit={submitImage}
              />
            )}
          </WorkspaceRail>
        </div>
        {modal === "home" && (
          <Modal title="示例项目" close={() => setModal(null)}>
            <div className="lab-projects">
              {projects.map((p) => (
                <button
                  key={p.projectPath}
                  onClick={() => switchTo(p.projectPath)}
                >
                  <img
                    alt=""
                    src={p.projectPath === "radio" ? images.radio : images.lamp}
                  />
                  <strong>{p.name}</strong>
                </button>
              ))}
            </div>
          </Modal>
        )}
        {modal === "settings" && (
          <Modal title="项目设置" close={() => setModal(null)}>
            <div className="lab-settings">
              <strong>关联目录</strong>
              <p>
                选择「{projectName}
                」素材栏中显示的示例文件夹。原型不会读取本机文件。
              </p>
              {roots.map((entry) => (
                <label key={entry.id}>
                  {projectFolderIcon}
                  {entry.name}
                  <span className="lab-flex" />
                  <input
                    type="checkbox"
                    checked={enabled.includes(entry.id as Source)}
                    onChange={() => toggleDirectory(entry.id as Source)}
                  />
                </label>
              ))}
              <button
                className="lab-action lab-help-link"
                onClick={() => {
                  setModal(null);
                  api.current?.updateScene({
                    appState: {
                      openDialog: { name: "help" },
                      openMenu: null,
                      openPopup: null,
                    },
                    captureUpdate: CaptureUpdateAction.NEVER,
                  });
                }}
              >
                <LineIcon>
                  <circle cx="12" cy="12" r="9" />
                  <path d="M9.3 9a2.7 2.7 0 1 1 4.2 2.3C12.5 12 12 12.5 12 14M12 17h.01" />
                </LineIcon>
                画布帮助与快捷键
              </button>
            </div>
          </Modal>
        )}
        {notice && (
          <div role="status" className="lab-notice">
            {notice}
          </div>
        )}
      </WorkspaceProvider>
    </div>
  );
}
