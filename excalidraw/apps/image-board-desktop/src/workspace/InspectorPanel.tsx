import React from "react";
import type { ImageRecord, SceneElement } from "../client/types";

export interface InspectorPanelProps {
  element: SceneElement | null;
  imageRecord: ImageRecord | null;
  projectPath?: string;
  isDesktop: boolean;
  onCopyText: (text: string, label: string) => void;
  onRevealPath?: (fullPath: string) => void;
  onSplitOpen: () => void;
  onQuickLook: () => void;
  onClose: () => void;
}

export const InspectorPanel: React.FC<InspectorPanelProps> = ({
  element,
  imageRecord,
  projectPath,
  isDesktop,
  onCopyText,
  onRevealPath,
  onSplitOpen,
  onQuickLook,
  onClose,
}) => {
  if (!element) return null;

  const isImage = element.type === "image" && imageRecord;
  const isHtml =
    element.type === "embeddable" &&
    String(element.link ?? "").startsWith("corestudio-presentation://");
  const isMd =
    element.type === "embeddable" &&
    element.link === "corestudio-note://markdown";

  if (!isImage && !isHtml && !isMd) return null;

  const title = isImage
    ? imageRecord.fileName || imageRecord.fileId.slice(0, 12)
    : isHtml
    ? String(element.customData?.presentationName || "HTML 演示")
    : String(element.customData?.title || "Markdown 笔记");

  return (
    <aside className="v2-inspector" aria-label="素材属性">
      <header className="v2-inspector__header">
        <span className="v2-inspector__title" title={title}>
          {title}
        </span>
        <button type="button" className="v2-icon-btn" onClick={onClose}>
          ×
        </button>
      </header>

      <div className="v2-inspector__body">
        <div className="v2-inspector__actions-row">
          <button type="button" className="v2-small-btn" onClick={onQuickLook}>
            ⤢ 全屏预览
          </button>
          <button type="button" className="v2-small-btn" onClick={onSplitOpen}>
            ◫ 分栏对比
          </button>
        </div>

        {isImage && (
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
                className="v2-small-btn"
                onClick={() => onCopyText(imageRecord.fileId, "图片 ID")}
              >
                复制 File ID
              </button>
              {isDesktop && projectPath && onRevealPath && (
                <button
                  type="button"
                  className="v2-small-btn"
                  onClick={() =>
                    onRevealPath(`${projectPath}/${imageRecord.assetPath}`)
                  }
                >
                  在访达中显示
                </button>
              )}
            </div>
          </>
        )}

        {isHtml && (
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
