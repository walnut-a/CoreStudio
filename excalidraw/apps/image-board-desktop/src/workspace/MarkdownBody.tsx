import React, { useEffect, useMemo, useState } from "react";
import type { KernelHttpClient } from "../client/kernelClient";
import { renderSafeMarkdown } from "./markdownRender";
import { copy } from "../ui/copy";
import { LineIcon } from "../ui/CoreStudioIcons";

// A display preference only. Editing, export and persistence keep the original text.
export function useDocumentView(projectId: string, target?: { key: string; kind: string }) {
  const [override, setOverride] = useState<string>();
  const key = JSON.stringify([projectId, target?.key, target?.kind]);
  const plainText = (target?.kind === "text") !== (override === key);
  const label = plainText ? copy.workspace.showFormatted : copy.workspace.showSource;
  const toggle = target?.kind === "text" || target?.kind === "markdown" ? (
    <div className="file-view-group">
      <button type="button" className="image-browse-detail__pill-btn"
        title={label} aria-label={label} data-label={label}
        onClick={() => setOverride(current => current === key ? undefined : key)}>
        {plainText ? <LineIcon><path d="M4 5h16M4 10h10M4 15h16M4 20h12" /></LineIcon>
          : <LineIcon><path d="m7 7-5 5 5 5m10-10 5 5-5 5M14 4l-4 16" /></LineIcon>}
      </button>
    </div>
  ) : null;
  return { plainText, toggle, key };
}

interface MarkdownProps {
  className?: string;
  inline?: string;
  plainText?: boolean;
  projectId?: string;
  client?: KernelHttpClient;
  asset?: string;
}

export function MarkdownBody({ className = "", inline, plainText, client, projectId, asset }: MarkdownProps) {
  const [file, setFile] = useState<{ id: string; text: string }>();
  useEffect(() => {
    if (!asset || !client || !projectId) return;
    const controller = new AbortController();
    void client.fetchDocumentText(projectId, asset, controller.signal).then(
      (text) => setFile({ id: asset, text }),
      () => {
        if (!controller.signal.aborted) setFile({ id: asset, text: "无法读取文件，请检查文件或关联目录。" });
      },
    );
    return () => controller.abort();
  }, [client, projectId, asset]);

  const text = asset ? (file?.id === asset ? file.text : "读取中…") : inline ?? "";
  const html = useMemo(() => plainText ? "" : renderSafeMarkdown(text), [text, plainText]);
  if (plainText) {
    return <article className={`v2-markdown-body ${className}`} style={{ whiteSpace: "pre-wrap", overflowWrap: "anywhere" }}>{text}</article>;
  }
  return <article className={`v2-markdown-body ${className}`} dangerouslySetInnerHTML={{ __html: html }} />;
}
