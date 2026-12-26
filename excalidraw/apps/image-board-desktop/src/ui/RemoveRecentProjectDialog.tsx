import { ConfirmDialog } from "./ConfirmDialog";
import { revealProjectIcon } from "./CoreStudioIcons";
import { copy } from "./copy";

interface Props {
  name: string;
  path: string;
  onReveal?: (path: string) => void;
  onCancel: () => void;
  onConfirm: () => void;
}

export function RemoveRecentProjectDialog({ name, path, onReveal, onCancel, onConfirm }: Props) {
  return (
    <ConfirmDialog
      title={<span title={path}>{copy.welcome.removeRecentTitle(name)}</span>}
      description={copy.welcome.removeRecentHint}
      cancelLabel={copy.welcome.cancel}
      confirmLabel={copy.welcome.remove}
      onCancel={onCancel}
      onConfirm={onConfirm}
      auxiliaryAction={onReveal && (
        <button
          type="button"
          className="welcome-project-reveal"
          title={copy.welcome.revealFolder}
          aria-label={copy.welcome.revealFolder}
          onClick={() => onReveal(path)}
        >
          {revealProjectIcon}
        </button>
      )}
    />
  );
}
