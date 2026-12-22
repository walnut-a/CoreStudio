import React, { useEffect, useMemo, useState } from "react";
import type { KernelHttpClient } from "../client/kernelClient";
import type { ImageRecord, ImageRecordMap, SceneElement } from "../client/types";
import {
  closeIcon,
  copyIcon,
  generateImageIcon,
  locateImageIcon,
  openAlongsideIcon,
  quickLookIcon,
  revealProjectIcon,
} from "../ui/CoreStudioIcons";
import { copy } from "../ui/copy";
import { readImagePalette } from "./imageColors";
import "./ImagePalette.css";
import "./ImageInspector.css";

export interface InspectorPanelProps {
  visible: boolean;
  client: KernelHttpClient;
  projectId: string;
  element: SceneElement | null;
  imageRecord: ImageRecord | null;
  allImageRecords: ImageRecordMap;
  selectedCount: number;
  projectPath?: string;
  isDesktop: boolean;
  shapeSlotRef: (node: HTMLDivElement | null) => void;
  onCopyText: (text: string, label: string) => void;
  onRevealPath?: (fullPath: string) => void;
  onLocateFileId?: (fileId: string) => void;
  onReuseGeneration?: (record: ImageRecord) => void;
  onSplitOpen: () => void;
  onQuickLook: () => void;
  onClose: () => void;
}

const ImagePaletteSection: React.FC<{
  client: KernelHttpClient;
  projectId: string;
  fileId: string;
  onCopyColor: (hex: string) => void;
}> = ({ client, projectId, fileId, onCopyColor }) => {
  const [palette, setPalette] = useState<string[] | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let cancelled = false;
    let objUrl: string | null = null;
    setPalette(null);
    setFailed(false);
    void (async () => {
      try {
        const { blob } = await client.fetchAssetBlob(projectId, fileId, "thumb");
        if (cancelled) return;
        objUrl = URL.createObjectURL(blob);
        const img = new Image();
        img.decoding = "async";
        img.onload = () => {
          if (cancelled) return;
          try {
            setPalette(readImagePalette(img));
          } catch {
            setFailed(true);
          }
          if (objUrl) URL.revokeObjectURL(objUrl);
          objUrl = null;
        };
        img.onerror = () => {
          if (!cancelled) setFailed(true);
          if (objUrl) URL.revokeObjectURL(objUrl);
          objUrl = null;
        };
        img.src = objUrl;
      } catch {
        if (!cancelled) setFailed(true);
      }
    })();
    return () => {
      cancelled = true;
      if (objUrl) URL.revokeObjectURL(objUrl);
    };
  }, [client, fileId, projectId]);

  return (
    <section className="image-palette" aria-label={copy.imageColors.palette}>
      <h3>{copy.imageColors.palette}</h3>
      {palette?.length ? (
        <div className="image-palette__swatches">
          {palette.map((hex) => (
            <button
              key={hex}
              type="button"
              className="image-palette__swatch"
              title={`点击复制 ${hex}`}
              aria-label={copy.imageColors.copyColor(hex)}
              style={{ backgroundColor: hex }}
              onClick={() => onCopyColor(hex)}
            />
          ))}
        </div>
      ) : (
        <p role="status">
          {failed
            ? copy.imageColors.paletteFailed
            : palette
            ? copy.imageColors.paletteEmpty
            : copy.imageColors.paletteLoading}
        </p>
      )}
    </section>
  );
};

const SvgSourceSection: React.FC<{
  client: KernelHttpClient;
  projectId: string;
  fileId: string;
  onCopy: (svg: string) => void;
}> = ({ client, projectId, fileId, onCopy }) => {
  const [svgText, setSvgText] = useState<string | null>(null);
  const [expanded, setExpanded] = useState(false);

  useEffect(() => {
    let cancelled = false;
    setSvgText(null);
    void client
      .fetchAssetBlob(projectId, fileId, "original")
      .then(({ blob }) => blob.text())
      .then((text) => {
        if (!cancelled) setSvgText(text);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [client, fileId, projectId]);

  if (!svgText) return null;

  return (
    <div className="v2-inspector__section">
      <div className="v2-inspector__section-head">
        <span>SVG 源码</span>
        <div>
          <button
            type="button"
            className="v2-link-btn"
            onClick={() => setExpanded((v) => !v)}
          >
            {expanded ? "收起" : "展开"}
          </button>
          <button
            type="button"
            className="v2-link-btn"
            onClick={() => onCopy(svgText)}
          >
            复制
          </button>
        </div>
      </div>
      {expanded && <pre className="v2-svg-code">{svgText.slice(0, 4000)}</pre>}
    </div>
  );
};

export const InspectorPanel: React.FC<InspectorPanelProps> = ({
  visible,
  client,
  projectId,
  element,
  imageRecord,
  allImageRecords,
  selectedCount,
  projectPath,
  isDesktop,
  shapeSlotRef,
  onCopyText,
  onRevealPath,
  onLocateFileId,
  onReuseGeneration,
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

  // Generation lineage: ancestors (parentFileId / referenceFileIds) & descendants
  const { ancestors, descendants } = useMemo(() => {
    if (!imageRecord) return { ancestors: [] as ImageRecord[], descendants: [] as ImageRecord[] };
    const ancIds = new Set<string>();
    if (imageRecord.parentFileId) ancIds.add(imageRecord.parentFileId);
    for (const refId of imageRecord.referenceFileIds ?? []) ancIds.add(refId);
    const anc: ImageRecord[] = [];
    for (const id of ancIds) {
      if (id !== imageRecord.fileId && allImageRecords[id]) {
        anc.push(allImageRecords[id]);
      }
    }
    const desc = Object.values(allImageRecords).filter(
      (r) =>
        r.fileId !== imageRecord.fileId &&
        (r.parentFileId === imageRecord.fileId ||
          r.referenceFileIds?.includes(imageRecord.fileId)),
    );
    return { ancestors: anc, descendants: desc };
  }, [allImageRecords, imageRecord]);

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

        {!hasSelection && (
          <p className="v2-muted">在画布上选中图片、卡片或图形即可查看与编辑属性。</p>
        )}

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
            {/* Authentic v1 Dominant Color Palette Extraction */}
            <ImagePaletteSection
              client={client}
              projectId={projectId}
              fileId={imageRecord.fileId}
              onCopyColor={(hex) => onCopyText(hex, `色号 ${hex}`)}
            />

            <dl className="v2-meta-list">
              <div>
                <dt>尺寸</dt>
                <dd>
                  {Math.round(imageRecord.width)} × {Math.round(imageRecord.height)} px
                </dd>
              </div>
              <div>
                <dt>格式</dt>
                <dd>{imageRecord.mimeType}</dd>
              </div>
              {imageRecord.provider && (
                <div>
                  <dt>服务</dt>
                  <dd>{imageRecord.provider}</dd>
                </div>
              )}
              {imageRecord.model && (
                <div>
                  <dt>模型</dt>
                  <dd>{imageRecord.model}</dd>
                </div>
              )}
              {imageRecord.sourceType && (
                <div>
                  <dt>来源</dt>
                  <dd>
                    {imageRecord.sourceType === "generated" ? "AI 生成" : "本地导入"}
                  </dd>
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
                {onReuseGeneration && (
                  <button
                    type="button"
                    className="v2-small-btn v2-btn-with-icon v2-reuse-btn"
                    onClick={() => onReuseGeneration(imageRecord)}
                  >
                    {generateImageIcon}
                    <span>复用参数重新生成</span>
                  </button>
                )}
              </div>
            )}

            {/* Generation Lineage: Ancestors & Descendants */}
            {(ancestors.length > 0 || descendants.length > 0) && (
              <div className="v2-inspector__section">
                {ancestors.length > 0 && (
                  <div className="v2-lineage-group">
                    <div className="v2-inspector__section-head">
                      <span>参考来源 ({ancestors.length})</span>
                    </div>
                    <div className="v2-lineage-list">
                      {ancestors.map((rec) => (
                        <button
                          key={rec.fileId}
                          type="button"
                          className="v2-lineage-chip"
                          onClick={() => onLocateFileId?.(rec.fileId)}
                        >
                          {locateImageIcon}
                          <span>{rec.fileName || rec.fileId.slice(0, 8)}</span>
                        </button>
                      ))}
                    </div>
                  </div>
                )}
                {descendants.length > 0 && (
                  <div className="v2-lineage-group">
                    <div className="v2-inspector__section-head">
                      <span>衍生生成 ({descendants.length})</span>
                    </div>
                    <div className="v2-lineage-list">
                      {descendants.map((rec) => (
                        <button
                          key={rec.fileId}
                          type="button"
                          className="v2-lineage-chip"
                          onClick={() => onLocateFileId?.(rec.fileId)}
                        >
                          {locateImageIcon}
                          <span>{rec.fileName || rec.fileId.slice(0, 8)}</span>
                        </button>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            )}

            {imageRecord.mimeType === "image/svg+xml" && (
              <SvgSourceSection
                client={client}
                projectId={projectId}
                fileId={imageRecord.fileId}
                onCopy={(svg) => onCopyText(svg, "SVG 源码")}
              />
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
              <dd>可编辑 Markdown 笔记卡（双击卡片或点 HUD 编辑）</dd>
            </div>
          </dl>
        )}
      </div>
    </aside>
  );
};
