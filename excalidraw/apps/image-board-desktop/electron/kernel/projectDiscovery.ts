import path from "node:path";

export interface AgentAvailableProject {
  projectId: string | null;
  name: string;
  projectPath: string;
  stableBoardId?: string;
  open: boolean;
  active: boolean;
  lastOpenedAt?: string;
}

export interface ProjectBindingQuery {
  project?: string;
  projectPath?: string;
  projectId?: string;
  stableBoardId?: string;
}

export function resolveProjectBindingTarget(
  input: ProjectBindingQuery,
  candidates: readonly AgentAvailableProject[],
): { projectPath: string } {
  const explicitPath =
    typeof input.projectPath === "string" && input.projectPath.trim()
      ? input.projectPath.trim()
      : typeof input.project === "string" &&
        path.isAbsolute(input.project.trim())
      ? input.project.trim()
      : null;

  if (explicitPath) {
    return { projectPath: path.resolve(explicitPath) };
  }

  const query =
    typeof input.project === "string" && input.project.trim()
      ? input.project.trim()
      : null;
  const projectId =
    typeof input.projectId === "string" && input.projectId.trim()
      ? input.projectId.trim()
      : null;
  const stableBoardId =
    typeof input.stableBoardId === "string" && input.stableBoardId.trim()
      ? input.stableBoardId.trim()
      : null;

  if (projectId || stableBoardId || query) {
    const exact = candidates.filter((item) => {
      if (projectId && item.projectId === projectId) return true;
      if (stableBoardId && item.stableBoardId === stableBoardId) return true;
      if (!query) return false;
      const lower = query.toLowerCase();
      return (
        item.projectPath === query ||
        item.projectId === query ||
        item.stableBoardId === query ||
        item.name.toLowerCase() === lower
      );
    });
    if (exact.length === 1) {
      return { projectPath: exact[0].projectPath };
    }
    if (exact.length > 1) {
      throw Object.assign(
        new Error("找到多个同名项目，请指定具体项目路径或 projectId。"),
        { code: "BAD_REQUEST", details: { candidates: exact } },
      );
    }
    if (query) {
      const lower = query.toLowerCase();
      const partial = candidates.filter((item) =>
        item.name.toLowerCase().includes(lower),
      );
      if (partial.length === 1) {
        return { projectPath: partial[0].projectPath };
      }
      if (partial.length > 1) {
        throw Object.assign(
          new Error(
            `有多个项目名称匹配「${query}」，请让用户选择其中一个项目。`,
          ),
          { code: "BAD_REQUEST", details: { candidates: partial } },
        );
      }
    }
    throw Object.assign(
      new Error("未找到匹配的项目，请传入项目路径或先从可用项目列表中选择。"),
      { code: "PROJECT_REQUIRED", details: { candidates } },
    );
  }

  // Zero-argument bind: safe only when there is a single unambiguous target.
  const openProjects = candidates.filter((item) => item.open);
  if (openProjects.length === 1) {
    return { projectPath: openProjects[0].projectPath };
  }
  if (openProjects.length === 0 && candidates.length === 1) {
    return { projectPath: candidates[0].projectPath };
  }
  if (candidates.length === 0) {
    throw Object.assign(
      new Error("当前没有可用的 CoreStudio 项目，请先创建或提供项目目录路径。"),
      { code: "PROJECT_REQUIRED", details: { candidates: [] } },
    );
  }
  throw Object.assign(
    new Error(
      openProjects.length > 1
        ? `当前同时打开了 ${openProjects.length} 个项目，请指定要绑定的项目名称或路径。`
        : "当前有多个历史项目且均未打开，请指定要绑定的项目名称或路径。",
    ),
    { code: "PROJECT_REQUIRED", details: { candidates } },
  );
}
