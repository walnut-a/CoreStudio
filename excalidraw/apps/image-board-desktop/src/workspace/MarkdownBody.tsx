import React, { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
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
  documentBundle?: string;
}

export function MarkdownBody({ className = "", inline, plainText, client, projectId, asset, documentBundle }: MarkdownProps) {
  const article = useRef<HTMLElement>(null);
  const [file, setFile] = useState<{ projectId: string; id: string; text: string }>();
  useEffect(() => {
    if (!asset || !client || !projectId) return;
    const controller = new AbortController();
    void client.fetchDocumentText(projectId, asset, controller.signal).then(
      (text) => { if (!controller.signal.aborted) setFile({ projectId, id: asset, text }); },
      () => {
        if (!controller.signal.aborted) setFile({ projectId, id: asset, text: copy.assetLibrary.failedFile });
      },
    );
    return () => controller.abort();
  }, [client, projectId, asset]);

  const text = asset ? (file?.id === asset && file.projectId === projectId ? file.text : copy.assetLibrary.reading) : inline ?? "";
  const html = useMemo(() => plainText ? "" : renderSafeMarkdown(text), [text, plainText]);
  const imageSource = documentBundle ?? (asset && !asset.startsWith("files/") ? asset : undefined);
  useLayoutEffect(() => {
    if (plainText || !imageSource || !projectId || !client || !article.current) return;
    // Keep relative URLs inert until the kernel checks the document's live grant.
    const template = document.createElement("template");
    template.innerHTML = html;
    const images = new Map<string, HTMLImageElement[]>();
    for (const img of template.content.querySelectorAll<HTMLImageElement>("img[src]")) {
      const src = img.getAttribute("src")!.trim();
      if (/^(?:[a-z][a-z\d+.-]*:|\/\/)/i.test(src)) continue;
      img.removeAttribute("src");
      img.removeAttribute("srcset");
      if (!src || src.length > 1024 || src.startsWith("/") || src === "." || src === "..") continue;
      const group = images.get(src);
      if (group) group.push(img);
      else if (images.size < 256) images.set(src, [img]);
    }
    article.current.replaceChildren(template.content);
    const abort = new AbortController();
    const urls: string[] = [];
    const queue = images.entries();
    const load = async () => {
      for (const [src, group] of queue) {
        if (abort.signal.aborted) return;
        try {
          const blob = await client.fetchDocumentImage(projectId, imageSource, src, abort.signal, !!documentBundle);
          if (abort.signal.aborted) return;
          const url = URL.createObjectURL(blob);
          urls.push(url);
          for (const img of group) img.src = url;
        } catch { /* Missing or excluded: keep the original alt text. */ }
      }
    };
    for (let i = 0; i < Math.min(4, images.size); i++) void load();
    return () => {
      abort.abort();
      for (const url of urls) URL.revokeObjectURL(url);
    };
  }, [client, projectId, imageSource, documentBundle, html, plainText]);
  if (plainText) {
    return <article className={`v2-markdown-body ${className}`} style={{ whiteSpace: "pre-wrap", overflowWrap: "anywhere" }}>{text}</article>;
  }
  return <article ref={article} className={`v2-markdown-body ${className}`}
    dangerouslySetInnerHTML={imageSource ? undefined : { __html: html }} />;
}
