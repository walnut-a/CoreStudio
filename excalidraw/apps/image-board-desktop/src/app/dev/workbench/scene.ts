import { pointFrom, type LocalPoint } from "@excalidraw/math";
import { FONT_FAMILY, viewportCoordsToSceneCoords } from "@excalidraw/common";
import {
  CaptureUpdateAction,
  convertToExcalidrawElements,
  syncInvalidIndices,
  newEmbeddableElement,
} from "@excalidraw/element";
import type { ExcalidrawElement } from "@excalidraw/element/types";
import type { ExcalidrawElementSkeleton as Shape } from "@excalidraw/element/transform";
import type {
  BinaryFiles,
  ExcalidrawImperativeAPI as Editor,
  ExcalidrawInitialDataState,
} from "@excalidraw/excalidraw/types";
import { noteLink } from "../../../shared/projectDocumentAsset";
import { PRESENTATION_LINK_PREFIX } from "../../../shared/htmlPresentation";
import { getViewportCenterFromAppState } from "../../sceneGeometry";
import { byId, fileId, type Material } from "./assets";

const text = (
  x: number,
  y: number,
  label: string,
  size: number,
  ink = "#262629",
): Shape => ({
  type: "text",
  x,
  y,
  text: label,
  fontSize: size,
  fontFamily: FONT_FAMILY.Helvetica,
  strokeColor: ink,
});
const photo = (key: string, x: number, y: number, width: number): Shape => {
  const ref = byId(key)!;
  return {
    type: "image",
    x,
    y,
    width,
    height: (width * ref.height) / ref.width,
    fileId: fileId(key),
    status: "saved",
  };
};
const pt = (x: number, y: number) => pointFrom<LocalPoint>(x, y);
const orange = "#d65824";
const elements = (list: Shape[]) => convertToExcalidrawElements(list);

export function sampleBoard(
  files: BinaryFiles,
  project: string,
): ExcalidrawInitialDataState {
  const radio: Shape[] = [
    text(0, 0, "桌面收音机", 34),
    text(757, 10, "形态参考", 22, "#69696e"),
    photo("radio", 0, 65, 684),
    photo("t4", 757, 65, 250),
    photo("tp1", 790, 275, 190),
    {
      type: "ellipse",
      x: 412,
      y: 337,
      width: 93,
      height: 91,
      strokeColor: orange,
      roughness: 1.6,
      strokeWidth: 2,
    },
    {
      type: "arrow",
      x: 501,
      y: 513,
      points: [pt(0, 0), pt(-23, -46), pt(-35, -78)],
      strokeColor: orange,
      strokeWidth: 2,
      roughness: 1.7,
      endArrowhead: "arrow",
    },
    text(396, 538, "小旋钮往里收 3 mm", 23, orange),
    ...["#e7e1d8", "#a7a39b", "#363534", "#e27435"].map(
      (color, i): Shape => ({
        type: "ellipse",
        x: 1 + i * 48,
        y: 537,
        width: 33,
        height: 33,
        strokeColor: color,
        backgroundColor: color,
        fillStyle: "solid",
        roughness: 0,
        strokeWidth: 1,
      }),
    ),
    text(757, 538, "T 4    /    TP 1", 17, "#808085"),
  ];
  const lamp: Shape[] = [
    text(0, 0, "阅读灯", 34),
    photo("lamp", 0, 60, 708),
    text(760, 105, "材质与灯光", 26),
    text(760, 174, "拉丝铝外壳\n\n内侧漫反射\n\n减少正面眩光", 21, "#5f5e5c"),
    {
      type: "arrow",
      x: 756,
      y: 184,
      points: [pt(0, 0), pt(-78, -60), pt(-206, -19)],
      strokeColor: orange,
      strokeWidth: 2,
      endArrowhead: "arrow",
    },
  ];
  const scene = elements(project === "radio" ? radio : lamp);
  return {
    elements: scene,
    files: Object.fromEntries(
      scene.flatMap((el) =>
        el.type === "image" && el.fileId ? [[el.fileId, files[el.fileId]]] : [],
      ),
    ),
    appState: {
      viewBackgroundColor: "#ffffff",
      currentItemStrokeColor: orange,
      currentItemFontFamily: FONT_FAMILY.Helvetica,
    },
  };
}

export const assetOf = (e: ExcalidrawElement): string | undefined =>
  e.type === "image"
    ? e.fileId ?? undefined
    : (e.customData?.prototypeId as string | undefined);

export function place(
  editor: Editor,
  files: BinaryFiles,
  items: Material[],
  drop?: { clientX: number; clientY: number },
) {
  if (!items.length) return false;
  const existing = editor.getSceneElementsIncludingDeleted();
  const state = editor.getAppState();
  const visible = editor.getSceneElements();
  const at = drop
    ? viewportCoordsToSceneCoords(drop, state)
    : getViewportCenterFromAppState(state);
  const width = Math.min(350, 310 / state.zoom.value);
  let x = at.x - width / 2,
    y = at.y - (width * items[0].height) / items[0].width / 2;
  if (!drop) {
    // Search outward from the visible center without covering the review notes.
    const free = (u: number, v: number) =>
      visible.every(
        (e) =>
          e.x + e.width + 18 < u ||
          e.x > u + width * items.length + 18 ||
          e.y + e.height + 18 < v ||
          e.y > v + width * 1.35 + 18,
      );
    find: for (let r = 0; r <= 40; r++) {
      for (let j = -r; j <= r; j++)
        for (let i = -r; i <= r; i++) {
          if (Math.max(Math.abs(i), Math.abs(j)) !== r) continue;
          if (free(x + i * 72, y + j * 72)) {
            x += i * 72;
            y += j * 72;
            break find;
          }
        }
    }
  }
  const inserted = items.map((m, i) => {
    const left = x + i * (width + 20);
    if (m.kind === "image")
      return elements([
        {
          type: "image",
          x: left,
          y,
          width,
          height: (width * m.height) / m.width,
          fileId: fileId(m.id),
          status: "saved",
        },
      ])[0];
    return newEmbeddableElement({
      type: "embeddable",
      x: left,
      y,
      width,
      height: (width * m.height) / m.width,
      roughness: 0,
      strokeColor: "transparent",
      link:
        m.kind === "markdown" ? noteLink : PRESENTATION_LINK_PREFIX + m.asset,
      customData: {
        prototypeId: m.id,
        markdown: m.inline,
        presentationName: m.name,
      },
    });
  });
  const added = items.flatMap((m) =>
    m.kind === "image" && !editor.getFiles()[fileId(m.id)]
      ? [files[fileId(m.id)]]
      : [],
  );
  if (added.length) editor.addFiles(added);
  const selected = Object.fromEntries(
    inserted.map((e) => [e.id, true as const]),
  );
  editor.updateScene({
    elements: syncInvalidIndices([...existing, ...inserted]),
    appState: {
      selectedElementIds: selected,
      selectedGroupIds: {},
      editingGroupId: null,
    },
    captureUpdate: CaptureUpdateAction.IMMEDIATELY,
  });
  if (!drop)
    editor.setViewport({
      target: inserted,
      fit: "scale-down",
      animation: false,
    });
  return true;
}
