import { useMemo, useRef, type RefObject } from "react";
import { CaptureUpdateAction, newEmbeddableElement } from "@excalidraw/element";
import { newImageElement } from "@excalidraw/element/newElement";
import type { FileId } from "@excalidraw/element/types";
import type { ExcalidrawImperativeAPI } from "@excalidraw/excalidraw/types";
import { PRESENTATION_LINK_PREFIX } from "../shared/htmlPresentation";
import {
  defaultCardSizeForAsset,
  documentLink,
  noteLink,
} from "../shared/projectDocumentAsset";
import type { ImageRecordMap } from "../shared/projectTypes";
import { copy } from "./copy";
import { projectErrorMessage } from "./currentProjectState";
import { arrangeGalleryFiles, GAP } from "./galleryLayout";
import {
  collectPresentationCards,
  type ProjectAssetItem,
} from "./projectAssetList";
import {
  findNearestOpenScenePlacement,
  normalizeGeneratedImageDimensions,
} from "./project/imagePlacement";
import {
  getSceneOccupiedBounds,
  getViewportCenterFromAppState,
} from "./sceneGeometry";
import { appendElementsWithSyncedIndices } from "./sceneOrder";

export const projectAssetDragType = "application/x-corestudio-project-assets";
type Point = { x: number; y: number };
type Options = {
  project: string | null;
  items: readonly ProjectAssetItem[];
  records: ImageRecordMap;
  apiRef: RefObject<ExcalidrawImperativeAPI | null>;
  hydrate: (ids: string[]) => Promise<string[]>;
  notify: (message: string) => void;
  locateImage: (id: string) => void;
  locateElement: (id: string) => void;
};

export function useProjectAssetPlacement({
  project,
  items,
  records,
  apiRef,
  hydrate,
  notify,
  locateImage,
  locateElement,
}: Options) {
  const byId = useMemo(
    () => new Map(items.map((item) => [item.id, item])),
    [items],
  );
  const live = useRef({ project, byId, records });
  live.current = { project, byId, records };
  // Only an opaque handle crosses DataTransfer. Resolve local assets against
  // the currently open project, never a path or URL from the drop event.
  const drag = useRef<{ project: string; token: string; ids: string[] } | null>(
    null,
  );
  const place = async (ids: string[], point?: Point) => {
    const api = apiRef.current;
    if (!project || !api || !ids.length || live.current.project !== project)
      return false;
    const current = () =>
      live.current.project === project && apiRef.current === api;
    const unavailable = () => new Error(copy.workbench.fileUnavailable);
    const resolve = () => {
      const scene = api.getSceneElementsIncludingDeleted();
      const seen = new Set(
        collectPresentationCards(scene)
          .filter((c) => !c.deleted)
          .map((c) => c.asset),
      );
      for (const el of scene)
        if (!el.isDeleted && el.type === "image" && el.fileId)
          seen.add(el.fileId);
      return ids
        .map((id) => {
          const item = live.current.byId.get(id);
          if (!item) throw unavailable();
          return item;
        })
        .filter(
          (item) =>
            point || !seen.has("fileId" in item ? item.fileId : item.asset),
        );
    };
    try {
      const missing = resolve().flatMap((item) =>
        "fileId" in item ? [item.fileId] : [],
      );
      if (missing.length) {
        const loaded = new Set(await hydrate(missing));
        if (!current()) return false;
        if (missing.some((id) => !loaded.has(id))) throw unavailable();
      }
      // A delivery or a second add may have landed while previews loaded.
      const batch = resolve();
      if (!batch.length) return true;
      const before = api.getSceneElementsIncludingDeleted();
      const layout = arrangeGalleryFiles(batch, (item) => {
        if ("fileId" in item) {
          const record = live.current.records[item.fileId];
          if (!record || !(record.width > 0 && record.height > 0))
            throw unavailable();
          const { width, height } = normalizeGeneratedImageDimensions(record);
          return [Math.max(1, width), Math.max(1, height)];
        }
        if (item.asset.startsWith("notes/")) return [360, 222];
        const { width, height } = defaultCardSizeForAsset(
          item.asset,
          item.title,
        );
        return [width, height];
      });
      const center = getViewportCenterFromAppState(api.getAppState());
      const at =
        point ??
        findNearestOpenScenePlacement({
          startX: center.x - layout.width / 2,
          startY: center.y - layout.height / 2,
          totalWidth: layout.width,
          totalHeight: layout.height,
          occupiedBounds: getSceneOccupiedBounds(before),
          gap: GAP,
        });
      const elements = layout.items.map(({ file, x, y, width, height }) => {
        const geometry = { x: at.x + x, y: at.y + y, width, height };
        if ("fileId" in file)
          return newImageElement({
            ...geometry,
            type: "image",
            fileId: file.fileId as FileId,
            status: "saved",
            scale: [1, 1],
          });
        const note = file.asset.startsWith("notes/");
        const markdown = note
          ? before.find((el) => !el.isDeleted && el.id === file.elementIds[0])
              ?.customData?.markdown
          : undefined;
        if (note && typeof markdown !== "string") throw unavailable();
        return newEmbeddableElement({
          ...geometry,
          type: "embeddable",
          strokeColor: "transparent",
          roughness: 0,
          link: note
            ? noteLink
            : file.kind === "html"
            ? PRESENTATION_LINK_PREFIX + encodeURIComponent(file.asset)
            : documentLink(file.asset),
          customData: note
            ? { markdown }
            : { presentationName: file.title, size: file.size },
        });
      });
      api.updateScene({
        elements: appendElementsWithSyncedIndices(before, elements),
        captureUpdate: CaptureUpdateAction.IMMEDIATELY,
      });
      return true;
    } catch (error) {
      if (current())
        notify(projectErrorMessage(error, copy.workbench.fileUnavailable));
      return false;
    }
  };
  return {
    add: (ids: string[]) => place(ids),
    locate: (id: string) => {
      const item = byId.get(id);
      if (!item) return;
      if ("fileId" in item) locateImage(item.fileId);
      else if (item.elementIds.length) locateElement(item.elementIds[0]);
    },
    startDrag: (data: DataTransfer, ids: string[]) => {
      if (!project) return;
      const token = crypto.randomUUID();
      drag.current = { project, token, ids };
      data.effectAllowed = "copy";
      data.setData(projectAssetDragType, token);
    },
    cancelDrag: () => {
      drag.current = null;
    },
    acceptDrop: (data: DataTransfer, point: Point) => {
      const current = drag.current;
      if (
        !current ||
        current.project !== project ||
        current.token !== data.getData(projectAssetDragType)
      )
        return false;
      drag.current = null;
      void place(current.ids, point);
      return true;
    },
  };
}
