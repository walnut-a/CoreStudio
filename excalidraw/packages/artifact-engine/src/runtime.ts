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
  // Keep inertia and small direction changes with the owner of the first tick.
  let lastWheel = -Infinity, pageScroll = false;
  const resetWheel = () => { lastWheel = -Infinity; };
  const canScroll = e => {
    const horizontal = Math.abs(e.deltaX) > Math.abs(e.deltaY);
    const delta = horizontal ? e.deltaX : e.deltaY;
    return e.composedPath().some(node => {
      if (!(node instanceof Element)) return false;
      const style = getComputedStyle(node);
      const root = node === document.scrollingElement;
      const overflow = horizontal ? style.overflowX : style.overflowY;
      if (root ? /hidden|clip/.test(overflow) : !/auto|scroll/.test(overflow)) return false;
      const range = horizontal ? node.scrollWidth - node.clientWidth : node.scrollHeight - node.clientHeight;
      if (range <= 1) return false;
      const offset = horizontal ? node.scrollLeft : node.scrollTop;
      const reverse = horizontal ? style.direction === 'rtl' : style.flexDirection === 'column-reverse';
      const position = reverse ? -offset : offset;
      return (reverse ? -delta : delta) < 0 ? position > 0.5 : position < range - 0.5;
    });
  };
  addEventListener('message', e => {
    if (e.source !== parent || e.data?.channel !== '${directMode}') return;
    const next = e.data.enabled === true;
    if (next !== direct) resetWheel();
    direct = next;
  });
  addEventListener('pointerdown', e => { if (e.isTrusted) { active = true; resetWheel(); } }, true);
  addEventListener('focusin', () => active = true);
  addEventListener('blur', () => { active = false; resetWheel(); });
  addEventListener('wheel', e => {
    if (!e.isTrusted || direct || (!e.deltaX && !e.deltaY)) return;
    const zoom = e.ctrlKey || e.metaKey;
    if (zoom) resetWheel();
    else {
      if (e.timeStamp - lastWheel > 160) pageScroll = active && canScroll(e);
      lastWheel = e.timeStamp;
      if (pageScroll) return;
    }
    e.preventDefault();
    const step = e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? innerHeight : 1;
    send('wheel', { x:e.clientX / innerWidth, y:e.clientY / innerHeight,
      dx:e.deltaX * step, dy:e.deltaY * step, zoom, shift:e.shiftKey });
  }, { passive:false, capture:true });
  addEventListener('keydown', e => {
    if (!e.isTrusted || e.isComposing || e.defaultPrevented) return;
    if (e.key === 'Escape') { active = false; resetWheel(); send('escape'); }
    if (!direct && e.code === 'Space' && !e.repeat &&
        !e.target.closest?.('input,textarea,select,button,[contenteditable],[role="textbox"]')) {
      e.preventDefault();
      send('hand');
    }
  });
})();
</script>`;
