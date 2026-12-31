import { act, renderHook } from "@testing-library/react";
import { expect, it, vi } from "vitest";
import { gallerySection } from "../../kernel/gallery";
import type { KernelHttpClient } from "../client/kernelClient";
import { useGalleryImage } from "./useGalleryImage";

it("keeps the displayed image through slow, skipped and failed decodes, then retries on the actual node", async () => {
  const {
    images: [a, b, c],
  } = gallerySection(
    "board",
    "A",
    ["a", "b", "c"].map((id) => ({ id, fileId: id, type: "image", width: 10, height: 10, x: 0, y: 0 })),
    {},
  );
  let release!: () => void;
  const slow = new Promise<void>((resolve) => {
    release = resolve;
  });
  const nodes: HTMLImageElement[] = [];
  const decode = vi
    .fn()
    .mockResolvedValueOnce(undefined)
    .mockReturnValueOnce(slow)
    .mockRejectedValueOnce(new Error("broken"))
    .mockResolvedValue(undefined);
  const revokeObjectURL = vi.fn();
  const owner = {
    defaultView: { URL: { createObjectURL: () => "blob:test", revokeObjectURL } },
    createElement: () => {
      const img = document.createElement("img");
      img.decode = decode;
      nodes.push(img);
      return img;
    },
  } as unknown as Document;
  const client = { fetchAssetBlob: async () => ({ blob: new Blob() }) } as unknown as KernelHttpClient;
  const { result } = renderHook(() => useGalleryImage(client, "board"));
  await act(async () => result.current.show(a, owner, { thumbnail: "preview" }));
  expect(result.current.view?.original).toBe(nodes[0]);
  let skipped!: Promise<void>;
  await act(async () => {
    skipped = result.current.show(b, owner);
  });
  expect(result.current.view?.original).toBe(nodes[0]);
  await act(async () => result.current.show(c, owner));
  expect(result.current.failure).toBe(c);
  expect(result.current.view?.key).toBe(a.key);
  await act(async () => result.current.show(c, owner));
  await act(async () => {
    release();
    await skipped;
  });
  expect(result.current.view?.original).toBe(nodes[3]);
  expect(result.current.failure).toBeUndefined();
  expect(revokeObjectURL).toHaveBeenCalledTimes(4);
});
