import React, { useEffect, useMemo, useState } from "react";
import type { KernelHttpClient } from "../client/kernelClient";
import { renderSafeMarkdown } from "./markdownRender";

interface MarkdownProps {
  className?: string;
  inline?: string;
  projectId?: string;
  client?: KernelHttpClient;
  asset?: string;
}

export function MarkdownBody({ className = "", inline, client, projectId, asset }: MarkdownProps) {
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
  const html = useMemo(() => renderSafeMarkdown(text), [text]);
  return <article className={`v2-markdown-body ${className}`} dangerouslySetInnerHTML={{ __html: html }} />;
}
