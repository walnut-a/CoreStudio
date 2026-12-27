import { useEffect, useRef, useState } from "react";

export function useButtonMenu() {
  const [open, setOpen] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement | null>(null);
  const dismiss = () => {
    setOpen(false);
    trigger.current?.focus({ preventScroll: true });
  };
  useEffect(() => {
    const node = root.current;
    if (!node || !open) return;
    const doc = node.ownerDocument;
    const outside = (e: Event) => {
      if (!node.contains(e.target as Node)) setOpen(false);
    };
    doc.addEventListener("pointerdown", outside, true);
    doc.addEventListener("focusin", outside);
    return () => {
      doc.removeEventListener("pointerdown", outside, true);
      doc.removeEventListener("focusin", outside);
    };
  }, [open]);
  const onKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    if (!open || e.nativeEvent.isComposing) return;
    if (e.key === "Escape") {
      e.stopPropagation();
      dismiss();
      return;
    }
    if (!["ArrowUp", "ArrowDown", "Home", "End"].includes(e.key)) return;
    const choices = Array.from(
      e.currentTarget.querySelectorAll<HTMLButtonElement>(
        '[role="menu"] button:enabled',
      ),
    );
    if (!choices.length) return;
    e.preventDefault();
    e.stopPropagation();
    const index = choices.indexOf(e.target as HTMLButtonElement);
    const step = e.key === "ArrowUp" ? -1 : 1;
    const next =
      e.key === "Home"
        ? 0
        : e.key === "End" || (index < 0 && step < 0)
        ? choices.length - 1
        : (index + step + choices.length) % choices.length;
    choices[next]?.focus();
  };
  return { root, trigger, open, setOpen, dismiss, onKeyDown };
}
