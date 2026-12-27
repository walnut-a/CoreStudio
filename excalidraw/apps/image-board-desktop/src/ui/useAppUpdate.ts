import { useEffect, useState } from "react";
import type { UpdateBridge, UpdateState } from "../shared/appUpdate";

export interface AppUpdateControl {
  state: UpdateState;
  available: boolean;
  run: UpdateBridge["run"];
}

export function useAppUpdate(
  bridge?: UpdateBridge,
): AppUpdateControl | undefined {
  const [state, setState] = useState<UpdateState>({ phase: "idle" });
  useEffect(() => {
    if (!bridge) return;
    let waiting = true;
    const stop = bridge.subscribe((next) => {
      waiting = false;
      setState(next);
    });
    void bridge
      .run("status")
      .then((next) => {
        if (waiting) setState(next);
      })
      .catch(() => {});
    return () => {
      waiting = false;
      stop();
    };
  }, [bridge]);
  if (!bridge) return;
  return {
    state,
    available:
      ["available", "downloading", "verifying", "ready", "installing"].includes(
        state.phase,
      ) || state.error === "install",
    run: async (action) => {
      try {
        return await bridge.run(action);
      } catch {
        const next: UpdateState = { phase: "idle", error: "check" };
        setState(next);
        return next;
      }
    },
  };
}
