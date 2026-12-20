import { type ReactNode, type Ref } from "react";

import type {
  ImagePromptReferenceRecord,
  ImageRecord,
} from "../../shared/projectTypes";
import type { ImageLineageEntry } from "../imageRelationships";
import type { GenerationTaskRecord } from "../generationTaskState";
import { copy } from "../copy";
import { DesktopButton } from "./DesktopButton";
import { ImagePalette, type ReadPaletteOriginal } from "./ImagePalette";
import { ImageInspector } from "./ImageInspector";
import { SideDock } from "./SideDock";
import "./ImageInspector.css";

interface InspectorSidebarProps {
  svgSource?: ReactNode;
  presentation?: { name: string; sizeLabel: string; label: string };
  linkedControls?: ReactNode;
  presentationControlsRef?: Ref<HTMLDivElement>;
  desktopWorkbench?: boolean;
  onReuseGeneration?: () => void;
  readOriginal?: ReadPaletteOriginal;
  onCopyColor?: (hex: string) => void;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  selectedShapeActions: ReactNode;
  shouldRenderSelectedShapeActions: boolean;
  isImageCropping: boolean;
  onFinishImageCropping: () => void;
  projectPath?: string | null;
  record: ImageRecord | null;
  ancestorRecords: ImageRecord[];
  descendantRecords: ImageLineageEntry[];
  task: GenerationTaskRecord | null;
  onCopyPrompt: () => void;
  onCopyTaskError: () => void;
  onLocateImageRecord: (fileId: string) => void;
  onLocatePromptReference: (reference: ImagePromptReferenceRecord) => void;
  onCopyImageId?: () => void;
  rootRef?: Ref<HTMLElement>;
}

export const InspectorSidebar = ({
  desktopWorkbench,
  presentation,
  svgSource,
  presentationControlsRef,
  linkedControls,
  onReuseGeneration,
  readOriginal,
  onCopyColor,
  open,
  onOpenChange,
  selectedShapeActions,
  shouldRenderSelectedShapeActions,
  isImageCropping,
  onFinishImageCropping,
  projectPath,
  record,
  ancestorRecords,
  descendantRecords,
  task,
  onCopyPrompt,
  onCopyTaskError,
  onLocateImageRecord,
  onLocatePromptReference,
  onCopyImageId,
  rootRef,
}: InspectorSidebarProps) => {
  const imageTools = desktopWorkbench && Boolean(record) && !task && !isImageCropping;
  const actions = (
    <>
      <div className="inspector-sidebar__section-body">
        {shouldRenderSelectedShapeActions ? (
          selectedShapeActions
        ) : (
          <p className="inspector-sidebar__empty">
            {copy.inspector.selectElementHint}
          </p>
        )}
      </div>
      {isImageCropping && shouldRenderSelectedShapeActions && (
        <div className="inspector-sidebar__crop-footer">
          <DesktopButton
            type="button"
            size="small"
            variant="primary"
            onClick={onFinishImageCropping}
          >
            {copy.elementActions.finishCrop}
          </DesktopButton>
        </div>
      )}
    </>
  );
  return (
    <SideDock
      side={desktopWorkbench ? "left" : "right"}
      hideToggle={desktopWorkbench}
      hideHeader={desktopWorkbench}
      title={copy.inspector.sidebarTitle}
      open={open}
      onOpenChange={onOpenChange}
      rootRef={rootRef}
    >
      <div className="inspector-sidebar">
        {!presentation && !imageTools && (
          <section className="inspector-sidebar__section inspector-sidebar__section--actions">
            <header className="inspector-sidebar__section-header">
              <h3>{copy.elementActions.title}</h3>
            </header>
            {actions}
          </section>
        )}

        {onReuseGeneration && (
          <section className="inspector-sidebar__section inspector-sidebar__reuse-section">
            <DesktopButton
              size="small"
              variant={task?.status === "error" ? "primary" : "default"}
              className="inspector-sidebar__reuse"
              onClick={onReuseGeneration}
            >
              {task?.status === "error"
                ? copy.workbench.retry
                : copy.workbench.reuse}
            </DesktopButton>
          </section>
        )}

        {presentation ? (
          <section className="image-inspector__group file-inspector__identity">
            <div className="file-inspector__header">
              <span className="file-inspector__kind-badge">
                {presentation.label}
              </span>
              {presentation.sizeLabel && (
                <small className="file-inspector__size">
                  {presentation.sizeLabel}
                </small>
              )}
            </div>
            <p className="presentation-inspector__name">{presentation.name}</p>
            {linkedControls ?? (
              <small className="file-inspector__meta-line">
                {copy.linked.local}
              </small>
            )}
            <div
              className="presentation-inspector__controls"
              ref={presentationControlsRef}
            />
          </section>
        ) : (
          (record || task || !desktopWorkbench) && (
            <>
              <ImageInspector
                showStorage={desktopWorkbench}
                colorProperties={
                  record && readOriginal && onCopyColor ? (
                    <ImagePalette
                      projectPath={projectPath}
                      fileId={record.fileId}
                      readOriginal={readOriginal}
                      onCopyColor={onCopyColor}
                    />
                  ) : null
                }
                projectPath={projectPath}
                record={record}
                ancestorRecords={ancestorRecords}
                descendantRecords={descendantRecords}
                task={task}
                onCopyPrompt={onCopyPrompt}
                onCopyTaskError={onCopyTaskError}
                onLocateImageRecord={onLocateImageRecord}
                onLocatePromptReference={onLocatePromptReference}
                onCopyImageId={onCopyImageId}
              />
              {svgSource}
              {imageTools && shouldRenderSelectedShapeActions && (
                <section className="inspector-sidebar__section inspector-sidebar__section--tools">
                  <details className="image-inspector__disclosure inspector-sidebar__tools">
                    <summary>{copy.elementActions.title}</summary>
                    <div className="inspector-sidebar__tools-body">
                      {actions}
                    </div>
                  </details>
                </section>
              )}
            </>
          )
        )}
      </div>
    </SideDock>
  );
};
