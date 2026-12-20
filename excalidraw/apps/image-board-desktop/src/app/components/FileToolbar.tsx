import type { ReactNode } from "react";
import type { CanvasPlacement } from "./CanvasPlacementButton";
import { CanvasPlacementButton } from "./CanvasPlacementButton";
import { openAlongsideIcon, closeIcon } from "./CoreStudioIcons";
import { copy } from "../copy";
import "./FileToolbar.css";

export function FileToolbar({
  viewTools,
  placement,
  alongside,
  exit,
  title,
}: {
  viewTools?: ReactNode;
  placement?: CanvasPlacement;
  alongside?: () => void;
  exit?: () => void;
  title: string;
}) {
  const labels = copy.htmlPresentation.deck;
  return (
    <>
      {exit && (
        <div
          className="file-view-heading"
          onClick={(event) => event.stopPropagation()}
        >
          <span>{title}</span>
          {alongside && (
            <button
              type="button"
              title={copy.workspace.add}
              aria-label={copy.workspace.add}
              onClick={alongside}
            >
              {openAlongsideIcon}
            </button>
          )}
          <button
            type="button"
            title={labels.exit}
            aria-keyshortcuts="Escape"
            aria-label={labels.exit}
            onClick={exit}
          >
            {closeIcon}
          </button>
        </div>
      )}
      {(viewTools || placement) && (
        <div
          className="image-browse-detail__pill file-tools"
          role="toolbar"
          aria-label={copy.workspace.fileActions}
        >
          {viewTools && <div className="file-view-group">{viewTools}</div>}
          {placement && (
            <div className="file-view-group">
              <CanvasPlacementButton
                key={title}
                className="image-browse-detail__pill-btn"
                {...placement}
              />
            </div>
          )}
        </div>
      )}
    </>
  );
}
