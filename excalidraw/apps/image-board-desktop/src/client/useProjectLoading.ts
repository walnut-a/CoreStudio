import { useEffect, useState } from "react";

export type ProjectLoad =
  | { source: "recent" | "sidebar"; path: string }
  | { source: "open" | "create" | "home" };

// Block duplicate submissions immediately, but only paint a slow request.
// Identity matters: a second visit to the same path gets its own delay.
export function useProjectLoading() {
  const [pending, setPending] = useState<ProjectLoad | null>(null);
  const [visible, setVisible] = useState<ProjectLoad | null>(null);
  useEffect(() => {
    if (!pending) return;
    const timer = window.setTimeout(() => setVisible(pending), 200);
    return () => window.clearTimeout(timer);
  }, [pending]);
  return {
    loadingProject: pending !== null,
    projectFeedback: visible === pending ? pending : null,
    setPending,
  };
}
