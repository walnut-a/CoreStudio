import { useEffect, useState, type RefObject } from "react";

interface FocusableHandle {
  focus: () => void;
}

interface UseGenerateDialogPanelControllerInput {
  open: boolean;
  persistent: boolean;
  focusToken: number;
  error: string | null;
  isConfigured: boolean;
  panelRef: RefObject<HTMLElement | null>;
  promptEditorRef: RefObject<FocusableHandle | null>;
  onClose: () => void;
}

export const useGenerateDialogPanelController = ({
  open,
  persistent,
  focusToken,
  error,
  isConfigured,
  panelRef,
  promptEditorRef,
  onClose,
}: UseGenerateDialogPanelControllerInput) => {
  const [advancedOpen, setAdvancedOpen] = useState(false);

  useEffect(() => {
    if (!open) {
      return;
    }

    if (error || !isConfigured) {
      setAdvancedOpen(true);
    }
  }, [error, isConfigured, open]);

  useEffect(() => {
    if (!open || focusToken === 0) {
      return;
    }

    promptEditorRef.current?.focus();
  }, [focusToken, open, promptEditorRef]);

  useEffect(() => {
    if (!open) {
      return;
    }

    const handleKeyDown = (event: globalThis.KeyboardEvent) => {
      if (
        event.key !== "Escape" ||
        event.isComposing ||
        event.defaultPrevented
      ) {
        return;
      }

      if (persistent) {
        setAdvancedOpen(false);
        return;
      }

      onClose();
    };

    const owner = panelRef.current;
    owner?.addEventListener("keydown", handleKeyDown);
    return () => owner?.removeEventListener("keydown", handleKeyDown);
  }, [onClose, open, panelRef, persistent]);

  return {
    advancedOpen,
    setAdvancedOpen,
  };
};
