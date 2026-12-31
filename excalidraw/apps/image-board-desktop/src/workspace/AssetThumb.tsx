import React, { useLayoutEffect, useRef } from "react";
import { HtmlFileMark } from "./HtmlFileMark";
import { fileIcon, toolImageIcon } from "../ui/CoreStudioIcons";
import type { KernelHttpClient } from "../client/kernelClient";

// Small bounded LRU of Object URLs for drawer thumbnails so scrolling 400+ items is instant.
const MAX_THUMB_CACHE = 400;
const thumbUrlCache = new Map<string, string>();
const inflightThumbs = new Map<string, Promise<string | null>>();

function cachePut(key: string, url: string) {
  if (thumbUrlCache.has(key)) {
    thumbUrlCache.delete(key);
  }
  thumbUrlCache.set(key, url);
  while (thumbUrlCache.size > MAX_THUMB_CACHE) {
    const oldestKey = thumbUrlCache.keys().next().value;
    if (!oldestKey) break;
    const oldUrl = thumbUrlCache.get(oldestKey);
    thumbUrlCache.delete(oldestKey);
    if (oldUrl) URL.revokeObjectURL(oldUrl);
  }
}

export interface AssetThumbProps {
  client: KernelHttpClient;
  projectId: string;
  fileId: string;
  source: "canvas" | "linked";
  revision?: string;
  alt: string;
}

type Thumbnail = Omit<AssetThumbProps, "alt">;
const thumbnailKey = ({ source, projectId, fileId, revision = "" }: Thumbnail) =>
  `${source}:${projectId}:${fileId}:${revision}`;

// The material list and composer share the same URL lifetime and in-flight request.
export function loadThumbnail(input: Thumbnail): Promise<string | null> {
  const key = thumbnailKey(input);
  const cached = thumbUrlCache.get(key);
  if (cached) {
    cachePut(key, cached);
    return Promise.resolve(cached);
  }
  const inflight = inflightThumbs.get(key);
  if (inflight) return inflight;
  const { source, client, projectId, fileId } = input;
  const request = source === "canvas"
    ? client.fetchAssetBlob(projectId, fileId, "thumb").then(result => result.blob)
    : client.fetchLinkedImage(projectId, fileId, true);
  const promise = request.then(blob => {
    const url = URL.createObjectURL(blob);
    cachePut(key, url);
    return url;
  }).catch(() => null).finally(() => inflightThumbs.delete(key));
  inflightThumbs.set(key, promise);
  return promise;
}

export const AssetThumb: React.FC<AssetThumbProps> = ({
  client,
  projectId,
  fileId,
  source,
  revision = "",
  alt,
}) => {
  const hostRef = useRef<HTMLDivElement>(null);
  const identity = JSON.stringify([source, projectId, fileId]);
  useLayoutEffect(() => {
    const host = hostRef.current!;
    const input = { client, source, projectId, fileId, revision };
    const doc = host.ownerDocument;
    let cancelled = false;
    async function display() {
      const url = await loadThumbnail(input);
      if (cancelled) return;
      if (url) {
        // Insert the decoded node itself. A second lazy <img> could miss the next paint.
        const image = doc.createElement("img");
        image.src = url;
        let decoded = true;
        try {
          await image.decode?.();
        } catch {
          decoded = image.naturalWidth > 0;
        }
        if (cancelled) return;
        if (decoded) {
          image.alt = host.dataset.alt ?? "";
          host.replaceChildren(image);
          return;
        }
      }
      if (!host.firstChild) {
        const failed = doc.createElement("span");
        failed.className = "v2-thumb__placeholder";
        host.replaceChildren(failed);
      }
    }

    // Lists already virtualize or paginate. An observer clipped by their scroll
    // container would wait until the preloaded rows were actually on screen.
    void display();
    return () => { cancelled = true; };
  }, [client, fileId, revision, projectId, source]);

  useLayoutEffect(() => {
    const image = hostRef.current?.querySelector("img");
    if (image) image.alt = alt;
  }, [alt]);

  return <div key={identity} ref={hostRef} className="v2-thumb" data-alt={alt} />;
};

export function FileThumb({ kind, fileKey, title }: {
  kind: string;
  fileKey: string;
  title?: string;
}) {
  if (kind === "html") return <HtmlFileMark fileKey={fileKey} title={title} />;
  const isDocument = kind === "text" || kind === "markdown";
  return (
    <div className={`v2-thumb v2-thumb--kind v2-thumb--${kind}`}>
      <span>{isDocument ? fileIcon : kind === "image" ? toolImageIcon : kind.toUpperCase()}</span>
      {title && <small>{title}</small>}
    </div>
  );
}
