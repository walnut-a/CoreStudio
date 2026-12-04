import { MainMenu } from "@excalidraw/excalidraw/index";

import { copy } from "../copy";
import {
  copyIcon,
  exportImageIcon,
  projectFolderIcon,
} from "./CoreStudioIcons";

import "./ProjectMainMenu.css";

interface ProjectMainMenuProps {
  onExportImage?: () => void;
  onSwitchProject?: () => void;
  onCopyBoardAddress?: () => void;
  onCopyBoardLinkInstruction?: () => void;
  canvasUtilityActionsVisible?: boolean;
}

export const ProjectMainMenu = ({
  onExportImage,
  onSwitchProject,
  onCopyBoardAddress,
  onCopyBoardLinkInstruction,
  canvasUtilityActionsVisible = true,
}: ProjectMainMenuProps) => (
  <MainMenu>
    <MainMenu.Group>
      {onSwitchProject ? (
        <MainMenu.Item
          icon={projectFolderIcon}
          onSelect={onSwitchProject}
          aria-label={copy.menu.switchProject}
        >
          {copy.menu.switchProject}
        </MainMenu.Item>
      ) : null}
      {canvasUtilityActionsVisible && onExportImage ? (
        <MainMenu.Item icon={exportImageIcon} onSelect={onExportImage}>
          {copy.menu.exportImage}
        </MainMenu.Item>
      ) : null}
      {canvasUtilityActionsVisible && onCopyBoardAddress ? (
        <MainMenu.Item
          icon={copyIcon}
          onSelect={onCopyBoardAddress}
          aria-label={copy.menu.copyBoardAddress}
        >
          {copy.menu.copyBoardAddress}
        </MainMenu.Item>
      ) : null}
      {canvasUtilityActionsVisible && onCopyBoardLinkInstruction ? (
        <MainMenu.Item
          icon={copyIcon}
          onSelect={onCopyBoardLinkInstruction}
          aria-label={copy.menu.copyBoardLinkInstruction}
        >
          {copy.menu.copyBoardLinkInstruction}
        </MainMenu.Item>
      ) : null}
    </MainMenu.Group>
  </MainMenu>
);
