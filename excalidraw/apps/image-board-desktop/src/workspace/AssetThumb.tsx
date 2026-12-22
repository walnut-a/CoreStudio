import React, { useEffect, useRef, useState } from "react";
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

export const AssetThumb: React.FC<AssetThumbProps> = ({
  client,
  projectId,
  fileId,
  source,
  revision = "",
  alt,
}) => {
  const key = `${source}:${projectId}:${fileId}:${revision}`;
  const [url, setUrl] = useState<string | null>(() => thumbUrlCache.get(key) ?? null);
  const hostRef = useRef<HTMLDivElement | null>(null);
  const [visible, setVisible] = useState(() => thumbUrlCache.has(key));

  useEffect(() => {
    const cached = thumbUrlCache.get(key);
    if (cached) {
      setUrl(cached);
      setVisible(true);
      return;
    }
    const node = hostRef.current;
    if (!node || typeof IntersectionObserver === "undefined") {
      setVisible(true);
      return;
    }
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((e) => e.isIntersecting)) {
          setVisible(true);
          observer.disconnect();
        }
      },
      { rootMargin: "180px" },
    );
    observer.observe(node);
    return () => observer.disconnect();
  }, [key]);

  useEffect(() => {
    if (!visible) return;
    const cached = thumbUrlCache.get(key);
    if (cached) {
      setUrl(cached);
      return;
    }
    let cancelled = false;
    let promise = inflightThumbs.get(key);
    if (!promise) {
      promise = (async () => {
        try {
          if (source === "canvas") {
            const { blob } = await client.fetchAssetBlob(projectId, fileId, "thumb");
            const objUrl = URL.createObjectURL(blob);
            cachePut(key, objUrl);
            return objUrl;
          }
          const res = await fetch(client.linkedFileRawUrl(projectId, fileId));
          if (!res.ok) return null;
          const blob = await res.blob();
          const objUrl = URL.createObjectURL(blob);
          cachePut(key, objUrl);
          return objUrl;
        } catch {
          return null;
        } finally {
          inflightThumbs.delete(key);
        }
      })();
      inflightThumbs.set(key, promise);
    }
    void promise.then((resolved) => {
      if (!cancelled && resolved) setUrl(resolved);
    });
    return () => {
      cancelled = true;
    };
  }, [client, fileId, key, projectId, source, visible]);

  return (
    <div ref={hostRef} className="v2-thumb">
      {url ? (
        <img src={url} alt={alt} loading="lazy" decoding="async" />
      ) : (
        <span className="v2-thumb__placeholder" />
      )}
    </div>
  );
};
