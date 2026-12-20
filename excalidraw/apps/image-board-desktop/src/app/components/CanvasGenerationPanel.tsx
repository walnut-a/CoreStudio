import type { ReactNode } from "react";
import { copy } from "../copy";
import {
  GenerateImageDialog,
  type GenerateImageDialogProps,
} from "./GenerateImageDialog";
import { generateImageIcon, closeIcon } from "./CoreStudioIcons";
import "./CanvasGenerationPanel.css";

export function CanvasGenerationPanel({
  badge,
  ...dialog
}: GenerateImageDialogProps & { badge?: ReactNode }) {
  if (!dialog.open) return null;
  const name = copy.workbench.imageGeneration;
  const close = copy.sideDock.close(name);
  return (
    <section
      className="canvas-generation"
      aria-label={name}
      onKeyDown={(e) => e.stopPropagation()}
      onKeyUp={(e) => e.stopPropagation()}
    >
      <div className="canvas-panel-title">
        {generateImageIcon}
        <strong>{name}</strong>
        {badge}
        <button
          type="button"
          title={close}
          aria-label={close}
          onClick={dialog.onClose}
        >
          {closeIcon}
        </button>
      </div>
      <GenerateImageDialog
        {...dialog}
        focusToken={
          dialog.initialRequest.reference?.enabled ? 0 : dialog.focusToken
        }
      />
    </section>
  );
}
