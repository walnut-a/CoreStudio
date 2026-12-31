import { useLayoutEffect, useRef, useState } from "react";
import type { KernelHttpClient } from "../client/kernelClient";
import type { GalleryImage } from "../../kernel/gallery";

export interface GalleryFrame {
  key: string;
  thumbnail?: string;
  original?: HTMLImageElement;
}

// Decode on the actual node we will display. Only the latest request can commit
// the next image, its inspector and its position in the sequence.
export function useGalleryImage(client: KernelHttpClient, projectId: string) {
  const [view, setView] = useState<GalleryFrame>();
  const [failure, setFailure] = useState<GalleryImage>();
  const pending = useRef<AbortController | undefined>(undefined);
  function cancel() {
    pending.current?.abort();
    pending.current = undefined;
  }
  useLayoutEffect(() => cancel, []);
  async function show(image: GalleryImage, owner: Document, initial?: { thumbnail?: string }) {
    cancel();
    setFailure(undefined);
    if (initial) setView({ key: image.key, thumbnail: initial.thumbnail });
    const controller = new AbortController();
    pending.current = controller;
    const { signal } = controller;
    const urls = owner.defaultView!.URL;
    let url: string | undefined;
    try {
      const { blob } = await client.fetchAssetBlob(projectId, image.fileId, "original", signal);
      if (signal.aborted) return;
      const original = owner.createElement("img");
      original.alt = image.title;
      original.draggable = false;
      original.className = "image-browse-original__image";
      url = urls.createObjectURL(blob);
      original.src = url;
      await original.decode();
      if (!signal.aborted) setView({ key: image.key, original });
    } catch {
      if (!signal.aborted) setFailure(image);
    } finally {
      if (url) urls.revokeObjectURL(url);
      if (pending.current === controller) pending.current = undefined;
    }
  }
  function close() {
    cancel();
    setView(undefined);
    setFailure(undefined);
  }
  return {
    view,
    failure,
    show,
    cancel: () => {
      cancel();
      setFailure(undefined);
    },
    close,
  };
}
