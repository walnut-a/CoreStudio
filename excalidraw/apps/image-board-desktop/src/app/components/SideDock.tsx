import type { ReactNode, Ref } from "react";
import { copy } from "../copy";

import "./SideDock.css";
import { closeIcon, imageAssetsIcon, rightDockIcon } from "./CoreStudioIcons";

interface SideDockProps {
  side: "left" | "right";
  title: string;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  hideToggle?: boolean;
  hideHeader?: boolean;
  hideCloseButton?: boolean;
  headerContent?: ReactNode;
  headerActions?: ReactNode;
  rootRef?: Ref<HTMLElement>;
  children: ReactNode;
}

export const SideDock = ({
  side,
  title,
  open,
  onOpenChange,
  hideToggle = false,
  hideHeader = false,
  hideCloseButton = false,
  headerContent,
  headerActions,
  rootRef,
  children,
}: SideDockProps) => {
  const closeLabel = copy.sideDock.close(title);

  return (
    <section
      ref={rootRef}
      className={`side-dock side-dock--${side}`}
      data-testid={`side-dock-${side}`}
      data-open={open ? "true" : "false"}
      aria-label={title}
    >
      {!hideToggle && (
        <button
          type="button"
          className="side-dock__toggle"
          title={title}
          aria-label={title}
          aria-pressed={open}
          onClick={() => onOpenChange(!open)}
        >
          {side === "left" ? imageAssetsIcon : rightDockIcon}
        </button>
      )}

      {open && (
        <div className="side-dock__panel">
          {!hideHeader && (
            <header className="side-dock__header">
              {headerContent ?? <h2>{title}</h2>}
              {headerActions ? (
                <div className="side-dock__header-actions">{headerActions}</div>
              ) : null}
              {!hideCloseButton && (
                <button
                  type="button"
                  className="side-dock__close"
                  aria-label={closeLabel}
                  onClick={() => onOpenChange(false)}
                >
                  {closeIcon}
                </button>
              )}
            </header>
          )}
          <div className="side-dock__body">{children}</div>
        </div>
      )}
    </section>
  );
};
