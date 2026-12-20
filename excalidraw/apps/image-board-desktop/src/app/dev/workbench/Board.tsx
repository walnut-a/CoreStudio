import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type MutableRefObject,
  type RefObject,
} from "react";
import { Excalidraw } from "@excalidraw/excalidraw";
import { fitBoard, resizeView } from "../../canvasViewport";
import { CaptureUpdateAction, newElementWith } from "@excalidraw/element";
import type { ExcalidrawElement } from "@excalidraw/element/types";
import type {
  AppState,
  BinaryFiles,
  ExcalidrawImperativeAPI as Editor,
  ExcalidrawInitialDataState,
  ExcalidrawProps,
} from "@excalidraw/excalidraw/types";
import { ProjectFileCard } from "../../components/ProjectFileCard";
import { HtmlPresentationCard } from "../../components/HtmlPresentationCard";
import type { DesktopBridgeApi } from "../../../shared/desktopBridgeTypes";
import { getElementsSceneBounds } from "../../sceneGeometry";
import ProjectCanvasToolbar from "../../components/ProjectCanvasToolbar";
import { ExcalidrawThemeTokenBridge } from "../../components/ExcalidrawThemeTokenBridge";
import {
  CanvasFileHudOverlay,
  extractCanvasFileOverlayItems,
  getCanvasSelectionBounds,
} from "../../components/CanvasFileHudOverlay";
import { closeIcon, generateImageIcon } from "../../components/CoreStudioIcons";
import type { Catalog, Material } from "./assets";
import { assetOf } from "./scene";
import { IconButton } from "./IconButton";

export { fitBoard } from "../../canvasViewport";

export const dragFormat = "application/x-corestudio-workbench-lab";
const ui: ExcalidrawProps["UIOptions"] = {
  defaultSidebar: false,
  defaultToolbar: false,
  getFormFactor: () => "desktop",
  canvasActions: {
    clearCanvas: false,
    loadScene: false,
    saveToActiveFile: false,
    export: false,
    saveAsImage: false,
    toggleTheme: false,
  },
};

const selectedMaterials = (
  catalog: Catalog,
  elements: readonly ExcalidrawElement[],
  ids: readonly string[],
) =>
  elements.flatMap((el) => {
    if (el.isDeleted || !ids.includes(el.id)) return [];
    const material = catalog.byId(assetOf(el) ?? "");
    return material ? [material] : [];
  });

function snapshot(
  catalog: Catalog,
  elements: readonly ExcalidrawElement[],
  state: AppState,
) {
  const ids = Object.keys(state.selectedElementIds).filter(
    (id) => state.selectedElementIds[id],
  );
  const picked = selectedMaterials(catalog, elements, ids);
  const { scrollX, scrollY, zoom, offsetLeft, offsetTop, width, height } =
    state;
  return {
    ids,
    items: extractCanvasFileOverlayItems(elements),
    picked,
    bounds:
      getCanvasSelectionBounds(elements, ids) ??
      (ids.length === 1 && picked.length
        ? getElementsSceneBounds(elements.filter((el) => el.id === ids[0]))
        : null),
    viewport: {
      scrollX,
      scrollY,
      zoom: zoom.value,
      offsetLeft,
      offsetTop,
      width,
      height,
    },
    busy:
      !!state.editingTextElement ||
      !!state.resizingElement ||
      state.cursorButton === "down",
  };
}

export interface BoardProps {
  api: MutableRefObject<Editor | null>;
  catalog: Catalog;
  bridge: DesktopBridgeApi;
  project: string;
  root: RefObject<HTMLElement | null>;
  initial: ExcalidrawInitialDataState;
  fitInitially: boolean;
  hidden: boolean;
  generating: boolean;
  generate: (material?: Material) => void;
  open: (materials: Material[], preview: boolean) => void;
  drop: (
    materials: Material[],
    point: { clientX: number; clientY: number },
  ) => void;
  onBoard: (ids: string[]) => void;
  onSelection: (picked: Material[]) => void;
}

export function Board({
  api,
  catalog,
  project,
  bridge,
  root,
  initial,
  fitInitially,
  hidden,
  generating,
  generate,
  open,
  drop,
  onBoard,
  onSelection,
}: BoardProps) {
  const canvas = useRef<HTMLDivElement>(null);
  const lastFrame = useRef<DOMRect | null>(null);
  const [hud, setHud] = useState<ReturnType<typeof snapshot>>();
  const [inspecting, setInspecting] = useState(false);
  const droppedName = useRef<string | undefined>(undefined);
  const boardKey = useRef(""),
    selectionKey = useRef(""),
    hudKey = useRef("");
  const attach = useCallback(
    (editor: Editor | null) => {
      api.current = editor;
    },
    [api],
  );
  const init = useCallback(
    (editor: Editor) => {
      canvas.current?.ownerDocument.defaultView?.requestAnimationFrame(() => {
        if (api.current !== editor) return;
        editor.refresh();
        if (fitInitially) fitBoard(editor);
      });
    },
    [api, fitInitially],
  );
  useLayoutEffect(() => {
    const el = canvas.current,
      win = el?.ownerDocument.defaultView;
    if (!win || !el || hidden) return;
    lastFrame.current ??= el.getBoundingClientRect();
    const resize = new win.ResizeObserver(() => {
      const next = el.getBoundingClientRect(),
        editor = api.current,
        previous = lastFrame.current;
      if (
        editor &&
        previous?.width &&
        next.width &&
        (next.width !== previous.width || next.height !== previous.height)
      ) {
        editor.updateScene({
          appState: resizeView(editor, previous, next),
          captureUpdate: CaptureUpdateAction.NEVER,
        });
      }
      lastFrame.current = next;
      editor?.refresh();
    });
    resize.observe(el);
    return () => resize.disconnect();
  }, [api, hidden]);

  const change = useCallback(
    (
      els: readonly ExcalidrawElement[],
      state: AppState,
      files: BinaryFiles,
    ) => {
      const current = els.filter((e) => !e.isDeleted);
      let imported = false;
      for (const el of current) {
        if (el.type !== "image" || !el.fileId || catalog.byId(el.fileId))
          continue;
        const file = files[el.fileId];
        if (!file?.dataURL) continue;
        const name =
          droppedName.current ??
          "画布图片 " +
            (catalog.items.filter((m) => m.sourceId === "project").length + 1);
        droppedName.current = undefined;
        catalog.add(
          {
            id: file.id,
            asset: file.id,
            name,
            kind: "image",
            url: file.dataURL,
            sourceId: "project",
            source: "项目素材 / " + name,
            width: Math.max(1, Math.round(el.width)),
            height: Math.max(1, Math.round(el.height)),
          },
          file,
        );
        imported = true;
      }
      const onCanvas = Array.from(
        new Set(current.flatMap((e) => assetOf(e) ?? [])),
      );
      const key = onCanvas.join(",");
      if (imported || key !== boardKey.current) {
        boardKey.current = key;
        onBoard(onCanvas);
      }
      const data = snapshot(catalog, current, state);
      const selected = data.picked.map((m) => m.id).join(",");
      if (selected !== selectionKey.current) {
        selectionKey.current = selected;
        onSelection(data.picked);
        if (!selected) setInspecting(false);
      }
      const next = JSON.stringify(data);
      if (next !== hudKey.current) {
        hudKey.current = next;
        setHud(data);
      }
    },
    [catalog, onBoard, onSelection],
  );

  const file = hud?.picked.length === 1 ? hud.picked[0] : undefined;
  const fileSelected = !!file || !!hud?.bounds;
  useEffect(() => {
    if (generating) setInspecting(false);
  }, [generating]);
  const act = (ids: string[], preview: boolean) => {
    const items = selectedMaterials(
      catalog,
      api.current?.getSceneElements() ?? [],
      ids,
    );
    if (items.length) open(items, preview);
  };
  return (
    <div
      className="image-board-canvas lab-board"
      ref={canvas}
      inert={hidden}
      onDragOverCapture={(e) => {
        if (e.dataTransfer.types.includes(dragFormat)) {
          e.preventDefault();
          e.stopPropagation();
          e.dataTransfer.dropEffect = "copy";
        }
      }}
      onDropCapture={(e) => {
        const ids = e.dataTransfer.getData(dragFormat);
        if (!ids) {
          droppedName.current = e.dataTransfer.files[0]?.name;
          return;
        }
        e.stopPropagation();
        e.preventDefault();
        canvas.current
          ?.querySelector<HTMLElement>(".excalidraw-container")
          ?.focus({ preventScroll: true });
        drop(
          ids.split(",").flatMap((id) => catalog.byId(id) ?? []),
          { clientX: e.clientX, clientY: e.clientY },
        );
      }}
      onDoubleClickCapture={(e) => {
        if (
          e.target instanceof
            e.currentTarget.ownerDocument.defaultView!.HTMLCanvasElement &&
          file &&
          hud &&
          api.current?.getAppState().activeTool.type === "selection"
        ) {
          const box = hud.bounds ?? hud.items.find((i) => i.id === hud.ids[0]);
          if (!box) return;
          const v = hud.viewport;
          const x = (e.clientX - v.offsetLeft) / v.zoom - v.scrollX,
            y = (e.clientY - v.offsetTop) / v.zoom - v.scrollY;
          if (
            x < box.x ||
            x > box.x + box.width ||
            y < box.y ||
            y > box.y + box.height
          )
            return;
          e.stopPropagation();
          e.preventDefault();
          open([file], true);
        }
      }}
    >
      <Excalidraw
        langCode="zh-CN"
        initialData={initial}
        onInitialize={init}
        onExcalidrawAPI={attach}
        onChange={change}
        UIOptions={ui}
        detectScroll
        handleKeyboardGlobally={false}
        autoFocus
        validateEmbeddable={(link) =>
          link.includes(".corestudio.invalid/") ? true : undefined
        }
        renderEmbeddable={(el) => {
          const item = catalog.byId(assetOf(el) ?? "");
          if (!item) return null;
          if (item.kind === "html")
            return (
              <HtmlPresentationCard
                key={el.id}
                elementId={el.id}
                externalHud
                name={item.name}
                asset={item.asset}
                projectPath={project}
                permissions={bridge}
                open={bridge.openHtmlPresentation}
                onOpenFullscreen={() => act([el.id], true)}
              />
            );
          return (
            <ProjectFileCard
              key={el.id}
              id={el.id}
              project={project}
              name={item.name}
              bridge={bridge}
              editable
              externalHud
              inline={String(el.customData?.markdown ?? item.inline)}
              onPreview={() => act([el.id], true)}
              onSave={() => api.current?.refresh()}
              onSaveInline={(before, source) => {
                const editor = api.current;
                const elements = editor?.getSceneElementsIncludingDeleted();
                const current = elements?.find(
                  (e) => e.id === el.id && !e.isDeleted,
                );
                if (
                  !editor ||
                  !elements ||
                  !current ||
                  current.customData?.markdown !== before
                )
                  throw new Error("画布上的手记已更新，请重新打开。");
                editor.updateScene({
                  elements: elements.map((e) =>
                    e === current
                      ? newElementWith(e, {
                          customData: { ...e.customData, markdown: source },
                        })
                      : e,
                  ),
                  captureUpdate: CaptureUpdateAction.IMMEDIATELY,
                });
              }}
            />
          );
        }}
        renderSelectedShapeActions={
          fileSelected || generating
            ? ({
                fullSelectedShapeActions,
                shouldRenderSelectedShapeActions,
              }) =>
                inspecting && !generating ? (
                  <section className="lab-inspector">
                    <div className="lab-title">
                      <strong>检视</strong>
                      <IconButton
                        icon={closeIcon}
                        name="关闭检视"
                        onClick={() => setInspecting(false)}
                      />
                    </div>
                    {file && (
                      <>
                        <b>{file.name}</b>
                        <small>{file.source}</small>
                        {file.url && <img alt={file.name} src={file.url} />}
                        {file.kind === "image" && (
                          <small>
                            {file.width} × {file.height} px
                          </small>
                        )}
                        {file.id === "radio" && (
                          <button
                            className="lab-action"
                            onClick={() => generate(file)}
                          >
                            {generateImageIcon}基于此参数再生成
                          </button>
                        )}
                      </>
                    )}
                    {shouldRenderSelectedShapeActions &&
                      fullSelectedShapeActions}
                  </section>
                ) : null
            : undefined
        }
      >
        <ProjectCanvasToolbar onGenerate={() => generate()} />
        <ExcalidrawThemeTokenBridge targetRef={root} />
      </Excalidraw>
      {hud && (
        <CanvasFileHudOverlay
          onInspect={
            fileSelected && !generating
              ? () => setInspecting((value) => !value)
              : undefined
          }
          items={hud.items}
          viewport={hud.viewport}
          selectedIds={hud.ids}
          selectionBounds={hud.bounds}
          onQuickLook={(ids) => act(ids, true)}
          onOpenAlongside={(ids) => act(ids, false)}
          disabled={hidden || hud.busy}
        />
      )}
    </div>
  );
}
