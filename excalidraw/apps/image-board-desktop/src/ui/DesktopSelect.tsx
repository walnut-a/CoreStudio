import type { SelectHTMLAttributes } from "react";

import "./DesktopSelect.css";

export function DesktopSelect({
  className,
  onKeyDown,
  ...props
}: SelectHTMLAttributes<HTMLSelectElement>) {
  return (
    <select
      {...props}
      className={className ? `desktop-select ${className}` : "desktop-select"}
      onKeyDown={(event) => {
        // The in-page picker sends key events from its focused option.
        // Keep native dismissal and selection ahead of the surrounding menu.
        if (event.target !== event.currentTarget) {
          event.stopPropagation();
          return;
        }
        onKeyDown?.(event);
      }}
    />
  );
}
