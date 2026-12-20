import { useEffect, useState, type ReactNode } from "react";
import type {
  DirectoryRules,
  LinkedDirectoryAction,
  LinkedRoot,
} from "../../shared/linkedDirectories";
import { copy } from "../copy";
import { sourceStatus } from "../linkedBrowserModel";
import {
  useLinkedFolderDrop,
  type LinkedController,
} from "../useLinkedDirectories";
import { useApplicationSettingsLeave } from "./ApplicationSettingsDialog";
import {
  browseNextIcon,
  browsePreviousIcon,
  projectFolderIcon,
} from "./CoreStudioIcons";
import { DesktopButton } from "./DesktopButton";
import "./LinkedDirectorySettings.css";

type SettingsProps = {
  linked: LinkedController;
  projectName: string;
  initialRootId?: string;
  onDirtyChange: (dirty: boolean) => void;
};

export function LinkedDirectorySettings({
  linked,
  projectName,
  initialRootId,
  onDirtyChange,
}: SettingsProps) {
  const labels = copy.linked;
  const [selected, setSelected] = useState(initialRootId);
  const [pending, setPending] = useState(false);
  const [message, setMessage] = useState("");
  const roots = linked.snapshot.roots.filter((root) => root.linked);
  const root = roots.find((item) => item.id === selected);
  const busy = pending || linked.busy;
  const navigate = (id?: string) => {
    setMessage("");
    setSelected(id);
  };
  const run = async (action: LinkedDirectoryAction, folders?: File[]) => {
    if (busy) return false;
    setMessage("");
    setPending(true);
    try {
      if (folders) {
        for (const folder of folders) {
          await linked.command(action, folder, setMessage);
        }
        if (folders.length > 1) linked.changeView({ scope: "all" });
        return true;
      }
      const result = await linked.command(action, undefined, setMessage);
      if (result && action.type === "rescan") setMessage(labels.scanned);
      return !!result;
    } finally {
      setPending(false);
    }
  };
  const drop = useLinkedFolderDrop(async (folders) => {
    await run({ type: "link" }, folders);
  });
  const updates = (
    <div className="directory-settings__actions">
      <DesktopButton
        size="small"
        disabled={busy}
        onClick={() => void run({ type: "rescan", rootId: root?.id })}
      >
        {root ? labels.rescan : labels.rescanAll}
      </DesktopButton>
      <DesktopButton
        size="small"
        disabled={
          busy ||
          !(root ? linked.counts.byRoot.get(root.id) : linked.counts.total)
        }
        onClick={() =>
          void run({
            type: "read",
            ids: root
              ? linked.snapshot.files
                  .filter(
                    (file) =>
                      file.rootId === root.id && file.listed && file.change,
                  )
                  .map((file) => file.id)
              : undefined,
          })
        }
      >
        {labels.markAll}
      </DesktopButton>
    </div>
  );
  return (
    <section className="settings-page directory-settings">
      {root ? (
        <DirectoryEditor
          key={root.id}
          root={root}
          busy={busy}
          run={run}
          updates={updates}
          onBack={() => navigate()}
          onDirtyChange={onDirtyChange}
        />
      ) : (
        <>
          <header className="settings-page__header">
            <div>
              <h3>{labels.settings}</h3>
              <p>{labels.scope(projectName)}</p>
            </div>
            <DesktopButton
              size="small"
              variant="primary"
              disabled={busy}
              onClick={() => void run({ type: "link" })}
            >
              {labels.addDirectory}
            </DesktopButton>
          </header>
          <div className="settings-sources-section" {...drop}>
            {!!roots.length && (
              <div className="settings-service-list">
                {roots.map((item) => (
                  <button
                    type="button"
                    key={item.id}
                    className="settings-service-row"
                    disabled={busy}
                    onClick={() => navigate(item.id)}
                  >
                    <span>
                      <strong>{item.name}</strong>
                      <small title={item.path}>
                        {item.path ?? labels.sourceUnbound}
                      </small>
                    </span>
                    <span className="settings-service-row__meta">
                      {sourceStatus(item.status) ||
                        (item.paused ? labels.paused : labels.watching)}
                      {browseNextIcon}
                    </span>
                  </button>
                ))}
              </div>
            )}
            <div className="directory-settings__drop">
              {projectFolderIcon}
              {labels.dropFolders}
            </div>
          </div>
        </>
      )}
      {!root && !!roots.length && updates}
      {!root && !!linked.placements.size && (
        <div className="settings-list-header directory-settings__collect">
          <p>{labels.collectHint}</p>
          <DesktopButton
            size="small"
            disabled={busy}
            onClick={() => {
              setMessage("");
              void linked.collect(true, setMessage);
            }}
          >
            {labels.collect}
          </DesktopButton>
        </div>
      )}
      {(busy || message) && <p role="status">{busy ? labels.busy : message}</p>}
    </section>
  );
}

const patternExamples = {
  includeTypes: "png, jpg, html",
  excludeTypes: "tmp, log",
  includePaths: "exports/**",
  excludePaths: "**/drafts/**",
};
const patterns = Object.keys(
  patternExamples,
) as (keyof typeof patternExamples)[];
const toggles = ["recursive", "all"] as const;

function DirectoryEditor({
  root,
  busy,
  run,
  updates,
  onBack,
  onDirtyChange,
}: {
  root: LinkedRoot;
  busy: boolean;
  run: (action: LinkedDirectoryAction) => Promise<boolean>;
  updates: ReactNode;
  onBack: () => void;
  onDirtyChange: SettingsProps["onDirtyChange"];
}) {
  const labels = copy.linked;
  const requestLeave = useApplicationSettingsLeave();
  const [name, setName] = useState(root.name);
  const [rules, setRules] = useState<DirectoryRules>(root.rules);
  const [confirm, setConfirm] = useState(false);
  const editingDisabled = busy || confirm;
  const rulesChanged = [...patterns, ...toggles].some(
    (key) => rules[key] !== root.rules[key],
  );
  const dirty = name !== root.name || rulesChanged;
  useEffect(() => onDirtyChange(dirty), [dirty, onDirtyChange]);
  useEffect(() => () => onDirtyChange(false), [onDirtyChange]);

  return (
    <>
      <button
        type="button"
        className="settings-page__back"
        disabled={busy}
        onClick={() => requestLeave(onBack)}
      >
        {browsePreviousIcon}
        {labels.folderList}
      </button>
      <header className="settings-page__header">
        <div>
          <h3>{root.name}</h3>
          <p className="directory-settings__path">
            {root.path ?? labels.sourceUnbound}
          </p>
        </div>
        <DesktopButton
          size="small"
          disabled={editingDisabled}
          onClick={() =>
            void run({
              type: "configure",
              rootId: root.id,
              options: { paused: !root.paused },
            })
          }
        >
          {root.paused ? labels.resume : labels.pause}
        </DesktopButton>
      </header>
      <form
        className="settings-form-card"
        onSubmit={async (event) => {
          event.preventDefault();
          if (editingDisabled || !name.trim() || !dirty) return;
          if (
            await run({
              type: "configure",
              rootId: root.id,
              options: {
                name: name.trim(),
                ...(rulesChanged ? { rules } : {}),
              },
            })
          )
            onBack();
        }}
      >
        <label>
          {labels.sourceTitle}
          <input
            maxLength={120}
            required
            value={name}
            disabled={editingDisabled}
            onChange={(e) => setName(e.target.value)}
          />
        </label>
        <div className="directory-settings__actions">
          {toggles.map((key) => (
            <label key={key} className="settings-capability-option">
              <input
                type="checkbox"
                checked={rules[key]}
                disabled={editingDisabled}
                onChange={(e) =>
                  setRules({ ...rules, [key]: e.target.checked })
                }
              />
              {key === "all" ? labels.showAll : labels.recursive}
            </label>
          ))}
        </div>
        <div className="directory-settings__patterns">
          {patterns.map((key) => (
            <label key={key}>
              {labels[key]}
              <input
                value={rules[key]}
                disabled={editingDisabled}
                placeholder={patternExamples[key]}
                onChange={(e) => setRules({ ...rules, [key]: e.target.value })}
              />
            </label>
          ))}
        </div>
        <div className="settings-form-card__actions settings-form-card__actions--spread">
          <span>{labels.rulesHint}</span>
          <DesktopButton
            type="submit"
            variant="primary"
            size="small"
            disabled={editingDisabled || !dirty || !name.trim()}
          >
            {labels.save}
          </DesktopButton>
        </div>
      </form>
      <div className="directory-settings__actions directory-settings__footer">
        {confirm ? (
          <>
            <span>{labels.removeHint}</span>
            <DesktopButton
              size="small"
              disabled={busy}
              onClick={() => setConfirm(false)}
            >
              {labels.cancel}
            </DesktopButton>
            <DesktopButton
              size="small"
              disabled={busy}
              className="directory-settings__remove"
              onClick={async () => {
                if (await run({ type: "unlink", rootId: root.id })) onBack();
              }}
            >
              {labels.confirmRemove}
            </DesktopButton>
          </>
        ) : (
          <>
            {updates}
            <DesktopButton
              size="small"
              disabled={busy}
              onClick={() => void run({ type: "relocate", rootId: root.id })}
            >
              {labels.relocate}
            </DesktopButton>
            <DesktopButton
              size="small"
              disabled={busy}
              className="directory-settings__remove"
              onClick={() =>
                requestLeave(() => {
                  setName(root.name);
                  setRules(root.rules);
                  setConfirm(true);
                })
              }
            >
              {labels.remove}
            </DesktopButton>
          </>
        )}
      </div>
    </>
  );
}
