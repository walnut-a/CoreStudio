import { createPortal } from "react-dom";
import {
  useApp,
  useExcalidrawContainer,
  useExcalidrawActionManager,
} from "@excalidraw/excalidraw/components/App";
import { useAppStateValue } from "@excalidraw/excalidraw/hooks/useAppStateValue";
import { ZoomMenu } from "@excalidraw/excalidraw/components/Actions";
import {
  Minimap,
  MINIMAP_MIN_EDITOR_HEIGHT,
} from "@excalidraw/excalidraw/components/Minimap/Minimap";
import { actionToggleMinimap } from "@excalidraw/excalidraw/actions/actionToggleMinimap";
import DropdownMenu from "@excalidraw/excalidraw/components/dropdownMenu/DropdownMenu";
import { checkIcon } from "@excalidraw/excalidraw/components/icons";
import { t } from "@excalidraw/excalidraw/i18n";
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
  const height = useAppStateValue("height");
  const mapEnabled = useAppStateValue("minimapEnabled");
  const mapAvailable = height >= MINIMAP_MIN_EDITOR_HEIGHT;
  const activeTool = useAppStateValue("activeTool");
  const hidden = useAppStateValue(
    (state) => state.viewModeEnabled || state.zenModeEnabled,
  );
  if (hidden || !target) {
    return null;
  }

  return createPortal(
    <DesktopCanvasToolbar
      leadingTools={
        <>
          <div className="zoom-actions">
            <ZoomMenu actionManager={actionManager}>
              {mapAvailable && actionManager.isActionEnabled(actionToggleMinimap) && (
                <>
                  <DropdownMenu.Separator />
                  <DropdownMenu.Item
                    role="menuitemcheckbox"
                    aria-checked={mapEnabled}
                    data-testid="zoom-menu-minimap"
                    icon={actionToggleMinimap.icon}
                    badge={mapEnabled && checkIcon}
                    onSelect={() => actionManager.executeAction(actionToggleMinimap, "ui")}
                  >
                    {t("labels.minimap")}
                  </DropdownMenu.Item>
                </>
              )}
            </ZoomMenu>
          </div>
          {mapAvailable && mapEnabled && (
            <Minimap className="toolbar-map" />
          )}
          <span
            className="desktop-canvas-toolbar__divider"
            aria-hidden="true"
          />
        </>
      }
      moreTools={(close) => onGenerate && (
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
