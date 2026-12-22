import React from "react";
import type { ImageRecord, SceneElement } from "../client/types";
import {
  closeIcon,
  copyIcon,
  openAlongsideIcon,
  quickLookIcon,
  revealProjectIcon,
} from "../shell/CoreStudioIcons";

export interface InspectorPanelProps {
  visible: boolean;
  element: SceneElement | null;
  imageRecord: ImageRecord | null;
  selectedCount: number;
  projectPath?: string;
  isDesktop: boolean;
  shapeSlotRef: (node: HTMLDivElement | null) => void;
  onCopyText: (text: string, label: string) => void;
  onRevealPath?: (fullPath: string) => void;
  onSplitOpen: () => void;
  onQuickLook: () => void;
  onClose: () => void;
}

export const InspectorPanel: React.FC<InspectorPanelProps> = ({
  visible,
  element,
  imageRecord,
  selectedCount,
  projectPath,
  isDesktop,
  shapeSlotRef,
  onCopyText,
  onRevealPath,
  onSplitOpen,
  onQuickLook,
  onClose,
}) => {
  const isImage = Boolean(element && element.type === "image" && imageRecord);
  const isHtml = Boolean(
    element &&
      element.type === "embeddable" &&
      String(element.link ?? "").startsWith("corestudio-presentation://"),
  );
  const isMd = Boolean(
    element &&
      element.type === "embeddable" &&
      element.link === "corestudio-note://markdown",
  );
  const isMediaCard = isImage || isHtml || isMd;
  const hasSelection = selectedCount > 0;
  const shouldShow = visible && hasSelection;

  const title = isImage
    ? imageRecord!.fileName || imageRecord!.fileId.slice(0, 12)
    : isHtml
    ? String(element?.customData?.presentationName || "HTML 演示")
    : isMd
    ? String(element?.customData?.title || "Markdown 笔记")
    : selectedCount > 1
    ? `已选中 ${selectedCount} 个元素`
    : "样式与属性";

  return (
    <aside
      className={`v2-inspector ${shouldShow ? "is-open" : "is-hidden"}`}
      aria-label="属性面板"
      aria-hidden={!shouldShow}
    >
      <header className="v2-inspector__header">
        <span className="v2-inspector__title" title={title}>
          {title}
        </span>
        <button
          type="button"
          className="v2-icon-btn"
          title="隐藏属性面板"
          onClick={onClose}
        >
          {closeIcon}
        </button>
      </header>

      <div className="v2-inspector__body">
        {/* Portal host for Excalidraw selected shape actions (hidden for single image/HTML/MD cards) */}
        <div
          ref={shapeSlotRef}
          className={`v2-inspector__shape-slot ${isMediaCard ? "is-hidden" : ""}`}
        />

        {isMediaCard && (
          <div className="v2-inspector__actions-row">
            <button
              type="button"
              className="v2-small-btn v2-btn-with-icon"
              onClick={onQuickLook}
            >
              {quickLookIcon}
              <span>全屏预览</span>
            </button>
            <button
              type="button"
              className="v2-small-btn v2-btn-with-icon"
              onClick={onSplitOpen}
            >
              {openAlongsideIcon}
              <span>分栏对比</span>
            </button>
          </div>
        )}

        {isImage && imageRecord && (
          <>
            <dl className="v2-meta-list">
              <div>
                <dt>尺寸</dt>
                <dd>
                  {imageRecord.width} × {imageRecord.height} px
                </dd>
              </div>
              <div>
                <dt>格式</dt>
                <dd>{imageRecord.mimeType}</dd>
              </div>
              {imageRecord.model && (
                <div>
                  <dt>模型</dt>
                  <dd>{imageRecord.model}</dd>
                </div>
              )}
              {imageRecord.sourceType && (
                <div>
                  <dt>来源</dt>
                  <dd>{imageRecord.sourceType}</dd>
                </div>
              )}
            </dl>

            {imageRecord.prompt && (
              <div className="v2-inspector__section">
                <div className="v2-inspector__section-head">
                  <span>提示词</span>
                  <button
                    type="button"
                    className="v2-link-btn"
                    onClick={() => onCopyText(imageRecord.prompt!, "提示词")}
                  >
                    复制
                  </button>
                </div>
                <p className="v2-inspector__prompt">{imageRecord.prompt}</p>
              </div>
            )}

            <div className="v2-inspector__footer-actions">
              <button
                type="button"
                className="v2-small-btn v2-btn-with-icon"
                onClick={() => onCopyText(imageRecord.fileId, "图片 ID")}
              >
                {copyIcon}
                <span>复制 ID</span>
              </button>
              {isDesktop && projectPath && onRevealPath && (
                <button
                  type="button"
                  className="v2-small-btn v2-btn-with-icon"
                  onClick={() =>
                    onRevealPath(`${projectPath}/${imageRecord.assetPath}`)
                  }
                >
                  {revealProjectIcon}
                  <span>访达显示</span>
                </button>
              )}
            </div>
          </>
        )}

        {isHtml && element && (
          <dl className="v2-meta-list">
            <div>
              <dt>类型</dt>
              <dd>沙箱 HTML 演示卡</dd>
            </div>
            {typeof element.customData?.size === "number" && (
              <div>
                <dt>体积</dt>
                <dd>{(element.customData.size / 1024).toFixed(1)} KB</dd>
              </div>
            )}
          </dl>
        )}

        {isMd && (
          <dl className="v2-meta-list">
            <div>
              <dt>类型</dt>
              <dd>可编辑 Markdown 笔记卡（双击卡片可编辑）</dd>
            </div>
          </dl>
        )}
      </div>
    </aside>
  );
};
