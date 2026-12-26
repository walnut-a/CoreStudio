import { useState, type DragEvent } from "react";
import { closeIcon, projectFolderIcon } from "./CoreStudioIcons";
import { copy } from "./copy";
import "./DirectoryLink.css";

export type LinkDirectories = (paths?: string[]) => Promise<string[]>;
export const directoryMessage = (error: unknown) =>
  error instanceof Error ? error.message : copy.assetLibrary.failedFolder;

// Resolve native files during the drop event, before Chromium clears the drag data.
export function directoryDrop(link: LinkDirectories, report: (text: string) => void) {
  return {
    onDragOver(event: DragEvent<HTMLElement>) {
      if (!event.dataTransfer.types.includes("Files")) return;
      event.preventDefault();
      event.stopPropagation();
      event.dataTransfer.dropEffect = "copy";
      event.currentTarget.dataset.linkDrop = copy.linked.dropToLink;
    },
    onDragLeave(event: DragEvent<HTMLElement>) {
      const node = event.currentTarget;
      const win = node.ownerDocument.defaultView;
      if (win && event.relatedTarget instanceof win.Node && node.contains(event.relatedTarget)) return;
      delete node.dataset.linkDrop;
    },
    onDrop(event: DragEvent<HTMLElement>) {
      const node = event.currentTarget;
      delete node.dataset.linkDrop;
      if (!event.dataTransfer.types.includes("Files")) return;
      event.preventDefault();
      event.stopPropagation();
      const host = node.ownerDocument.defaultView?.corestudioHost;
      const paths = new Set<string>();
      for (const item of Array.from(event.dataTransfer.items)) {
        if (item.kind !== "file" || !item.webkitGetAsEntry?.()?.isDirectory) continue;
        const file = item.getAsFile();
        if (!file) continue;
        try {
          const path = host?.getPathForFile(file);
          if (path) paths.add(path);
        } catch (error) {
          report(directoryMessage(error));
          return;
        }
      }
      if (!paths.size) return report(copy.linked.dropFolders);
      void link([...paths]).catch(error => report(directoryMessage(error)));
    },
  };
}

export function DirectoryPathForm({ link, close, initialPath = "" }: { initialPath?: string; link: LinkDirectories; close: () => void }) {
  const [text, setText] = useState(initialPath);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const path = text.trim().replace(/^(["'])(.*)\1$/, "$2");
  return (
    <form className="directory-path" onKeyDown={event => {
      event.stopPropagation();
      if (event.nativeEvent.isComposing) return;
      if (event.key === "Escape") { event.preventDefault(); close(); }
    }} onSubmit={async event => {
      event.preventDefault();
      if (!path || busy) return;
      setBusy(true);
      setError("");
      try {
        await link([path]);
        close();
      } catch (err) {
        setError(directoryMessage(err));
      } finally {
        setBusy(false);
      }
    }}>
      <div className="directory-path__row">
        {projectFolderIcon}
        <input autoFocus title={initialPath ? text : undefined} aria-label={copy.linked.folderPath} placeholder={copy.linked.pastePath}
          spellCheck={false} autoComplete="off" value={text} readOnly={busy}
          onChange={e => { setText(e.currentTarget.value); setError(""); }} />
        <button type="submit" disabled={!path || busy}>{copy.linked.add}</button>
        <button type="button" aria-label={copy.linked.cancel} onClick={close}>{closeIcon}</button>
      </div>
      {error && <div role="alert">{error}</div>}
    </form>
  );
}
