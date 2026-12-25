import type { ArtifactHost, Source, Preview } from "@corestudio/artifact-engine";
import { embeddedScript } from "@corestudio/artifact-engine/runtime";
import radio from "./examples/radio.html?raw";
import ridge from "./examples/ridge.html?raw";
import orbit from "./examples/orbit.html?raw";
import pulse from "./examples/pulse.html?raw";

export type Page = { name: string; source: string };
export const examples: Page[] = [
  { name: "Forma · 产品设计", source: radio },
  { name: "Ridgeline · 旅行手记", source: ridge },
  { name: "Orbital · 动态实验", source: orbit },
  { name: "Pulse · 数据看板", source: pulse },
];

// Both modes forward navigation gestures only, never keys,
// field values or page content. The page owns ordinary clicks and text input.
const bridge = `<meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'unsafe-inline' blob:; style-src 'unsafe-inline'; img-src data: blob:; media-src data: blob:; font-src data: blob:; base-uri 'none'; form-action 'none'">
<style>html{overscroll-behavior:none}</style>
${embeddedScript}
<script>
(() => {
  const emit = type => parent.postMessage({lab:1,type}, '*');
  addEventListener('pointerdown', () => emit('touch'), true);
  addEventListener('focusin', () => emit('touch'));
  addEventListener('load', () => emit('ready'));
})();
</script>`;

export class LabClient implements ArtifactHost {
  private readonly urls = new Map<string, string>();
  private readonly html: string[] = [];
  readonly origins: string[];
  constructor(pages: Page[], count: number, port?: number) {
    this.origins = port
      ? Array.from(
          { length: count },
          () => `http://${crypto.randomUUID()}.localhost:${port}`,
        )
      : [];
    for (const [index, page] of pages.entries()) {
      const html =
        "<!doctype html>" +
        bridge +
        page.source.replace(/^\s*<!doctype html>/i, "");
      if (port) {
        this.html.push(html);
        continue;
      }
      this.urls.set(
        String(index),
        URL.createObjectURL(new Blob([html], { type: "text/html" })),
      );
    }
  }
  send(frame: HTMLIFrameElement, index: number) {
    const origin = this.origins[index];
    if (origin)
      frame.contentWindow?.postMessage(
        { labHtml: this.html[index % this.html.length] },
        origin,
      );
  }
  async open(source: Source, placement: string): Promise<Preview> {
    const origin = this.origins[Number(placement)];
    return {
      url: origin || this.urls.get(source.id) || "",
      isolation: origin ? { kind: "dedicated", origin } : { kind: "opaque" },
      // Shared blob URLs belong to this fixture set, not to individual pages.
      release() {},
    };
  }
  dispose() {
    this.urls.forEach((url) => URL.revokeObjectURL(url));
  }
}
