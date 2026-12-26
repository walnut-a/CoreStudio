import { useLayoutEffect, useRef, type RefObject } from "react";

const FOCUSABLE_SELECTOR = [
  "a[href]",
  "details > summary:first-of-type",
  "button:not([disabled])",
  "input:not([disabled])",
  "select:not([disabled])",
  "textarea:not([disabled])",
  "[tabindex]:not([tabindex='-1'])",
].join(",");

const getFocusableElements = (container: HTMLElement) =>
  Array.from(
    container.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR),
  ).filter((element) =>
    element.tabIndex >= 0 &&
    !element.matches(":disabled, input[type=hidden]") &&
    !element.closest("[hidden], [inert], [aria-hidden=true]") &&
    (element.checkVisibility?.({ checkVisibilityCSS: true }) ?? true),
  );

const topModal = (doc: Document) => {
  // A native dialog occupies the browser top layer. App dialogs cover pane
  // previews even when a live HTML preview is portaled elsewhere in the DOM.
  for (const selector of ['dialog[open]', '[data-corestudio-modal="true"]', '[aria-modal="true"]']) {
    const dialogs = doc.querySelectorAll(selector);
    if (dialogs.length) return dialogs[dialogs.length - 1];
  }
  // The gallery covers a single pane. An explicit click into another pane
  // hands Tab and Escape back to that pane without dismissing the gallery.
  return doc.activeElement?.closest('[data-corestudio-modal="pane"]');
};

export const isBehindModal = (element: HTMLElement) => {
  const modal = topModal(element.ownerDocument);
  return !!modal && !modal.contains(element);
};

export const useModalFocus = <T extends HTMLElement>({
  open,
  onEscape,
}: {
  open: boolean;
  onEscape: () => void;
}): RefObject<T | null> => {
  const modalRef = useRef<T>(null);
  const onEscapeRef = useRef(onEscape);

  useLayoutEffect(() => {
    onEscapeRef.current = onEscape;
  }, [onEscape]);

  useLayoutEffect(() => {
    if (!open || !modalRef.current) {
      return;
    }

    const container = modalRef.current;
    const doc = container.ownerDocument;
    const returnFocus = doc.activeElement;
    const focusableElements = getFocusableElements(container);
    const initialFocus =
      container.querySelector<HTMLElement>("[data-modal-autofocus]") ??
      focusableElements[0] ??
      container;

    if (!isBehindModal(container)) {
      initialFocus.focus({ preventScroll: true });
    }

    // Handle Escape after nested editors and image properties get first refusal.
    const escape = (event: KeyboardEvent) => {
      if (event.key !== "Escape" || event.defaultPrevented || event.isComposing || topModal(doc) !== container) return;
      event.preventDefault();
      event.stopPropagation();
      onEscapeRef.current();
    };
    const trapTab = (event: KeyboardEvent) => {
      if (event.key !== "Tab" || event.defaultPrevented || topModal(doc) !== container) return;
      const currentFocusableElements = getFocusableElements(container);
      if (currentFocusableElements.length === 0) {
        event.preventDefault();
        container.focus();
        return;
      }

      const first = currentFocusableElements[0]!;
      const last = currentFocusableElements.at(-1)!;
      const activeElement = doc.activeElement;

      if (!container.contains(activeElement) || activeElement === container) {
        event.preventDefault();
        (event.shiftKey ? last : first).focus();
      } else if (event.shiftKey && activeElement === first) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && activeElement === last) {
        event.preventDefault();
        first.focus();
      }
    };

    doc.addEventListener("keydown", trapTab, true);
    doc.addEventListener("keydown", escape);
    return () => {
      doc.removeEventListener("keydown", trapTab, true);
      doc.removeEventListener("keydown", escape);
      if (doc.activeElement !== doc.body && !container.contains(doc.activeElement)) return;
      if (returnFocus?.isConnected && doc.defaultView && returnFocus instanceof doc.defaultView.HTMLElement) {
        returnFocus.focus({ preventScroll: true });
      }
    };
  }, [open]);

  return modalRef;
};
