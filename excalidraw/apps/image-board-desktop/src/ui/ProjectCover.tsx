import React, { createContext, useEffect, useLayoutEffect, useState } from "react";
import type { Cover } from "./projectCoverCache";

export const loadProjectCovers = () => import("./projectCoverCache");
type Project = { projectPath?: string; projectId: string; workspacePath?: string; workspaceId?: string };
export const ProjectCoverContext = createContext<string | undefined>(undefined);
export const coverKey = (path: string, id: string) => JSON.stringify([path, id]);
export const projectCoverKey = (project: Project) =>
  project.projectPath ? coverKey(project.workspacePath ?? project.projectPath, project.workspaceId ?? project.projectId) : undefined;

function useCover(cacheKey: string | undefined) {
  const [current, setCurrent] = useState<{ key: string; record?: Cover }>();
  useEffect(() => {
    if (!cacheKey) return;
    let disposed = false;
    let stop: (() => void) | undefined;
    void loadProjectCovers().then(({ watchCover }) => {
      if (!disposed) stop = watchCover(cacheKey, record => setCurrent({ key: cacheKey, record }));
    }).catch(() => {});
    return () => { disposed = true; stop?.(); };
  }, [cacheKey]);
  return current && current.key === cacheKey ? current.record : undefined;
}

export function usePinnedCover(cacheKey: string | undefined) {
  const record = useCover(cacheKey);
  return record?.pinned ? record.signature : undefined;
}

export function ProjectCover({ cacheKey, fallback, compact }: { cacheKey: string; fallback: React.ReactNode; compact?: boolean }) {
  const cover = useCover(cacheKey);
  const [url, setUrl] = useState<string>();
  useLayoutEffect(() => {
    if (!cover) { setUrl(undefined); return; }
    const url = URL.createObjectURL(cover.blob);
    setUrl(url);
    return () => URL.revokeObjectURL(url);
  }, [cover]);
  if (!cover || !url) return <>{fallback}</>;
  return (
    <span className={compact ? "project-nav__cover" : "welcome-project-cover"}
      data-pinned={cover.pinned || undefined} aria-hidden="true">
      <img src={url} loading={compact ? "eager" : "lazy"} alt="" draggable={false} />
    </span>
  );
}
