import { useId, type ReactNode } from "react";
import { DesktopButton } from "./DesktopButton";
import { useModalFocus } from "./useModalFocus";

interface ConfirmDialogProps {
  title: ReactNode;
  description: string;
  cancelLabel: string;
  confirmLabel: string;
  onCancel: () => void;
  onConfirm: () => void;
  auxiliaryAction?: ReactNode;
}

export function ConfirmDialog({
  title,
  description,
  cancelLabel,
  confirmLabel,
  onCancel,
  onConfirm,
  auxiliaryAction,
}: ConfirmDialogProps) {
  const titleId = useId();
  const descriptionId = useId();
  const ref = useModalFocus<HTMLDivElement>({ open: true, onEscape: onCancel });

  return (
    <div className="dialog-backdrop">
      <div
        ref={ref}
        className="dialog-card dialog-card--confirm"
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        aria-describedby={descriptionId}
        data-corestudio-modal="true"
        onKeyDown={(event) => { if (event.key !== "Escape") event.stopPropagation(); }}
        tabIndex={-1}
      >
        <h2 id={titleId}>{title}</h2>
        <p id={descriptionId}>{description}</p>
        <footer className="dialog-card__footer">
          {auxiliaryAction}
          <DesktopButton size="small" data-modal-autofocus onClick={onCancel}>
            {cancelLabel}
          </DesktopButton>
          <DesktopButton size="small" variant="primary" onClick={onConfirm}>
            {confirmLabel}
          </DesktopButton>
        </footer>
      </div>
    </div>
  );
}
