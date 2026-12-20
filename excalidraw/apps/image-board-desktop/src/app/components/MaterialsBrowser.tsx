import { useMemo, useState, type ComponentProps } from "react";
import type { SourceKind } from "../../shared/linkedDirectories";
import { copy } from "../copy";
import { kindLabel, type DirectoryView } from "../linkedBrowserModel";
import {
  initialAssetView,
  projectAssetFilters,
  imageSourceFilters,
  type AssetView,
} from "../projectAssetList";
import {
  useLinkedFolderDrop,
  type LinkedController,
} from "../useLinkedDirectories";
import type { GridPane } from "../workspace";

import { MaterialsHeader, type MaterialSource } from "./MaterialsHeader";
import { LinkedDirectoryBrowser } from "./LinkedDirectoryBrowser";
import { ProjectGallery } from "./ProjectGallery";
import { WorkspacePanel, useWorkspace } from "./Workspace";
import {
  checkIcon,
  toolImageIcon,
  playIcon,
  toolTextIcon,
  fileIcon,
  gridViewIcon,
} from "./CoreStudioIcons";

type Props = Omit<
  ComponentProps<typeof ProjectGallery>,
  "list" | "view" | "clearFilters"
> & {
  pane: GridPane;
  linked: LinkedController;
  onManage: (id?: string) => void;
};
export function MaterialsBrowser({
  pane,
  linked,
  onManage,
  ...project
}: Props) {
  const workspace = useWorkspace()!;
  const [local, setLocal] = useState(true);
  const [assets, setAssets] = useState(initialAssetView);
  const { snapshot, view, changeView } = linked;
  const list = !pane.gallery;
  const labels = copy.linked;
  const roots = snapshot.roots.filter((root) => root.linked);
  const current = local
    ? undefined
    : roots.find((root) => root.id === view.scope);
  const directories = !!linked.bridge.linkedDirectories;
  const sources: MaterialSource[] = [
    { id: "project", label: copy.workspace.project },
  ];
  if (directories)
    sources.push(
      { id: "all", label: labels.all },
      { id: "recent", label: labels.recent },
      ...roots.map((r) => ({
        id: r.id,
        label: r.name + (r.paused ? " · " + labels.paused : ""),
        path: r.path,
      })),
    );
  const kinds = useMemo(
    () =>
      Array.from(
        new Set(
          snapshot.files.filter((file) => file.listed).map((file) => file.kind),
        ),
      ).sort(),
    [snapshot.files],
  );
  const drop = useLinkedFolderDrop(async (folders) => {
    let count = 0;
    for (const folder of folders) {
      if (await linked.command({ type: "link" }, folder)) count++;
    }
    if (count > 1) changeView({ scope: "all", relative: "" });
    if (count) setLocal(false);
  });
  const query = local ? assets.query : view.query;
  const setAsset = (patch: Partial<AssetView>) =>
    setAssets((value) => ({ ...value, ...patch }));
  const filters = (dismiss: () => void) =>
    local ? (
      <>
        {projectAssetFilters.map(([value, label]) => (
          <button
            type="button"
            key={value}
            aria-pressed={assets.filter === value}
            onClick={() => {
              setAsset({ filter: value, imageSource: "all" });
              if (value !== "image") dismiss();
            }}
          >
            {value === "image" || value === "svg"
              ? toolImageIcon
              : value === "html"
              ? playIcon
              : value === "markdown"
              ? toolTextIcon
              : value === "all"
              ? gridViewIcon
              : fileIcon}
            <span>{label}</span>
            {assets.filter === value && checkIcon}
          </button>
        ))}
        {assets.filter === "image" && (
          <label>
            {copy.workbench.imageSource}
            <select
              value={assets.imageSource}
              onChange={(e) =>
                setAsset({
                  imageSource: e.currentTarget
                    .value as AssetView["imageSource"],
                })
              }
            >
              {imageSourceFilters.map(([value, label]) => (
                <option key={value} value={value}>
                  {label}
                </option>
              ))}
            </select>
          </label>
        )}
      </>
    ) : (
      <>
        <label>
          {labels.type}
          <select
            value={view.kind}
            onChange={(e) =>
              changeView({ kind: e.currentTarget.value as SourceKind | "" })
            }
          >
            <option value="">{labels.allTypes}</option>
            {kinds.map((kind) => (
              <option key={kind} value={kind}>
                {kindLabel(kind)}
              </option>
            ))}
          </select>
        </label>
        {view.scope !== "recent" && (
          <>
            <label>
              {labels.sort}
              <select
                value={view.sort}
                onChange={(e) =>
                  changeView({
                    sort: e.currentTarget.value as DirectoryView["sort"],
                  })
                }
              >
                {(["time", "name", "type"] as const).map((key) => (
                  <option key={key} value={key}>
                    {labels[key]}
                  </option>
                ))}
              </select>
            </label>
            <label>
              {labels.tree}
              <input
                type="checkbox"
                checked={!view.flat}
                onChange={(e) =>
                  changeView({ flat: !e.currentTarget.checked, relative: "" })
                }
              />
            </label>
          </>
        )}
      </>
    );
  return (
    <WorkspacePanel
      pane={pane}
      actions={
        <MaterialsHeader
          sources={sources}
          source={local ? "project" : view.scope}
          choose={(source) => {
            setLocal(source === "project");
            if (source !== "project" && source !== view.scope)
              changeView({ scope: source, relative: "", query: "", kind: "" });
          }}
          manage={directories ? () => onManage(current?.id) : undefined}
          query={query}
          search={(value) =>
            local ? setAsset({ query: value }) : changeView({ query: value })
          }
          filtered={
            local
              ? assets.filter !== "all"
              : !!view.kind || !view.flat || view.sort !== "time"
          }
          filters={filters}
          list={list}
          toggle={() => workspace.dispatch({ type: "toggleView" })}
        />
      }
    >
      <section className="linked-browser" {...(directories ? drop : {})}>
        {local ? (
          <ProjectGallery
            {...project}
            list={list}
            view={assets}
            clearFilters={() => setAssets(initialAssetView)}
          />
        ) : (
          <LinkedDirectoryBrowser
            linked={linked}
            onManage={onManage}
            list={list}
            renderGrid={project.renderGrid}
          />
        )}
      </section>
    </WorkspacePanel>
  );
}
