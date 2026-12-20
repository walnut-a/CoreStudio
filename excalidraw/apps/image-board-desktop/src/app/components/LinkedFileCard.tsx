import {
  createContext,
  useContext,
  useEffect,
  useRef,
  useState,
  type ReactNode,
} from "react";
import type { DesktopBridgeApi } from "../../shared/desktopBridgeTypes";
import {
  linkedAsset,
  sourceName,
  type LinkedFile,
} from "../../shared/linkedDirectories";
import type { LinkedController } from "../useLinkedDirectories";
import { kindLabel, sourceStatus } from "../linkedBrowserModel";
import { copy } from "../copy";
import { projectErrorMessage } from "../currentProjectState";
import { audioIcon, fileIcon } from "./CoreStudioIcons";
import { ProjectFileCard } from "./ProjectFileCard";
import {
  registerCanvasCardController,
  unregisterCanvasCardController,
} from "./canvasFileCardRegistry";

export const LinkedSources = createContext<{
  bridge: DesktopBridgeApi;
  project: string | null;
  files: Map<string, LinkedFile>;
} | null>(null);

// Decode only visible entries. In particular, opening a folder is never a
// request to execute its HTML or read every full-size image.
export function SourcePreview({
  file,
  card = false,
}: {
  file: LinkedFile;
  card?: boolean;
}) {
  const runtime = useContext(LinkedSources);
  const bridge = runtime?.bridge,
    project = runtime?.project;
  const host = useRef<HTMLSpanElement>(null);
  const [value, setValue] = useState("");
  const [failure, setFailure] = useState(false);
  const { id, revision, status, pinned, kind } = file;
  useEffect(() => {
    const node = host.current,
      win = node?.ownerDocument.defaultView;
    if (!node || !win || !bridge?.linkedPreview || !project) return;
    let live = true;
    const get = () => {
      setFailure(false);
      void bridge.linkedPreview!(project, id).then(
        (content) => {
          if (live) setValue(content);
        },
        () => {
          if (live) setFailure(true);
        },
      );
    };
    const observer = win.IntersectionObserver
      ? new win.IntersectionObserver(
          (entries) => {
            if (entries.some((e) => e.isIntersecting)) {
              observer?.disconnect();
              get();
            }
          },
          { rootMargin: "240px" },
        )
      : null;
    if (observer) observer.observe(node);
    else get();
    const off =
      kind === "html"
        ? bridge.onHtmlPresentationEvent?.((event) => {
            if (event.type === "cover" && event.asset === linkedAsset(id))
              get();
          })
        : undefined;
    return () => {
      live = false;
      observer?.disconnect();
      off?.();
    };
  }, [project, bridge, id, revision, status, pinned, kind]);
  const text = kind === "text" || kind === "markdown";
  const missing =
    sourceStatus(status) || (failure ? copy.linked.refreshError : "");
  return (
    <span
      className="linked-preview"
      ref={host}
      data-kind={kind}
      data-card={card}
      data-missing={!!missing}
    >
      {value && text ? (
        <span className="linked-preview__text">{value}</span>
      ) : value && value.startsWith("data:image/") ? (
        <img alt={sourceName(file)} draggable={false} src={value} />
      ) : kind === "audio" ? (
        audioIcon
      ) : kind === "attachment" ? (
        fileIcon
      ) : (
        <span className="linked-preview__format">{kindLabel(kind)}</span>
      )}
      {missing && (
        <span className="linked-preview__notice">
          {missing}
          {value ? " · " + copy.linked.cached : ""}
        </span>
      )}
    </span>
  );
}

function StaticLinkedCard({
  id,
  file,
  onActivate,
}: {
  id: string;
  file: LinkedFile;
  onActivate: () => void;
}) {
  const host = useRef<HTMLDivElement>(null);
  const callback = useRef(onActivate);
  callback.current = onActivate;
  const name = sourceName(file),
    kind = file.status === "ready" ? file.kind : "attachment";
  useEffect(() => {
    const node = host.current;
    const activate = () => callback.current();
    const controller = {
      id,
      name,
      kind,
      running: false,
      interacting: false,
      fullscreen: false,
      enterInteractive: activate,
      exitInteractive: () => {},
    };
    node?.addEventListener("corestudio-file-activate", activate);
    registerCanvasCardController(id, controller);
    return () => {
      node?.removeEventListener("corestudio-file-activate", activate);
      unregisterCanvasCardController(id, controller);
    };
  }, [id, name, kind]);
  return (
    <div
      className="linked-card"
      ref={host}
      data-file-card-id={id}
      onDoubleClick={onActivate}
    >
      <SourcePreview file={file} card />
    </div>
  );
}

export function LinkedFileCard({
  id,
  sourceId,
  onPreview,
  onInspect,
  renderHtml,
}: {
  id: string;
  sourceId: string;
  onPreview: () => void;
  onInspect: () => void;
  renderHtml: (asset: string, name: string) => ReactNode;
}) {
  const runtime = useContext(LinkedSources);
  const file = runtime?.files.get(sourceId);
  const bridge = runtime?.bridge,
    project = runtime?.project;
  useEffect(() => {
    if (
      !project ||
      !bridge?.linkedPreview ||
      !file?.pinned ||
      file.status !== "ready" ||
      file.kind === "image" ||
      file.kind === "attachment" ||
      file.kind === "audio"
    )
      return;
    const cache = () =>
      void bridge.linkedPreview!(project, sourceId).catch(() => {});
    cache();
    if (file.kind === "html")
      return bridge.onHtmlPresentationEvent?.((event) => {
        if (event.type === "cover" && event.asset === linkedAsset(sourceId))
          cache();
      });
  }, [
    project,
    bridge,
    sourceId,
    file?.pinned,
    file?.status,
    file?.revision,
    file?.kind,
  ]);
  if (!runtime?.project)
    return <div className="linked-card">{copy.linked.sourceOnly}</div>;
  if (!file)
    return <div className="linked-card">{copy.linked.sourceUnbound}</div>;
  if (file.status !== "ready" || file.kind === "image")
    return (
      <StaticLinkedCard
        key={sourceId}
        id={id}
        file={file}
        onActivate={file.status === "ready" ? onPreview : onInspect}
      />
    );
  const name = sourceName(file),
    asset = linkedAsset(file.id);
  if (file.kind === "html") return renderHtml(asset, name);
  return (
    <ProjectFileCard
      key={file.id + file.revision}
      id={id}
      project={runtime.project}
      asset={asset}
      name={name}
      size={file.size}
      bridge={runtime.bridge}
      editable={false}
      externalHud
      onPreview={onPreview}
      onSaveInline={() => {}}
      onSave={() => {}}
    />
  );
}

export function LinkedInspector({ linked }: { linked: LinkedController }) {
  const {
    bridge,
    project,
    selectedFile: file,
    selection,
    roots,
    command,
    notify,
    busy,
  } = linked;
  const root = file && roots.get(file.rootId);
  const single = file && selection.length === 1;
  const labels = copy.linked;
  const access = async (action: "open" | "reveal") => {
    if (!project || !file) return;
    try {
      await bridge.accessDocument?.(project, linkedAsset(file.id), action);
    } catch (error) {
      notify(projectErrorMessage(error, labels.refreshError));
    }
  };
  const path = single
    ? (root?.path ?? root?.name ?? "") + "/" + file.relative
    : "";
  return (
    <div className="linked-inspector presentation-inspector__controls">
      {single && (
        <>
          <small>{sourceStatus(file.status) || labels.readOnly}</small>
          <div
            className="linked-inspector__path"
            title={path}
            aria-label={labels.path}
          >
            {path}
          </div>
        </>
      )}
      <div className="file-inspector__actions">
        <button
          type="button"
          className="file-inspector__action--primary"
          disabled={busy}
          onClick={() => void linked.collect(false)}
        >
          {busy ? labels.busy : labels.copy}
        </button>
        {single && file.status === "ready" && (
          <>
            <button type="button" onClick={() => void access("reveal")}>
              {labels.reveal}
            </button>
            <button type="button" onClick={() => void access("open")}>
              {labels.open}
            </button>
          </>
        )}
        {selection.length === 1 && (
          <button type="button" onClick={() => void linked.relink()}>
            {labels.relink}
          </button>
        )}
        {single && root && !root.singleFile && (
          <button
            type="button"
            onClick={() => void command({ type: "relocate", rootId: root.id })}
          >
            {labels.relocate}
          </button>
        )}
      </div>
    </div>
  );
}
