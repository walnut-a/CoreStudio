import { useEffect, useState } from "react";
import type { ExcalidrawImperativeAPI } from "@excalidraw/excalidraw/types";
import { copy } from "../copy";
import { closeIcon, locateImageIcon } from "./CoreStudioIcons";
import { DesktopButton } from "./DesktopButton";
import "./AgentBoardSelectionBar.css";

interface AgentDeliveryNoticeProps {
  api: ExcalidrawImperativeAPI;
  elementId: string;
  hidden: boolean;
  onDismiss: () => void;
}

export function AgentDeliveryNotice({
  api,
  elementId,
  onDismiss,
  hidden,
}: AgentDeliveryNoticeProps) {
  const [offscreen, setOffscreen] = useState(false);
  useEffect(() => {
    const check = () => {
      const card = api.getSceneElementsMapIncludingDeleted().get(elementId);
      if (!card || card.isDeleted) return false;
      const { scrollX, scrollY, zoom, width, height } = api.getAppState();
      const x = (card.x + card.width / 2 + scrollX) * zoom.value;
      const y = (card.y + card.height / 2 + scrollY) * zoom.value;
      return x < 0 || y < 0 || x > width || y > height;
    };
    if (!check()) {
      onDismiss();
      return;
    }
    setOffscreen(true);
    return api.onChange(() => {
      if (!check()) onDismiss();
    });
  }, [api, elementId, onDismiss]);

  if (!offscreen || hidden) return null;
  return (
    <div
      className="agent-board-selection-bar agent-board-selection-bar--delivery"
      onPointerDown={(event) => event.stopPropagation()}
      onKeyDown={(event) => {
        if (event.key === "Escape") {
          event.stopPropagation();
          onDismiss();
        }
      }}
    >
      <DesktopButton
        size="small"
        onClick={(event) => {
          const win = event.currentTarget.ownerDocument.defaultView;
          const reducedMotion = win?.matchMedia?.(
            "(prefers-reduced-motion: reduce)",
          ).matches;
          const target = api
            .getSceneElementsMapIncludingDeleted()
            .get(elementId);
          if (target && !target.isDeleted)
            api.setViewport({
              target,
              fit: "none",
              ...(!reducedMotion ? { animation: { duration: 250 } } : {}),
            });
          onDismiss();
        }}
      >
        {locateImageIcon}
        {copy.agentBoard.showArtifact}
      </DesktopButton>
      <DesktopButton
        size="small"
        className="agent-board-selection-bar__icon-button"
        onClick={onDismiss}
        aria-label={copy.agentBoard.dismissArtifact}
      >
        {closeIcon}
      </DesktopButton>
    </div>
  );
}
