import { useEffect, useMemo, useState } from "react";
import type { ExcalidrawImperativeAPI } from "@excalidraw/excalidraw/types";
import { copy } from "../copy";
import { closeIcon, locateImageIcon } from "./CoreStudioIcons";
import { DesktopButton } from "./DesktopButton";
import "./AgentBoardSelectionBar.css";

interface AgentDeliveryNoticeProps {
  api: ExcalidrawImperativeAPI;
  elementId: string;
  elementIds?: readonly string[];
  hidden: boolean;
  raised?: boolean;
  onDismiss: () => void;
}

export function AgentDeliveryNotice({
  api,
  elementId,
  elementIds,
  onDismiss,
  hidden,
  raised = false,
}: AgentDeliveryNoticeProps) {
  const ids = useMemo(
    () => (elementIds && elementIds.length > 0 ? elementIds : [elementId]),
    [elementId, elementIds],
  );
  const [state, setState] = useState<{
    offscreen: boolean;
    count: number;
    taskName?: string;
  }>({ offscreen: false, count: 0 });

  useEffect(() => {
    const inspect = () => {
      const map = api.getSceneElementsMapIncludingDeleted();
      const { scrollX, scrollY, zoom, width, height } = api.getAppState();
      const liveCards = ids
        .map((id) => map.get(id))
        .filter((el): el is NonNullable<typeof el> => Boolean(el && !el.isDeleted));
      if (liveCards.length === 0) {
        return { offscreen: false, count: 0, taskName: undefined };
      }
      const anyOffscreen = liveCards.some((card) => {
        const x = (card.x + card.width / 2 + scrollX) * zoom.value;
        const y = (card.y + card.height / 2 + scrollY) * zoom.value;
        return x < 0 || y < 0 || x > width || y > height;
      });
      const latest = liveCards[liveCards.length - 1];
      const frame =
        latest.frameId && typeof latest.frameId === "string"
          ? map.get(latest.frameId)
          : undefined;
      const taskName =
        frame &&
        !frame.isDeleted &&
        "name" in frame &&
        typeof frame.name === "string" &&
        frame.name.trim()
          ? frame.name.trim()
          : undefined;
      return { offscreen: anyOffscreen, count: liveCards.length, taskName };
    };
    const initial = inspect();
    if (!initial.offscreen) {
      onDismiss();
      return;
    }
    setState(initial);
    return api.onChange(() => {
      const next = inspect();
      if (!next.offscreen) {
        onDismiss();
        return;
      }
      setState(next);
    });
  }, [api, ids, onDismiss]);

  if (!state.offscreen || hidden) return null;
  const label =
    state.count > 1
      ? copy.agentBoard.showArtifacts(state.count, state.taskName)
      : state.taskName
      ? copy.agentBoard.showArtifactWithTask(state.taskName)
      : copy.agentBoard.showArtifact;

  return (
    <div
      className={
        raised
          ? "agent-board-selection-bar agent-board-selection-bar--delivery agent-board-selection-bar--delivery-raised"
          : "agent-board-selection-bar agent-board-selection-bar--delivery"
      }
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
          const map = api.getSceneElementsMapIncludingDeleted();
          const liveCards = ids
            .map((id) => map.get(id))
            .filter(
              (el): el is NonNullable<typeof el> => Boolean(el && !el.isDeleted),
            );
          const latest = liveCards[liveCards.length - 1];
          // When multiple artifacts landed inside the same task frame, frame
          // the entire task box so the user sees the whole group at once.
          const sharedFrameId =
            liveCards.length > 1 && latest?.frameId
              ? liveCards.every((el) => el.frameId === latest.frameId)
                ? latest.frameId
                : null
              : null;
          const sharedFrame = sharedFrameId ? map.get(sharedFrameId) : undefined;
          const target =
            sharedFrame && !sharedFrame.isDeleted ? sharedFrame : latest;
          if (target && !target.isDeleted)
            api.setViewport({
              target,
              fit: sharedFrame && !sharedFrame.isDeleted ? "contain" : "none",
              ...(!reducedMotion ? { animation: { duration: 250 } } : {}),
            });
          onDismiss();
        }}
      >
        {locateImageIcon}
        {label}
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
