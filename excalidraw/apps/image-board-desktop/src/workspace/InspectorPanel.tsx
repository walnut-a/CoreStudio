import type { SceneItem } from "../../kernel/sceneModel";
import { coverKey, ProjectCoverContext, loadProjectCovers, usePinnedCover } from "../ui/ProjectCover";
import React, { useEffect, useMemo, useState, type ReactNode } from "react";
import {
  getModelDefinition,
  getOptionalProviderDefinition,
} from "../../kernel/generation/providerCatalog";
import type { KernelHttpClient } from "../client/kernelClient";
import type { ImageRecord, ImageRecordMap } from "../client/types";
import {
  copyIcon,
  generateImageIcon,
  revealProjectIcon,
} from "../ui/CoreStudioIcons";
import { DesktopButton } from "../ui/DesktopButton";
import { copy, DESKTOP_LANG_CODE, formatFileSize } from "../ui/copy";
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
  return copy.inspector.imageName(record.fileId.slice(0, 6));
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
              title={copy.imageColors.copyColor(hex)}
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
    try { await props.onCopyText(text, label); setCopyStatus(copy.workbench.copySucceeded(label)); }
    catch { setCopyStatus(copy.workbench.copyFailed); }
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
        <button type="button" onClick={() => setHistoryFile(undefined)}>← {copy.inspector.title}</button>
        <strong>{copy.inspector.generatedHistory}</strong>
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
          {expanded ? copy.inspector.lessInfo : copy.inspector.moreInfo}
          <svg width="14" height="14" viewBox="0 0 16 16" fill="none" aria-hidden="true">
            <path d="m4 6 4 4 4-4" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
          </svg>
        </button>
      </header>
      <small>{Math.round(record.width)} × {Math.round(record.height)} · {formatImageFormat(record.mimeType)}</small>
      <ImagePaletteSection key={record.fileId} client={client} projectId={projectId} fileId={record.fileId}
        onCopyColor={(hex) => onCopyText(hex, copy.workbench.colorLabel(hex))} />
      {prompt?.trim() && (
        <div className="hud-image-info__prompt">
          <span><strong>{copy.inspector.prompt}</strong>{expanded ? renderPromptWithClickableRefs(prompt, refs, onLocateFileId) : prompt}</span>
          <button type="button" title={copy.inspector.copyFullPrompt} aria-label={copy.inspector.copyFullPrompt}
            onClick={() => onCopyText(prompt, copy.inspector.prompt)}>{copyIcon}</button>
        </div>
      )}
      {refs.length > 0 && (
        <div className="hud-image-info__references">
          <strong>{copy.inspector.refImages}</strong>
          <div>{refs.map((id, index) => {
            const ref = props.allImageRecords[id];
            const title = `${copy.inspector.ref(index + 1)} · ${ref ? getRecordPromptSummary(ref) : copy.inspector.missingImage}`;
            return <button key={id} type="button" title={title} aria-label={title}
              disabled={!ref || !onLocateFileId} onClick={() => onLocateFileId?.(id)}>
              {ref ? <RecordThumb record={ref} client={client} projectId={projectId} /> : copy.inspector.ref(index + 1)}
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
          {copy.inspector.generatedHistory} <span>{count ? copy.inspector.relatedImages(count) : copy.inspector.currentImage} ›</span>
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
    <section className="image-inspector__group" aria-label={copy.inspector.svgCode}>
      <details className="image-inspector__disclosure">
        <summary>{copy.inspector.svgCode}</summary>
        <div className="image-inspector__disclosure-content">
          <div className="image-inspector__section-header">
            <h4>{copy.inspector.sourceCode}</h4>
            <DesktopButton
              type="button"
              size="small"
              className="image-inspector__copy-button"
              aria-label={copy.inspector.copySvg}
              title={copy.inspector.copySvg}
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

function ImageDetails({
  client, projectId, imageRecord, projectPath, isDesktop, onCopyText, onRevealPath,
}: ImageInfoProps) {
  const projectKey = React.useContext(ProjectCoverContext) ?? (projectPath && coverKey(projectPath, projectId));
  const isCover = usePinnedCover(isDesktop ? projectKey : undefined) === imageRecord.fileId;
  const [coverStatus, setCoverStatus] = useState<"busy" | "error">();
  useEffect(() => setCoverStatus(undefined), [imageRecord.fileId]);

  const setCover = async (event: React.MouseEvent<HTMLButtonElement>) => {
    if (!projectKey || coverStatus === "busy") return;
    const doc = event.currentTarget.ownerDocument;
    setCoverStatus("busy");
    try {
      const { pinCover, refreshCover } = await loadProjectCovers();
      if (isCover) {
        await refreshCover(projectKey, { client, projectId }, doc, { reset: true });
      } else {
        await pinCover(projectKey, { client, projectId }, imageRecord.fileId);
      }
      setCoverStatus(undefined);
    } catch {
      setCoverStatus("error");
    }
  };

  return (
    <div className="hud-image-info__details">
      <section className="image-inspector__group hud-image-info__file">
        <dl className="image-inspector__detail-grid">
          {imageRecord.fileName && (
            <div className="image-inspector__detail-item">
              <dt>{copy.inspector.fileName}</dt>
              <dd className="hud-file-value" title={imageRecord.fileName}>{imageRecord.fileName}</dd>
            </div>
          )}
          <div className="image-inspector__detail-item">
            <dt>{copy.inspector.createdAt}</dt>
            <dd title={formatDateTime(imageRecord.createdAt)}>{formatChainDateTime(imageRecord.createdAt)}</dd>
          </div>
          {imageRecord.assetPath && (
            <div className="image-inspector__detail-item">
              <dt>{copy.inspector.assetPath}</dt>
              <dd className="image-inspector__id-value">
                <span className="hud-file-value" title={imageRecord.assetPath}>{imageRecord.assetPath}</span>
                {isDesktop && projectPath && onRevealPath && (
                  <DesktopButton
                    size="small"
                    className="image-inspector__copy-button"
                    title={copy.workbench.showInFinder}
                    aria-label={copy.workbench.showInFinder}
                    onClick={() => onRevealPath(`${projectPath}/${imageRecord.assetPath}`)}
                  >
                    {revealProjectIcon}
                  </DesktopButton>
                )}
              </dd>
            </div>
          )}
          <div className="image-inspector__detail-item">
            <dt>{copy.inspector.imageId}</dt>
            <dd className="image-inspector__id-value">
              <code title={imageRecord.fileId}>{imageRecord.fileId}</code>
              <DesktopButton
                size="small"
                className="image-inspector__copy-button"
                aria-label={copy.inspector.copyImageId}
                title={copy.inspector.copyImageId}
                onClick={() => onCopyText(imageRecord.fileId, copy.inspector.imageId)}
              >
                {copyIcon}
              </DesktopButton>
            </dd>
          </div>
        </dl>
        {isDesktop && projectKey && (
          <DesktopButton size="small" disabled={coverStatus === "busy"} onClick={setCover}>
            {coverStatus === "error" ? copy.inspector.retryCover
              : isCover ? copy.inspector.resetCover : copy.inspector.cover}
          </DesktopButton>
        )}
      </section>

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
          onCopy={(svg) => onCopyText(svg, copy.inspector.svgCode)} />
      )}
    </div>
  );
}

function Lineage({ client, projectId, imageRecord, ancestors, descendants, onLocateFileId, onReuseGeneration }: ImageInfoProps & ReturnType<typeof generationLineage>) {
  const reuse = (record: ImageRecord) => record.prompt?.trim() && onReuseGeneration && (
    <button type="button" className="hud-lineage-reuse" onClick={() => onReuseGeneration(record)}>{copy.inspector.reuseVersion}</button>
  );
  return (
              <section className="image-inspector__chain" aria-label={copy.inspector.generatedHistory}>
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
                            {copy.inspector.upstream(depth)}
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
                                {copy.inspector.downstream(depth)}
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
  element: Exclude<SceneItem, { kind: "image" }>;
  shapeSlotRef: (node: HTMLDivElement | null) => void;
}) {
  const card = element;
  return (
    <div className="inspector-sidebar" aria-label={copy.workbench.inspect}>
      {card?.kind === "html" && (
        <header className="inspector-sidebar__html">
          <h3 className="image-inspector__group-title" title={card.title}>{card.title}</h3>
          <span>
            HTML · {Math.round(element.width)} × {Math.round(element.height)}
            {typeof element.size === "number" && ` · ${formatFileSize(element.size)}`}
          </span>
        </header>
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
                  <dt>{copy.linked.type}</dt>
                  <dd>{card.attachment ? copy.inspector.attachment : card.kind === "text" ? copy.inspector.plainText : copy.inspector.markdown}</dd>
                </div>
                <div className="image-inspector__detail-item">
                  <dt>{copy.inspector.hint}</dt>
                  <dd>{card.assetRef || card.attachment ? copy.inspector.readOnly : copy.inspector.editHint}</dd>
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
