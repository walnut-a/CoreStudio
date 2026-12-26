import { directMode, exit, gestures } from "./bridge";

// Dedicated previews allow inline and blob scripts only. Check inside the frame
// after load and send only the warning state, never a script URL or page content.
const blankPageCheck = `
if (document.querySelector('script[src]')) {
  addEventListener('load', () => setTimeout(() => {
    const hasContent = () => {
      const body = document.body;
      return !body || body.innerText.trim() ||
        body.querySelector('img,svg,canvas,video,audio,iframe,object,button,input,textarea,select');
    };
    if (hasContent()) return;
    const outside = Array.from(document.scripts).some(s => s.src && !s.src.startsWith('blob:') && !s.noModule &&
      (!s.type || s.type === 'module' || /^(text|application)\\/(java|ecma)script$/i.test(s.type)));
    if (!outside) return;
    const report = resolved => parent.postMessage({channel: '${gestures}', kind: 'blank-script', resolved}, '*');
    report(false);
    const observer = new MutationObserver(() => {
      if (!hasContent()) return;
      observer.disconnect();
      report(true);
    });
    observer.observe(document.documentElement, {childList:true, subtree:true, characterData:true});
  }, 600), {once:true});
}`;

export const exitScript = `<script>${blankPageCheck}
    window.addEventListener("keydown", e => {
      if (e.isTrusted && !e.isComposing && !e.defaultPrevented && e.key === "Escape")
        parent.postMessage("${exit}", "*")
    })</script>`;

// Appended only to the response for an inline canvas frame. The project file
// stays intact. Never forward field values, arbitrary keys or DOM fragments.
export const embeddedScript = `<script>
${blankPageCheck}
(() => {
  let active = false, direct = false;
  const send = (kind, fields) => parent.postMessage({ channel: '${gestures}', kind, ...fields }, '*');
  addEventListener('message', e => {
    if (e.source === parent && e.data?.channel === '${directMode}') direct = e.data.enabled === true;
  });
  addEventListener('pointerdown', e => { if (e.isTrusted) active = true }, true);
  addEventListener('focusin', () => active = true);
  addEventListener('blur', () => active = false);
  addEventListener('wheel', e => {
    if (!e.isTrusted || direct) return;
    const zoom = e.ctrlKey || e.metaKey;
    if (active && !zoom) {
      const horizontal = Math.abs(e.deltaX) > Math.abs(e.deltaY);
      if (e.composedPath().some(node => {
        if (!(node instanceof Element)) return false;
        const style = getComputedStyle(node);
        const root = node === document.scrollingElement;
        const overflow = horizontal ? style.overflowX : style.overflowY;
        return (root ? !/hidden|clip/.test(overflow) : /auto|scroll/.test(overflow)) &&
          (horizontal ? node.scrollWidth > node.clientWidth + 1 : node.scrollHeight > node.clientHeight + 1);
      })) return;
    }
    e.preventDefault();
    const step = e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? innerHeight : 1;
    send('wheel', { x:e.clientX / innerWidth, y:e.clientY / innerHeight,
      dx:e.deltaX * step, dy:e.deltaY * step, zoom, shift:e.shiftKey });
  }, { passive:false, capture:true });
  addEventListener('keydown', e => {
    if (!e.isTrusted || e.isComposing || e.defaultPrevented) return;
    if (e.key === 'Escape') { active = false; send('escape'); }
    if (!direct && e.code === 'Space' && !e.repeat &&
        !e.target.closest?.('input,textarea,select,button,[contenteditable],[role="textbox"]')) {
      e.preventDefault();
      send('hand');
    }
  });
})();
</script>`;
