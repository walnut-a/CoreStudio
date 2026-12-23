import { cardOf } from "../../kernel/cards";
import { coverKey, saveCover } from "../ui/ProjectCover";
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
import { copy, DESKTOP_LANG_CODE } from "../ui/copy";
import { readImagePalette } from "./imageColors";
import { AssetThumb } from "./AssetThumb";
import { generationLineage, referenceIds } from "./generationHistory";
import "../canvas/SelectionPopover.css";
import "./ImagePalette.css";
import "./ImageInspector.css";

interface ImageInfoProps {
  client: KernelHttpClient;
  projectId: string;
  imageRecord: ImageRecord;
  allImageRecords: ImageRecordMap;
  projectPath?: string;
  isDesktop: boolean;
  onCopyText: (text: string, label: string) => void;
  onRevealPath?: (fullPath: string) => void;
  onLocateFileId?: (fileId: string) => void;
  onReuseGeneration?: (record: ImageRecord) => void;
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

function RecordThumb({ record, client, projectId }: Pick<ImageInfoProps, "client" | "projectId"> & { record: ImageRecord }) {
  return <AssetThumb client={client} projectId={projectId} fileId={record.fileId}
    source="canvas" revision={record.contentHash} alt={getRecordPromptSummary(record)} />;
}

export function ImageInfoCard(props: ImageInfoProps) {
  const { client, projectId, imageRecord: record, onReuseGeneration, onLocateFileId } = props;
  const [copyStatus, setCopyStatus] = useState("");
  const copyTimer = React.useRef<number | undefined>(undefined);
  useEffect(() => {
    setCopyStatus("");
    return () => window.clearTimeout(copyTimer.current);
  }, [record.fileId]);
  const onCopyText = async (text: string, label: string) => {
    try { await props.onCopyText(text, label); setCopyStatus(`已复制${label}`); }
    catch { setCopyStatus("复制失败，请重试"); }
    window.clearTimeout(copyTimer.current);
    copyTimer.current = window.setTimeout(() => setCopyStatus(""), 1400);
  };
  const [expanded, setExpanded] = useState(false);
  const prompt = record.prompt;
  const [historyFile, setHistoryFile] = useState<string>();
  const showHistory = historyFile === record.fileId;
  const refs = referenceIds(record);
  const lineage = useMemo(() => generationLineage(props.allImageRecords, record), [props.allImageRecords, record]);
  const count = lineage.ancestors.length + lineage.descendants.length;
  const [openedFile, setOpenedFile] = useState<string>();
  const card = React.useRef<HTMLDivElement>(null);
  React.useLayoutEffect(() => {
    const scroller = card.current?.closest(".selection-popover");
    if (scroller) scroller.scrollTop = 0;
  }, [record.fileId, showHistory]);
  useEffect(() => setHistoryFile(undefined), [record.fileId]);
  if (showHistory) return (
    <div ref={card} className="hud-image-info">
      <header>
        <button type="button" onClick={() => setHistoryFile(undefined)}>← 图片信息</button>
        <strong>生成脉络</strong>
      </header>
      <Lineage {...props} {...lineage} />
    </div>
  );
  return (
    <div ref={card} className="hud-image-info" data-expanded={expanded} key={record.fileId}>
      {copyStatus && <span className="info-copy-status" role="status">{copyStatus}</span>}
      <header>
        <strong>{record.sourceType === "generated" ? copy.inspector.generatedImageTitle : copy.inspector.importedImageTitle}</strong>
        <button type="button" aria-expanded={expanded} onClick={() => {
          setOpenedFile(record.fileId);
          setExpanded(!expanded);
        }}>
          {expanded ? "收起信息" : "更多信息"}
          <svg width="14" height="14" viewBox="0 0 16 16" fill="none" aria-hidden="true">
            <path d="m4 6 4 4 4-4" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
          </svg>
        </button>
      </header>
      <small>{Math.round(record.width)} × {Math.round(record.height)} · {formatImageFormat(record.mimeType)}</small>
      <ImagePaletteSection key={record.fileId} client={client} projectId={projectId} fileId={record.fileId}
        onCopyColor={(hex) => onCopyText(hex, `色号 ${hex}`)} />
      {prompt?.trim() && (
        <div className="hud-image-info__prompt">
          <span><strong>提示词</strong>{expanded ? renderPromptWithClickableRefs(prompt, refs, onLocateFileId) : prompt}</span>
          <button type="button" title="复制完整提示词" aria-label="复制完整提示词"
            onClick={() => onCopyText(prompt, "提示词")}>{copyIcon}</button>
        </div>
      )}
      {refs.length > 0 && (
        <div className="hud-image-info__references">
          <strong>参考图片</strong>
          <div>{refs.map((id, index) => {
            const ref = props.allImageRecords[id];
            const title = ref ? `图${index + 1} · ${getRecordPromptSummary(ref)}` : `图${index + 1} · 缺少记录`;
            return <button key={id} type="button" title={title} aria-label={title}
              disabled={!ref || !onLocateFileId} onClick={() => onLocateFileId?.(id)}>
              {ref ? <RecordThumb record={ref} client={client} projectId={projectId} /> : `图${index + 1}`}
            </button>;
          })}</div>
        </div>
      )}
      {prompt?.trim() && onReuseGeneration && (
        <DesktopButton type="button" size="small" onClick={() => onReuseGeneration(record)}>
          {generateImageIcon}<span>{copy.workbench.reuse}</span>
        </DesktopButton>
      )}
      {(count > 0 || record.sourceType === "generated") && (
        <button type="button" className="hud-image-info__history" onClick={() => setHistoryFile(record.fileId)}>
          生成脉络 <span>{count ? `${count} 张关联图` : "当前图片"} ›</span>
        </button>
      )}
      <div className="hud-image-info__expand" aria-hidden={!expanded}>
        <div>{(expanded || openedFile === record.fileId) && <ImageDetails {...props} onCopyText={onCopyText} />}</div>
      </div>
    </div>
  );
}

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

function ImageDetails({ client, projectId, imageRecord, projectPath,
  isDesktop, onCopyText, onRevealPath }: ImageInfoProps) {
  const [coverStatus, setCoverStatus] = useState("");
  useEffect(() => setCoverStatus(""), [imageRecord.fileId]);

  return (
    <div className="hud-image-info__details">
            <section className="image-inspector__group hud-image-info__file">
              <dl className="image-inspector__detail-grid">
                <div className="image-inspector__detail-item">
                  <dt>{copy.inspector.createdAt}</dt>
                  <dd>{formatDateTime(imageRecord.createdAt)}</dd>
                </div>
              </dl>

              {isDesktop && projectPath && <button type="button" className="hud-lineage-reuse"
                onClick={async () => {
                  try {
                    await saveCover(coverKey(projectPath, projectId), { client, projectId }, [{ fileId: imageRecord.fileId, revision: imageRecord.contentHash }], true);
                    setCoverStatus("已设为项目封面");
                  } catch { setCoverStatus("设置失败，点击重试"); }
                }}>{coverStatus || "设为项目封面"}</button>}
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
            {(imageRecord.model || imageRecord.seed != null || imageRecord.negativePrompt) && (
              <section
                className="image-inspector__group image-inspector__generation"
                aria-label={copy.inspector.generationInfo}
              >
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

      {imageRecord.mimeType === "image/svg+xml" && (
        <SvgSourceSection client={client} projectId={projectId} fileId={imageRecord.fileId}
          onCopy={(svg) => onCopyText(svg, "SVG 源码")} />
      )}
    </div>
  );
}

function Lineage({ client, projectId, imageRecord, ancestors, descendants, onLocateFileId, onReuseGeneration }: ImageInfoProps & ReturnType<typeof generationLineage>) {
  const reuse = (record: ImageRecord) => record.prompt?.trim() && onReuseGeneration && (
    <button type="button" className="hud-lineage-reuse" onClick={() => onReuseGeneration(record)}>从此版再生成</button>
  );
  return (
              <section className="image-inspector__chain" aria-label="生成脉络">
                <ol className="image-inspector__chain-list">
                  {ancestors.map(({ record: anc, depth }) => (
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
                            {depth === 1 ? "参考来源" : `上游 ${depth} 代`}
                          </span>
                          <time className="image-inspector__chain-time">
                            {formatChainDateTime(anc.createdAt)}
                          </time>
                        </span>
                        <RecordThumb record={anc} client={client} projectId={projectId} />
                        <span className="image-inspector__chain-summary">{getRecordPromptSummary(anc)}</span>
                      </button>
                      {reuse(anc)}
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
                      <RecordThumb record={imageRecord} client={client} projectId={projectId} />
                      <span className="image-inspector__chain-summary">{getRecordPromptSummary(imageRecord)}</span>
                    </span>
                    {reuse(imageRecord)}
                  </li>
                </ol>

                {descendants.length > 0 && (
                  <div className="image-inspector__chain-group">
                    <p className="image-inspector__chain-group-title">
                      {copy.inspector.descendantImages}
                    </p>
                    <ol className="image-inspector__chain-list image-inspector__chain-list--descendants">
                      {descendants.map(({ record: desc, depth }) => (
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
                                {depth === 1 ? "衍生图" : `下游 ${depth} 代`}
                              </span>
                              <time className="image-inspector__chain-time">
                                {formatChainDateTime(desc.createdAt)}
                              </time>
                            </span>
                            <RecordThumb record={desc} client={client} projectId={projectId} />
                            <span className="image-inspector__chain-summary">{getRecordPromptSummary(desc)}</span>
                          </button>
                          {reuse(desc)}
                        </li>
                      ))}
                    </ol>
                  </div>
                )}
              </section>
  );
}

export function InspectorPanel({ element, shapeSlotRef }: {
  element: SceneElement;
  shapeSlotRef: (node: HTMLDivElement | null) => void;
}) {
  const card = cardOf(element);
  return (
    <div className="inspector-sidebar" aria-label={copy.workbench.inspect}>
      {card?.kind === "html" && (
        <section className="image-inspector">
          <div className="image-inspector__scroll">
            <section className="image-inspector__group">
              <h3 className="image-inspector__group-title">
                {card.title}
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

      {(card?.kind === "markdown" || card?.kind === "text") && (
        <section className="image-inspector">
          <div className="image-inspector__scroll">
            <section className="image-inspector__group">
              <h3 className="image-inspector__group-title">
                {card.title}
              </h3>
              <dl className="image-inspector__detail-grid">
                <div className="image-inspector__detail-item">
                  <dt>类型</dt>
                  <dd>{card.attachment ? "项目附件" : card.kind === "text" ? "纯文本" : "Markdown 笔记"}</dd>
                </div>
                <div className="image-inspector__detail-item">
                  <dt>提示</dt>
                  <dd>{card.assetRef || card.attachment ? "文件预览，只读" : "双击卡片或点击上方悬浮栏编辑按钮即可进入编辑模式"}</dd>
                </div>
              </dl>
            </section>
          </div>
        </section>
      )}

      {card && (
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
