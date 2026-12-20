import { useCallback, useEffect, useState } from "react";
import type { ExcalidrawElement } from "@excalidraw/element/types";
import type { AppState } from "@excalidraw/excalidraw/types";
import type { DesktopBridgeApi } from "../shared/desktopBridgeTypes";
import type { PresentationFile } from "../shared/htmlPresentation";
import {
  collectPresentationCards,
  type PresentationCard,
} from "./projectAssetList";

export function usePresentationLibrary(
  projectPath: string | null,
  list: DesktopBridgeApi["listHtmlPresentations"],
  drawerOpen: boolean,
  report: (error: string) => void,
) {
  const [cards, setCards] = useState<PresentationCard[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [files, setFiles] = useState<PresentationFile[]>([]);
  const [revision, setRevision] = useState(0);
  const refresh = () => setRevision((n) => n + 1);
  useEffect(() => {
    if (!projectPath || !drawerOpen || !list) return;
    let active = true;
    list(projectPath)
      .then((data) => {
        if (active) setFiles(data);
      })
      .catch((error) => {
        if (active) report(String(error));
      });
    return () => {
      active = false;
    };
  }, [projectPath, list, drawerOpen, revision, report]);
  const update = useCallback(
    (
      elements: readonly ExcalidrawElement[],
      selected: AppState["selectedElementIds"],
    ) => {
      if (!projectPath) return;
      const next = collectPresentationCards(elements);
      setCards((prev) =>
        prev.length === next.length &&
        prev.every(
          (x, i) =>
            x.id === next[i].id &&
            x.asset === next[i].asset &&
            x.name === next[i].name &&
            x.summary === next[i].summary &&
            x.deleted === next[i].deleted,
        )
          ? prev
          : next,
      );
      const ids = Object.keys(selected);
      setSelectedId(
        ids.length === 1 &&
          next.some((card) => card.id === ids[0] && !card.deleted)
          ? ids[0]
          : null,
      );
    },
    [projectPath],
  );
  return {
    cards,
    files,
    refresh,
    update,
    selected: cards.find((card) => card.id === selectedId && !card.deleted),
  };
}
