import { createPortal } from "react-dom";
import {
  useApp,
  useExcalidrawContainer,
  useExcalidrawActionManager,
} from "@excalidraw/excalidraw/components/App";
import { useAppStateValue } from "@excalidraw/excalidraw/hooks/useAppStateValue";
import {
  UndoRedoActions,
  ZoomMenu,
} from "@excalidraw/excalidraw/components/Actions";
import {
  Minimap,
  MINIMAP_MIN_EDITOR_HEIGHT,
} from "@excalidraw/excalidraw/components/Minimap/Minimap";
import { copy } from "../ui/copy";
import { generateImageIcon } from "../ui/CoreStudioIcons";
import { DesktopCanvasToolbar } from "./DesktopCanvasToolbar";

export default function ProjectCanvasToolbar({
  onGenerate,
}: {
  onGenerate?: () => void;
}) {
  const app = useApp();
  const { container: target } = useExcalidrawContainer();
  const actionManager = useExcalidrawActionManager();
  const width = useAppStateValue("width");
  const height = useAppStateValue("height");
  const mapEnabled = useAppStateValue("minimapEnabled");
  const mapAvailable = height >= MINIMAP_MIN_EDITOR_HEIGHT;
  const showHistory = width >= 460;
  const showMap = width >= 496;
  const activeTool = useAppStateValue("activeTool");
  const hidden = useAppStateValue(
    (state) => state.viewModeEnabled || state.zenModeEnabled,
  );
  if (hidden || !target) {
    return null;
  }

  const history = <UndoRedoActions renderAction={actionManager.renderAction} />;
  const map = mapAvailable && actionManager.renderAction("minimap");
  return createPortal(
    <DesktopCanvasToolbar
      leadingTools={
        <>
          <div className="zoom-actions">
            <ZoomMenu actionManager={actionManager} />
            {showMap && map}
          </div>
          {showHistory && history}
          {mapAvailable && mapEnabled && (
            <Minimap
              className={
                showMap ? "toolbar-map" : "toolbar-map toolbar-map--more"
              }
            />
          )}
          <span
            className="desktop-canvas-toolbar__divider"
            aria-hidden="true"
          />
        </>
      }
      moreTools={(close) => (
        <>
          {(!showHistory || (!showMap && map)) && (
            <div className="desktop-canvas-toolbar__overflow">
              {!showHistory && history}
              {!showMap && map && <div onClick={close}>{map}</div>}
            </div>
          )}
          {onGenerate && (
            <button
              type="button"
              role="menuitem"
              className="desktop-canvas-toolbar__menu-item"
              data-testid="desktop-toolbar-generate"
              onClick={() => {
                close();
                onGenerate();
              }}
            >
              <span className="desktop-canvas-toolbar__menu-icon">
                {generateImageIcon}
              </span>
              <span className="desktop-canvas-toolbar__menu-label">
                {copy.workbench.imageGeneration}
              </span>
            </button>
          )}
        </>
      )}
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
