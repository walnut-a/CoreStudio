import { KernelHttpClient } from "../client/kernelClient";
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
<script>
(()=>{
 const emit=(type,data={})=>parent.postMessage({lab:1,type,...data},'*')
 let focused=false
 addEventListener('pointerdown',()=>{focused=true;emit('touch')},true)
 addEventListener('focusin',()=>{focused=true;emit('touch')})
 addEventListener('blur',()=>focused=false)
 addEventListener('wheel',e=>{
   const pinch=e.ctrlKey||e.metaKey
   if(focused&&!pinch&&(document.scrollingElement.scrollHeight>innerHeight+1||
      e.composedPath().some(n=>n instanceof Element&&n.scrollHeight>n.clientHeight+1&&/auto|scroll/.test(getComputedStyle(n).overflowY))))return
   e.preventDefault()
   emit('wheel',{x:e.clientX,y:e.clientY,dx:e.deltaX,dy:e.deltaY,pinch})
 },{passive:false,capture:true})
 addEventListener('keydown',e=>{
   if(e.key==='Escape'){focused=false;emit('escape')}
   if(e.code==='Space'&&!e.repeat&&!e.target.closest('input,textarea,select,button,[contenteditable]')){
     e.preventDefault();emit('hand')
   }
 },true)
 addEventListener('load',()=>emit('ready'))
})()
</script>`;

export class LabClient extends KernelHttpClient {
  private readonly urls = new Map<string, string>();
  private readonly html: string[] = [];
  readonly origins: string[];
  constructor(pages: Page[], count: number, port?: number) {
    super("", "");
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
  async presentationUrl(_project: string, ref: string) {
    return this.urls.get(ref) ?? "";
  }
  dispose() {
    this.urls.forEach((url) => URL.revokeObjectURL(url));
  }
}
