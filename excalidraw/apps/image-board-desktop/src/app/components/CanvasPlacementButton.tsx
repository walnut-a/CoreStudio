import { useEffect, useState } from "react";
import { copy } from "../copy";
import {
  addToCanvasIcon,
  checkIcon,
  locateImageIcon,
  refreshIcon,
} from "./CoreStudioIcons";

export interface CanvasPlacement {
  onBoard: boolean;
  add: () => Promise<boolean>;
  locate?: () => void;
}

export function CanvasPlacementButton({
  onBoard,
  add,
  locate,
  className,
  tooltip = true,
}: CanvasPlacement & { className?: string; tooltip?: boolean }) {
  const [state, setState] = useState<"idle" | "adding" | "done" | "failed">(
    "idle",
  );
  useEffect(() => {
    if (state !== "done") return;
    const timer = setTimeout(() => setState("idle"), 1400);
    return () => clearTimeout(timer);
  }, [state]);
  const busy = state === "adding";
  const done = state === "done" || (onBoard && !locate);
  const failed = state === "failed" && !onBoard;
  const label = done
    ? copy.linked.onCanvas
    : onBoard
    ? copy.browse.locateOnCanvas
    : busy
    ? copy.linked.busy
    : failed
    ? copy.linked.retryPlace
    : copy.linked.place;
  return (
    <button
      type="button"
      title={tooltip ? label : undefined}
      aria-label={label}
      aria-busy={busy}
      data-label={label}
      className={className}
      data-added={done}
      data-error={failed}
      disabled={busy || (onBoard && !locate) || (done && !onBoard)}
      onClick={async () => {
        if (onBoard) {
          locate?.();
          return;
        }
        setState("adding");
        try {
          setState((await add()) ? "done" : "failed");
        } catch {
          setState("failed");
        }
      }}
    >
      {done
        ? checkIcon
        : onBoard
        ? locateImageIcon
        : busy || failed
        ? refreshIcon
        : addToCanvasIcon}
    </button>
  );
}
