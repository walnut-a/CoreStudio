import { createPortal } from "react-dom";
import { useApp } from "@excalidraw/excalidraw/components/App";
import { useAppStateValue } from "@excalidraw/excalidraw/hooks/useAppStateValue";
import type { RefObject } from "react";

import { DesktopCanvasToolbar } from "./DesktopCanvasToolbar";

export default function ProjectCanvasToolbar({
  targetRef,
}: {
  targetRef: RefObject<HTMLElement | null>;
}) {
  const app = useApp();
  const activeTool = useAppStateValue("activeTool");
  const hidden = useAppStateValue(
    (state) => state.viewModeEnabled || state.zenModeEnabled,
  );
  const target = targetRef.current;
  if (hidden || !target) {
    return null;
  }

  return createPortal(
    <DesktopCanvasToolbar
      activeToolType={activeTool.type}
      toolLocked={activeTool.locked}
      onSelectTool={(type) => {
        app.setActiveTool({ type });
        app.focusContainer();
      }}
      onStickyNotePointerDown={(event) =>
        app.toolDrag.handleButtonPointerDown("stickynote", event)
      }
      onToggleToolLock={() => app.toggleLock()}
      onOpenMermaidDialog={() =>
        app.setOpenDialog({ name: "ttd", tab: "mermaid" })
      }
    />,
    target,
  );
}
