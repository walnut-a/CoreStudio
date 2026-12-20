import {
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type ReactNode,
} from "react";
import type { DesktopBridgeApi } from "../../shared/desktopBridgeTypes";
import { usePreviewControlsIdle } from "./usePreviewControlsIdle";

const keyLabels: Record<string, string> = {
  ArrowLeft: "←",
  ArrowRight: "→",
  Escape: "Esc",
};

function ShortcutHint({ target }: { target: HTMLButtonElement }) {
  const tip = useRef<HTMLSpanElement>(null);
  const shortcut = target.getAttribute("aria-keyshortcuts");
  useLayoutEffect(() => {
    const node = tip.current!;
    const bar = node.parentElement!;
    const win = node.ownerDocument.defaultView!;
    const place = () => {
      const box = target.getBoundingClientRect();
      const half = node.offsetWidth / 2;
      const center = Math.max(
        8 + half,
        Math.min(win.innerWidth - 8 - half, box.x + box.width / 2),
      );
      node.style.left =
        Math.round(center - bar.getBoundingClientRect().x) + "px";
    };
    place();
  }, [target]);
  return (
    <span role="tooltip" className="presentation-deck__hint" ref={tip}>
      {target.getAttribute("aria-label")}
      {shortcut && <kbd>{keyLabels[shortcut] ?? shortcut}</kbd>}
    </span>
  );
}

export function PresentationToolbar({
  bridge,
  autoHide,
  children,
}: {
  bridge: DesktopBridgeApi;
  autoHide: boolean;
  children: ReactNode;
}) {
  const dock = useRef<HTMLDivElement>(null);
  const idle = usePreviewControlsIdle(dock, !autoHide);
  const [revealed, setRevealed] = useState(false);
  const [hint, setHint] = useState<HTMLButtonElement | null>(null);

  useEffect(() => {
    const bar = dock.current!;
    const doc = bar.ownerDocument;
    const win = doc.defaultView!;
    const controller = new win.AbortController();
    const { signal } = controller;
    let current: HTMLButtonElement | null = null;
    let pending: number | undefined;
    let visible = false;
    let warmUntil = 0;
    const pointAt = (button: HTMLButtonElement | null, keyboard = false) => {
      if (current === button && !keyboard) return;
      win.clearTimeout(pending);
      current?.removeAttribute("data-pointer-hover");
      current = button;
      if (visible) warmUntil = win.performance.now() + 240;
      if (!button) {
        visible = false;
        setHint(null);
        return;
      }
      if (!button.disabled && !keyboard)
        button.setAttribute("data-pointer-hover", "");
      const show = () => {
        if (!bar.contains(button)) return;
        visible = true;
        setHint(button);
      };
      // Delay the first label only. Reading neighboring tools should feel continuous.
      if (keyboard || win.performance.now() < warmUntil) show();
      else pending = win.setTimeout(show, 420);
    };
    const findButton = (target: EventTarget | null) => {
      const button =
        target instanceof win.Element ? target.closest("button") : null;
      return button && bar.contains(button) ? button : null;
    };
    const over = (event: PointerEvent) => {
      if (event.pointerType !== "touch") pointAt(findButton(event.target));
    };
    const focus = (event: FocusEvent) => {
      const button = findButton(event.target);
      if (button?.matches(":focus-visible")) pointAt(button, true);
    };
    const clear = () => pointAt(null);
    const dismiss = () => {
      clear();
      warmUntil = 0;
    };
    bar.addEventListener("pointerover", over, { signal });
    bar.addEventListener("pointerleave", clear, { signal });
    bar.addEventListener("pointerdown", dismiss, { signal });
    bar.addEventListener("focusin", focus, { signal });
    bar.addEventListener("focusout", clear, { signal });
    win.addEventListener("keydown", dismiss, { capture: true, signal });
    win.addEventListener("blur", dismiss, { signal });
    win.addEventListener("resize", dismiss, { signal });
    // Live HTML receives pointer events in a separate native view.
    const off = bridge.onPresentationPointer?.((point) => {
      if (!point) {
        setRevealed(false);
      } else if (
        point.y >= win.innerHeight - 18 &&
        Math.abs(point.x - win.innerWidth / 2) <= win.innerWidth / 4
      ) {
        setRevealed(true);
      }
      pointAt(point && findButton(doc.elementFromPoint(point.x, point.y)));
    });
    return () => {
      off?.();
      win.clearTimeout(pending);
      current?.removeAttribute("data-pointer-hover");
      controller.abort();
    };
  }, [bridge]);
  const collapsed = autoHide && !!bridge.onPresentationPointer && !revealed;
  return (
    <footer
      className="presentation-deck__stage-footer"
      data-collapsed={collapsed}
    >
      <div ref={dock} className="presentation-deck__dock" data-idle={idle}>
        {children}
        {!collapsed && hint && <ShortcutHint target={hint} />}
      </div>
    </footer>
  );
}
