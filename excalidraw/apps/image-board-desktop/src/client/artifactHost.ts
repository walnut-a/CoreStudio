import type { ArtifactHost } from "@corestudio/artifact-engine";
import type { KernelHttpClient } from "./kernelClient";

// Legacy kernels and the Lab can still return loopback or blob URLs. Never
// give those frames the same origin as the application.
function isolatedOrigin(src: string | undefined, base: string) {
  if (!src || !base) return null;
  try {
    const url = new URL(src);
    const kernel = new URL(base);
    return url.protocol === "http:" &&
      url.port &&
      url.port === kernel.port &&
      !url.username &&
      !url.password &&
      url.origin !== kernel.origin &&
      /^cs-[0-9a-f]{32}\.localhost$/.test(url.hostname)
      ? url.origin
      : null;
  } catch {
    return null;
  }
}

export function previewHost(client: KernelHttpClient, projectId: string, embedded: boolean): ArtifactHost {
  return {
    async open({ id }, placement, signal) {
      const url = await client.presentationUrl(projectId, id, placement, signal);
      const origin = isolatedOrigin(url, client.baseUrl);
      return {
        url: embedded ? url + "&canvas=1" : url,
        isolation: origin ? { kind: "dedicated", origin } : { kind: "opaque" },
        // Signed URLs live only for this room. The kernel revokes them on close.
        release() {},
      };
    },
  };
}
