import React, { useEffect, useMemo, useState, type ReactNode } from "react";
import {
  getModelDefinition,
  getOptionalProviderDefinition,
} from "../../kernel/generation/providerCatalog";
import type { KernelHttpClient } from "../client/kernelClient";
import type { ImageRecord, ImageRecordMap, SceneElement } from "../client/types";
import {
  copyIcon,
  generateImageIcon,
  revealProjectIcon,
} from "../ui/CoreStudioIcons";
import { DesktopButton } from "../ui/DesktopButton";
import { copy, DESKTOP_LANG_CODE, getOptionalText } from "../ui/copy";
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
  hideShapeTools?: boolean;
  shapeSlotRef: (node: HTMLDivElement | null) => void;
  onCopyText: (text: string, label: string) => void;
  onRevealPath?: (fullPath: string) => void;
  onLocateFileId?: (fileId: string) => void;
  onReuseGeneration?: (record: ImageRecord) => void;
  onSplitOpen: () => void;
  onQuickLook: () => void;
  onClose: () => void;
}

const formatDateTime = (value?: string) => {
  if (!value) return copy.inspector.unknownTime;
  const date = new Date(value);
  return Number.isNaN(date.getTime())
    ? copy.inspector.unknownTime
    : date.toLocaleString(DESKTOP_LANG_CODE);
};

const formatChainDateTime = (value?: string) => {
  if (!value) return copy.inspector.unknownTime;
  const date = new Date(value);
  return Number.isNaN(date.getTime())
    ? copy.inspector.unknownTime
    : date.toLocaleString(DESKTOP_LANG_CODE, {
        year: "numeric",
        month: "numeric",
        day: "numeric",
        hour: "2-digit",
        minute: "2-digit",
      });
};

const formatImageFormat = (mimeType: string) => {
  const subtype = mimeType.split("/")[1]?.split("+")[0]?.trim();
  return subtype ? subtype.toUpperCase().replace("JPG", "JPEG") : mimeType;
};

const getFriendlyModelLabel = (provider?: string, model?: string) => {
  const normalizedModel = model?.trim();
  if (!normalizedModel) return copy.inspector.emptyValue;
  const providerDef = getOptionalProviderDefinition(provider);
  if (!providerDef) return normalizedModel;
  const providerPrefix = `${providerDef.id}/`;
  const catalogModel = normalizedModel.startsWith(providerPrefix)
    ? normalizedModel.slice(providerPrefix.length)
    : normalizedModel;
  return getModelDefinition(providerDef.id, catalogModel).label;
};

const getRecordPromptSummary = (record: ImageRecord) => {
  const prompt = record.prompt?.trim();
  if (prompt) {
    return prompt.length > 48 ? `${prompt.slice(0, 48)}…` : prompt;
  }
  const name = record.fileName?.trim();
  if (name && !/^[a-f0-9-]{20,}(\.[a-z0-9]+)?$/i.test(name)) {
    return name;
  }
  return `图片 ${record.fileId.slice(0, 6)}`;
};

const renderPromptWithClickableRefs = (
  prompt: string,
  refFileIds: readonly string[],
  onLocateFileId?: (fileId: string) => void,
): ReactNode => {
  if (!refFileIds.length) return prompt;
  const nodes: ReactNode[] = [];
  let rest = prompt;
  for (let i = 0; i < refFileIds.length; i += 1) {
    const token = `图${i + 1}`;
    const idx = rest.indexOf(token);
    if (idx < 0) continue;
    const before = rest.slice(0, idx);
    if (before) nodes.push(before);
    const targetFileId = refFileIds[i]!;
    nodes.push(
      onLocateFileId ? (
        <button
          key={`${token}-${i}`}
          type="button"
          className="image-inspector__prompt-reference"
          title={copy.inspector.locateImage}
          onClick={() => onLocateFileId(targetFileId)}
        >
          {token}
        </button>
      ) : (
        <span key={`${token}-${i}`} className="image-inspector__prompt-reference">
          {token}
        </span>
      ),
    );
    rest = rest.slice(idx + token.length);
  }
  if (rest) nodes.push(rest);
  return nodes.length ? nodes : prompt;
};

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
    <section className="image-inspector__group" aria-label="SVG 源码">
      <details className="image-inspector__disclosure">
        <summary>SVG 源码</summary>
        <div className="image-inspector__disclosure-content">
          <div className="image-inspector__section-header">
            <h4>源代码</h4>
            <DesktopButton
              type="button"
              size="small"
              className="image-inspector__copy-button"
              aria-label="复制 SVG 源码"
              title="复制 SVG 源码"
              onClick={() => onCopy(svgText)}
            >
              {copyIcon}
            </DesktopButton>
          </div>
          <pre className="image-inspector__pre">{svgText.slice(0, 4000)}</pre>
        </div>
      </details>
    </section>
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
  hideShapeTools = false,
  shapeSlotRef,
  onCopyText,
  onRevealPath,
  onLocateFileId,
  onReuseGeneration,
  onSplitOpen,
  onQuickLook,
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
  const isSingleMediaCard =
    selectedCount === 1 && (isImage || isHtml || isMd);
  const hasSelection = selectedCount > 0;

  // Generation lineage: ancestors (parentFileId / referenceFileIds) & descendants
  const { ancestors, descendants, orderedRefIds } = useMemo(() => {
    if (!imageRecord) {
      return {
        ancestors: [] as ImageRecord[],
        descendants: [] as ImageRecord[],
        orderedRefIds: [] as string[],
      };
    }
    const ordered: string[] = [];
    const seen = new Set<string>();
    for (const refId of imageRecord.referenceFileIds ?? []) {
      if (!seen.has(refId)) {
        seen.add(refId);
        ordered.push(refId);
      }
    }
    if (imageRecord.parentFileId && !seen.has(imageRecord.parentFileId)) {
      seen.add(imageRecord.parentFileId);
      ordered.push(imageRecord.parentFileId);
    }
    const anc: ImageRecord[] = [];
    for (const id of ordered) {
      if (id !== imageRecord.fileId && allImageRecords[id]) {
        anc.push(allImageRecords[id]);
      }
    }
    const desc = Object.values(allImageRecords)
      .filter(
        (r) =>
          r.fileId !== imageRecord.fileId &&
          (r.parentFileId === imageRecord.fileId ||
            r.referenceFileIds?.includes(imageRecord.fileId)),
      )
      .sort((a, b) => (a.createdAt || "").localeCompare(b.createdAt || ""));
    return { ancestors: anc, descendants: desc, orderedRefIds: ordered };
  }, [allImageRecords, imageRecord]);

  if (!visible) return null;

  return (
    <div className="inspector-sidebar" aria-label={copy.workbench.inspect}>
      {/* For multi-selection or non-media shapes, render Excalidraw editing controls directly at top */}
      {!isSingleMediaCard && (
        <section className="inspector-sidebar__section inspector-sidebar__section--actions">
          <header className="inspector-sidebar__section-header">
            <h3>{copy.elementActions.title}</h3>
          </header>
          <div className="inspector-sidebar__section-body">
            <div ref={shapeSlotRef} />
            {!hasSelection && (
              <p className="inspector-sidebar__empty">
                {copy.inspector.selectElementHint}
              </p>
            )}
          </div>
        </section>
      )}

      {isSingleMediaCard && isImage && imageRecord && onReuseGeneration && imageRecord.prompt && (
        <section className="inspector-sidebar__section inspector-sidebar__reuse-section">
          <DesktopButton
            type="button"
            size="small"
            className="inspector-sidebar__reuse"
            onClick={() => onReuseGeneration(imageRecord)}
          >
            {generateImageIcon}
            <span>{copy.workbench.reuse}</span>
          </DesktopButton>
        </section>
      )}

      {isImage && imageRecord && (
        <section className="image-inspector">
          <div className="image-inspector__scroll">
            {/* Authentic v1 Dominant Color Palette */}
            <ImagePaletteSection
              client={client}
              projectId={projectId}
              fileId={imageRecord.fileId}
              onCopyColor={(hex) => onCopyText(hex, `色号 ${hex}`)}
            />

            {/* Basic Info Group */}
            <section
              className="image-inspector__group"
              aria-label={
                imageRecord.sourceType === "generated"
                  ? copy.inspector.generatedImageTitle
                  : copy.inspector.importedImageTitle
              }
            >
              <h3 className="image-inspector__group-title">
                {imageRecord.sourceType === "generated"
                  ? copy.inspector.generatedImageTitle
                  : copy.inspector.importedImageTitle}
              </h3>

              <dl className="image-inspector__detail-grid">
                <div className="image-inspector__detail-item">
                  <dt>{copy.inspector.size}</dt>
                  <dd>
                    {Math.round(imageRecord.width)} ×{" "}
                    {Math.round(imageRecord.height)}
                  </dd>
                </div>
                <div className="image-inspector__detail-item">
                  <dt>{copy.inspector.format}</dt>
                  <dd>{formatImageFormat(imageRecord.mimeType)}</dd>
                </div>
                <div className="image-inspector__detail-item">
                  <dt>{copy.inspector.createdAt}</dt>
                  <dd>{formatDateTime(imageRecord.createdAt)}</dd>
                </div>
              </dl>

              <details className="image-inspector__disclosure">
                <summary>{copy.inspector.technicalInfo}</summary>
                <div className="image-inspector__disclosure-content">
                  <dl className="image-inspector__detail-grid">
                    <div className="image-inspector__detail-item image-inspector__detail-item--wide">
                      <dt>{copy.inspector.imageId}</dt>
                      <dd className="image-inspector__id-value">
                        <code>{imageRecord.fileId}</code>
                        <DesktopButton
                          type="button"
                          size="small"
                          className="image-inspector__copy-button"
                          aria-label={copy.inspector.copyImageId}
                          title={copy.inspector.copyImageId}
                          onClick={() =>
                            onCopyText(imageRecord.fileId, "图片 ID")
                          }
                        >
                          {copyIcon}
                        </DesktopButton>
                      </dd>
                    </div>
                    {imageRecord.fileName && (
                      <div className="image-inspector__detail-item image-inspector__detail-item--wide">
                        <dt>文件名</dt>
                        <dd>{imageRecord.fileName}</dd>
                      </div>
                    )}
                    {imageRecord.assetPath && (
                      <div className="image-inspector__detail-item image-inspector__detail-item--wide">
                        <dt>路径</dt>
                        <dd className="image-inspector__detail-code">
                          {imageRecord.assetPath}
                        </dd>
                      </div>
                    )}
                    {isDesktop && projectPath && onRevealPath && (
                      <div className="image-inspector__detail-item image-inspector__detail-item--wide">
                        <DesktopButton
                          type="button"
                          size="small"
                          onClick={() =>
                            onRevealPath(`${projectPath}/${imageRecord.assetPath}`)
                          }
                        >
                          {revealProjectIcon}
                          <span>在访达中显示</span>
                        </DesktopButton>
                      </div>
                    )}
                  </dl>
                </div>
              </details>
            </section>

            {/* Generation Info Group */}
            {(imageRecord.prompt ||
              imageRecord.model ||
              imageRecord.sourceType === "generated") && (
              <section
                className="image-inspector__group image-inspector__generation"
                aria-label={copy.inspector.generationInfo}
              >
                <h3 className="image-inspector__group-title">
                  {copy.inspector.generationInfo}
                </h3>

                {imageRecord.prompt && (
                  <section className="image-inspector__prompt-section">
                    <div className="image-inspector__section-header">
                      <h4>{copy.inspector.prompt}</h4>
                      <DesktopButton
                        type="button"
                        size="small"
                        className="image-inspector__copy-button"
                        aria-label={copy.inspector.copyPrompt}
                        title={copy.inspector.copyPrompt}
                        onClick={() =>
                          onCopyText(imageRecord.prompt!, "提示词")
                        }
                      >
                        {copyIcon}
                      </DesktopButton>
                    </div>
                    <div className="image-inspector__prompt-body">
                      <p className="image-inspector__prompt-text">
                        {renderPromptWithClickableRefs(
                          getOptionalText(imageRecord.prompt),
                          orderedRefIds,
                          onLocateFileId,
                        )}
                      </p>
                    </div>
                  </section>
                )}

                <dl className="image-inspector__detail-grid image-inspector__metadata">
                  {imageRecord.model && (
                    <div className="image-inspector__detail-item">
                      <dt>{copy.inspector.model}</dt>
                      <dd className="image-inspector__detail-value">
                        {getFriendlyModelLabel(
                          imageRecord.provider,
                          imageRecord.model,
                        )}
                      </dd>
                    </div>
                  )}
                  {imageRecord.seed != null && (
                    <div className="image-inspector__detail-item">
                      <dt>{copy.inspector.seed}</dt>
                      <dd className="image-inspector__detail-value">
                        {imageRecord.seed}
                      </dd>
                    </div>
                  )}
                  {imageRecord.negativePrompt && (
                    <div className="image-inspector__detail-item image-inspector__detail-item--wide">
                      <dt>{copy.inspector.negativePrompt}</dt>
                      <dd className="image-inspector__detail-value">
                        {imageRecord.negativePrompt}
                      </dd>
                    </div>
                  )}
                </dl>
              </section>
            )}

            {/* Authentic v1 Vertical Lineage Timeline */}
            {(ancestors.length > 0 || descendants.length > 0) && (
              <section
                className="image-inspector__group image-inspector__chain"
                aria-label={copy.inspector.chainTitle}
              >
                <h3 className="image-inspector__group-title">
                  {copy.inspector.chainTitle}
                </h3>
                <ol className="image-inspector__chain-list">
                  {ancestors.map((anc) => (
                    <li key={anc.fileId} className="image-inspector__chain-item">
                      <span
                        className="image-inspector__chain-marker"
                        aria-hidden="true"
                      />
                      <button
                        type="button"
                        className="image-inspector__chain-content image-inspector__chain-button"
                        onClick={() => onLocateFileId?.(anc.fileId)}
                      >
                        <span className="image-inspector__chain-heading">
                          <span className="image-inspector__chain-label">
                            参考来源
                          </span>
                          <time className="image-inspector__chain-time">
                            {formatChainDateTime(anc.createdAt)}
                          </time>
                        </span>
                        <span className="image-inspector__chain-summary">
                          {getRecordPromptSummary(anc)}
                        </span>
                      </button>
                    </li>
                  ))}
                  <li className="image-inspector__chain-item image-inspector__chain-item--current">
                    <span
                      className="image-inspector__chain-marker"
                      aria-hidden="true"
                    />
                    <span className="image-inspector__chain-content">
                      <span className="image-inspector__chain-heading">
                        <span className="image-inspector__chain-label">
                          {copy.inspector.currentImage}
                        </span>
                        <time className="image-inspector__chain-time">
                          {formatChainDateTime(imageRecord.createdAt)}
                        </time>
                      </span>
                      <span className="image-inspector__chain-summary">
                        {getRecordPromptSummary(imageRecord)}
                      </span>
                    </span>
                  </li>
                </ol>

                {descendants.length > 0 && (
                  <div className="image-inspector__chain-group">
                    <p className="image-inspector__chain-group-title">
                      {copy.inspector.descendantImages}
                    </p>
                    <ol className="image-inspector__chain-list image-inspector__chain-list--descendants">
                      {descendants.map((desc) => (
                        <li
                          key={desc.fileId}
                          className="image-inspector__chain-item"
                        >
                          <span
                            className="image-inspector__chain-marker"
                            aria-hidden="true"
                          />
                          <button
                            type="button"
                            className="image-inspector__chain-content image-inspector__chain-button"
                            onClick={() => onLocateFileId?.(desc.fileId)}
                          >
                            <span className="image-inspector__chain-heading">
                              <span className="image-inspector__chain-label">
                                衍生图
                              </span>
                              <time className="image-inspector__chain-time">
                                {formatChainDateTime(desc.createdAt)}
                              </time>
                            </span>
                            <span className="image-inspector__chain-summary">
                              {getRecordPromptSummary(desc)}
                            </span>
                          </button>
                        </li>
                      ))}
                    </ol>
                  </div>
                )}
              </section>
            )}

            {imageRecord.mimeType === "image/svg+xml" && (
              <SvgSourceSection
                client={client}
                projectId={projectId}
                fileId={imageRecord.fileId}
                onCopy={(svg) => onCopyText(svg, "SVG 源码")}
              />
            )}
          </div>
        </section>
      )}

      {isHtml && element && (
        <section className="image-inspector">
          <div className="image-inspector__scroll">
            <section className="image-inspector__group">
              <h3 className="image-inspector__group-title">
                {String(element.customData?.presentationName || "HTML 演示")}
              </h3>
              <dl className="image-inspector__detail-grid">
                <div className="image-inspector__detail-item">
                  <dt>类型</dt>
                  <dd>沙箱 HTML 演示卡</dd>
                </div>
                <div className="image-inspector__detail-item">
                  <dt>尺寸</dt>
                  <dd>
                    {Math.round(element.width)} × {Math.round(element.height)}
                  </dd>
                </div>
                {typeof element.customData?.size === "number" && (
                  <div className="image-inspector__detail-item">
                    <dt>体积</dt>
                    <dd>{(element.customData.size / 1024).toFixed(1)} KB</dd>
                  </div>
                )}
              </dl>
            </section>
          </div>
        </section>
      )}

      {isSingleMediaCard && isMd && element && (
        <section className="image-inspector">
          <div className="image-inspector__scroll">
            <section className="image-inspector__group">
              <h3 className="image-inspector__group-title">
                {String(element.customData?.title || "Markdown 笔记")}
              </h3>
              <dl className="image-inspector__detail-grid">
                <div className="image-inspector__detail-item">
                  <dt>类型</dt>
                  <dd>可编辑 Markdown 笔记卡</dd>
                </div>
                <div className="image-inspector__detail-item">
                  <dt>提示</dt>
                  <dd>双击卡片或点击上方悬浮栏编辑按钮即可进入编辑模式</dd>
                </div>
              </dl>
            </section>
          </div>
        </section>
      )}

      {/* Authentic v1 collapsible "元素操作" section (Crop, Roundness, Opacity, Layers, Delete) for single image/HTML/MD cards */}
      {isSingleMediaCard && !hideShapeTools && (
        <section className="inspector-sidebar__section inspector-sidebar__section--tools">
          <details className="image-inspector__disclosure inspector-sidebar__tools" open>
            <summary>{copy.elementActions.title}</summary>
            <div className="inspector-sidebar__tools-body">
              <div ref={shapeSlotRef} />
            </div>
          </details>
        </section>
      )}
    </div>
  );
};
