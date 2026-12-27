import React, { useEffect, useMemo, useRef, useState } from "react";
import type {
  GenerationJob,
  StartGenerationInput,
} from "../../kernel/generation/engine";
import { getCompactModelLabel } from "../../kernel/generation/providerCatalog";
import type {
  GenerationPromptPart,
  GenerationPromptReferencePayload,
  GenerationReferencePayload,
  ProviderId,
} from "../../kernel/generation/providerTypes";
import type { ProviderConfigSnapshot } from "../../kernel/generation/settingsStore";
import type { KernelHttpClient } from "../client/kernelClient";
import type { ImageCrop, ImageRecordMap } from "../client/types";
import {
  closeIcon,
  generateImageIcon,
  sendIcon,
  settingsSlidersIcon,
} from "../ui/CoreStudioIcons";
import { loadThumbnail } from "../workspace/AssetThumb";
import { DesktopButton } from "../ui/DesktopButton";
import { DesktopSelect } from "../ui/DesktopSelect";
import { copy, getProviderLabel } from "../ui/copy";
import {
  InlinePromptEditor,
  type InlinePromptEditorHandle,
} from "./InlinePromptEditor";
import "./CanvasGenerationPanel.css";
import "./GenerateImageDialog.css";

export interface GenerationReuseDraft {
  seq: number;
  prompt: string;
  provider?: ProviderId;
  model?: string;
  referenceFileIds?: string[];
  referenceCrops?: StartGenerationInput["referenceCrops"];
  negativePrompt?: string;
  aspectRatio?: string;
  resolution?: string;
}

export interface ComposerDraft {
  manualModel?: boolean;
  parts: GenerationPromptPart[];
  references: GenerationPromptReferencePayload[];
  provider: ProviderId;
  model: string;
  aspectRatio: string;
  count: number;
  resolution: string;
  negativePrompt: string;
}

export interface GenerationComposerProps {
  open: boolean;
  onClose: () => void;
  client: KernelHttpClient;
  projectId: string;
  imageRecords: ImageRecordMap;
  selectedImages: ReadonlyMap<string, ImageCrop | null | undefined>;
  draft: React.MutableRefObject<ComposerDraft | undefined>;
  providerConfig: ProviderConfigSnapshot | null;
  jobs: GenerationJob[];
  isDesktop: boolean;
  reuseDraft?: GenerationReuseDraft | null;
  onStartGeneration: (input: StartGenerationInput) => Promise<void>;
  onCancelJob: (jobId: string) => Promise<void>;
  onRetryJob: (jobId: string) => Promise<void>;
  onLocateElement: (elementId: string) => void;
  onOpenSettings: () => void;
}

export function partsToPromptText(
  parts: readonly GenerationPromptPart[],
  refs: readonly GenerationPromptReferencePayload[],
) {
  const referenceCrops: NonNullable<StartGenerationInput["referenceCrops"]> = {};
  const refMap = new Map(refs.map((r) => [r.id, r]));
  const orderedIds: string[] = [];
  const active = new Set<GenerationPromptReferencePayload>();
  const pieces: string[] = [];
  for (const part of parts) {
    if (part.type === "text") {
      pieces.push(part.text);
    } else {
      const ref = refMap.get(part.referenceId);
      const fid = ref?.source?.fileIds?.[0];
      if (ref && fid) {
        active.add(ref);
        let idx = orderedIds.indexOf(fid);
        if (idx < 0) {
          idx = orderedIds.length;
          orderedIds.push(fid);
          if (ref?.source?.crop) referenceCrops[fid] = ref.source.crop;
        }
        pieces.push(`图${idx + 1}`);
      }
    }
  }
  return { text: pieces.join("").trim(), fileIds: orderedIds, referenceCrops, active: [...active] };
}

export const GenerationComposer: React.FC<GenerationComposerProps> = ({
  open,
  onClose,
  client,
  projectId,
  imageRecords,
  selectedImages,
  draft,
  providerConfig,
  jobs,
  isDesktop,
  reuseDraft,
  onStartGeneration,
  onCancelJob,
  onRetryJob,
  onLocateElement,
  onOpenSettings,
}) => {
  const editorRef = useRef<InlinePromptEditorHandle | null>(null);
  const [parts, setParts] = useState<GenerationPromptPart[]>(draft.current?.parts ?? []);
  const [references, setReferences] = useState<GenerationPromptReferencePayload[]>(draft.current?.references ?? []);
  const [resetKey, setResetKey] = useState(0);
  const [manualModel, setManualModel] = useState(draft.current?.manualModel ?? false);
  const [provider, setProvider] = useState<ProviderId>(draft.current?.provider ?? "gemini");
  const [model, setModel] = useState(draft.current?.model ?? "");
  const [aspectRatio, setAspectRatio] = useState(draft.current?.aspectRatio ?? "auto");
  const [count, setCount] = useState(draft.current?.count ?? 1);
  const [resolution, setResolution] = useState(draft.current?.resolution ?? "1K");
  const [negativePrompt, setNegativePrompt] = useState(draft.current?.negativePrompt ?? "");
  const [advancedOpen, setAdvancedOpen] = useState(false);
  const [previewId, setPreviewId] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [referenceRejected, setReferenceRejected] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [thumbUrls, setThumbUrls] = useState<Record<string, string | undefined>>({});

  useEffect(() => {
    draft.current = { parts, references, manualModel, provider, model, aspectRatio, count, resolution, negativePrompt };
  }, [draft, parts, references, manualModel, provider, model, aspectRatio, count, resolution, negativePrompt]);

  // Keep explicit choices and work in progress, but let a fresh composer
  // follow both service and model changes from settings.
  const hasContent = parts.length > 0 || references.length > 0 || !!negativePrompt;
  useEffect(() => {
    if (!providerConfig) return;
    const selection = draft.current;
    const selected = providerConfig.providers.find(p => p.provider === selection?.provider);
    const keep = selected?.hasApiKey && (selection?.manualModel || hasContent);
    const active = (keep ? selected : undefined) ??
      providerConfig.providers.find(p => p.provider === providerConfig.defaultProvider) ??
      providerConfig.providers[0];
    if (!active) return;
    setProvider(active.provider);
    setModel(prev => keep && active.models.some(m => m.id === prev)
      ? prev : active.model || active.models[0]?.id || "");
  }, [providerConfig, draft, hasContent]);

  useEffect(() => {
    if (!reuseDraft) return;
    if (reuseDraft.provider || reuseDraft.model) setManualModel(true);
    if (reuseDraft.provider) setProvider(reuseDraft.provider);
    if (reuseDraft.model) setModel(reuseDraft.model);
    setPreviewId(null);
    setNegativePrompt(reuseDraft.negativePrompt ?? "");
    setAspectRatio(reuseDraft.aspectRatio ?? "auto");
    setResolution(reuseDraft.resolution ?? "1K");
    setCount(1);
    setSubmitError(null);
    const nextRefs: GenerationPromptReferencePayload[] = [];
    const nextParts: GenerationPromptPart[] = [];
    for (const fileId of reuseDraft.referenceFileIds ?? []) {
      const rec = imageRecords[fileId];
      if (!rec) continue;
      const refId = `ref-${fileId}`;
      nextRefs.push({
        id: refId,
        label: rec.fileName || copy.generateDialog.reference,
        enabled: true,
        elementCount: 1,
        textCount: 0,
        source: { fileIds: [fileId], crop: reuseDraft.referenceCrops?.[fileId] },
      });
      nextParts.push({ type: "reference", referenceId: refId });
      nextParts.push({ type: "text", text: " " });
    }
    if (reuseDraft.prompt) {
      nextParts.push({ type: "text", text: reuseDraft.prompt });
    }
    setReferences(nextRefs);
    setParts(nextParts);
    setResetKey((k) => k + 1);
    const focusTimer = setTimeout(() => editorRef.current?.focus(), 40);
    return () => clearTimeout(focusTimer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [reuseDraft?.seq]);

  const activeProvider = useMemo(
    () => providerConfig?.providers.find((p) => p.provider === provider) ?? null,
    [provider, providerConfig],
  );

  const providerName = activeProvider ? getProviderLabel(activeProvider) : provider;
  const activeModelMeta = useMemo(
    () =>
      activeProvider?.models.find((m) => m.id === model) ??
      activeProvider?.models[0] ??
      null,
    [activeProvider, model],
  );

  useEffect(() => {
    const ratios = activeModelMeta?.aspectRatios;
    if (ratios?.length && !ratios.includes(aspectRatio)) setAspectRatio(ratios[0]!);
  }, [activeModelMeta, aspectRatio]);
  const maxCount = activeModelMeta?.maxImageCount ?? 1;
  const resolutions = activeModelMeta?.resolutions ?? [];
  const selectedResolution = resolutions.includes(resolution) ? resolution : resolutions[0];
  const maxRefs = activeModelMeta?.supportsReferenceImages
    ? activeModelMeta.maxReferenceImageCount || 4
    : 0;

  // Keep removed references for undo. Display and submit only the live parts, in order.
  const { text: promptText, fileIds: inlineRefFileIds, active } = useMemo(
    () => partsToPromptText(parts, references), [parts, references],
  );
  const unreferencedSelected = useMemo(
    () => [...selectedImages.keys()].filter(id => !inlineRefFileIds.includes(id)),
    [inlineRefFileIds, selectedImages],
  );
  const thumbnailIds = JSON.stringify(unreferencedSelected.length === 1 && inlineRefFileIds.length < maxRefs
    ? [...inlineRefFileIds, unreferencedSelected[0]] : inlineRefFileIds);
  useEffect(() => {
    let cancelled = false;
    const ids: string[] = JSON.parse(thumbnailIds);
    void Promise.all(ids.map(async fileId => {
      const rec = imageRecords[fileId];
      const url = await loadThumbnail({
        source: "canvas", client, projectId, fileId, revision: rec?.contentHash ?? rec?.assetPath,
      });
      return [fileId, url ?? undefined] as const;
    })).then(entries => {
      if (!cancelled) setThumbUrls(Object.fromEntries(entries));
    });
    return () => { cancelled = true; };
  }, [client, imageRecords, projectId, thumbnailIds]);

  const hydratedRefs = useMemo(() => active.map(ref => {
    const id = ref.source?.fileIds?.[0];
    return id && thumbUrls[id] ? { ...ref, thumbnailDataUrl: thumbUrls[id] } : ref;
  }), [active, thumbUrls]);

  const referenceLabel = copy.generateDialog.reference;
  const pendingReference = useMemo<GenerationReferencePayload | null>(() => {
    if (!open || maxRefs === 0 || unreferencedSelected.length === 0) return null;
    if (inlineRefFileIds.length >= maxRefs) return null;
    return {
      enabled: true,
      elementCount: unreferencedSelected.length,
      textCount: 0,
      items: unreferencedSelected.map((fid, i) => ({
        id: `pending-${fid}`,
        index: i + 1,
        kind: "image" as const,
        label: imageRecords[fid]?.fileName || `${referenceLabel} ${i + 1}`,
        fileId: fid,
        thumbnailDataUrl: thumbUrls[fid],
      })),
      source: { fileIds: unreferencedSelected },
    };
  }, [imageRecords, maxRefs, open, inlineRefFileIds.length, thumbUrls, unreferencedSelected, referenceLabel]);

  useEffect(() => {
    setReferenceRejected(false);
  }, [inlineRefFileIds.length, maxRefs, reuseDraft?.seq]);

  const roomLeft = Math.max(0, maxRefs - inlineRefFileIds.length);
  const limitReached = !roomLeft && (referenceRejected || (maxRefs > 0 && unreferencedSelected.length > 0));
  const insertReferences = (ids: string[], pending: boolean) => {
    if (!roomLeft) { setReferenceRejected(true); return; }
    const toInsert = ids.filter(id => !inlineRefFileIds.includes(id)).slice(0, roomLeft);
    if (!toInsert.length) return;
    const added: GenerationPromptReferencePayload[] = [];
    for (const fileId of toInsert) {
      const crop = pending ? selectedImages.get(fileId) : undefined;
      if (crop === null) {
        setSubmitError(copy.generateDialog.multipleCrops);
        return;
      }
      const rec = imageRecords[fileId];
      const refId = `ref-${fileId}-${Date.now().toString(36)}`;
      added.push({
        id: refId,
        label: rec?.fileName || copy.generateDialog.reference,
        enabled: true,
        elementCount: 1,
        textCount: 0,
        source: { fileIds: [fileId], crop },
      });
    }
    setSubmitError(null);
    setReferences((prev) => [...prev, ...added]);
    if (added[0] && editorRef.current) {
      if (pending) editorRef.current.confirmPendingReference(added[0].id);
      else editorRef.current.insertReference(added[0].id);
      for (let i = 1; i < added.length; i += 1) {
        editorRef.current.insertReference(added[i].id);
      }
      editorRef.current.focus();
    }
  };

  const confirmPendingReference = () => {
    if (pendingReference) insertReferences(unreferencedSelected, true);
  };
  const previewIndex = active.findIndex(ref => ref.id === previewId);
  const previewFile = active[previewIndex]?.source?.fileIds?.[0];
  const referenceType = "application/x-corestudio-reference";
  const acceptsDrop = (transfer: DataTransfer) => transfer.types.includes(referenceType) || transfer.types.includes("Files");
  const handleDrop = (event: React.DragEvent) => {
    if (!acceptsDrop(event.dataTransfer)) return;
    event.preventDefault(); event.stopPropagation();
    const payload = event.dataTransfer.getData(referenceType);
    if (payload) {
      try {
        const [id, fileId, source] = JSON.parse(payload);
        if (id === projectId && typeof fileId === "string" && Object.hasOwn(imageRecords, fileId)) insertReferences([fileId], source === "selection" && selectedImages.has(fileId));
        else setSubmitError(copy.generateDialog.projectImagesOnly);
      } catch { setSubmitError(copy.generateDialog.readFailed); }
      return;
    }
    const file = event.dataTransfer.files[0];
    if (file?.type.startsWith("image/")) void uploadReference(file);
    else setSubmitError(copy.generateDialog.imagesOnly);
  };
  const handleComposerPaste = async (e: React.ClipboardEvent) => {
    const items = Array.from(e.clipboardData?.items ?? []);
    const imageItem = items.find((item) => item.type.startsWith("image/"));
    if (!imageItem) return;
    const file = imageItem.getAsFile();
    if (!file) return;
    e.preventDefault();
    await uploadReference(file);
  };
  const uploadReference = async (file: File) => {
    if (!roomLeft) { setReferenceRejected(true); return; }
    setSubmitError(null);
    try {
      const record = await client.uploadImageBlob(projectId, file, file.name || "pasted-ref.png");
      const refId = `ref-${record.fileId}-${Date.now().toString(36)}`;
      setReferences((prev) => [
        ...prev,
        {
          id: refId,
          label: record.fileName || copy.generateDialog.pasted,
          enabled: true,
          elementCount: 1,
          textCount: 0,
          source: { fileIds: [record.fileId] },
        },
      ]);
      editorRef.current?.insertReference(refId);
    } catch (err) {
      setSubmitError(err instanceof Error ? err.message : String(err));
    }
  };

  const handleSubmit = async () => {
    const liveParts = editorRef.current?.getParts() ?? parts;
    const { text: trimmed, fileIds, referenceCrops } = partsToPromptText(liveParts, references);
    if (!trimmed || submitting) return;
    if (!activeProvider?.hasApiKey) {
      setSubmitError(copy.generateDialog.missingKey(providerName));
      if (isDesktop) onOpenSettings();
      return;
    }
    setSubmitting(true);
    setSubmitError(null);
    try {
      if (fileIds.length > maxRefs) throw new Error(copy.generateDialog.limit(maxRefs));
      await onStartGeneration({
        provider,
        model: model || activeProvider.model,
        prompt: trimmed,
        negativePrompt: negativePrompt.trim() || undefined,
        aspectRatio,
        resolution: selectedResolution,
        count: Math.min(count, maxCount),
        ...(fileIds.length ? { referenceFileIds: fileIds } : {}),
        ...(Object.keys(referenceCrops).length ? { referenceCrops } : {}),
      });
      // Keep edits made while waiting for the server to accept the job.
      if (JSON.stringify(editorRef.current?.getParts() ?? parts) !== JSON.stringify(liveParts)) return;
      setPreviewId(null);
      setParts([]);
      setReferences([]);
      setResetKey((k) => k + 1);
    } catch (err) {
      setSubmitError(err instanceof Error ? err.message : String(err));
    } finally {
      setSubmitting(false);
    }
  };

  const recentJobs = jobs.slice(0, 3);
  const runningJobs = jobs.filter((j) => j.status === "running");

  if (!open) {
    if (runningJobs.length === 0) return null;
    return (
      <div className="v2-composer-dock v2-composer-dock--compact">
        <div className="v2-gen-jobs">
          {runningJobs.slice(0, 2).map((job) => (
            <div key={job.jobId} className="v2-gen-job is-running">
              <span className="v2-gen-job__text" title={job.input.prompt}>
                {copy.generateDialog.jobRunning(job.input.prompt)}
              </span>
              <div className="v2-gen-job__actions">
                <button
                  type="button"
                  onClick={() => void onCancelJob(job.jobId)}
                >
                  {copy.generateDialog.cancel}
                </button>
              </div>
            </div>
          ))}
        </div>
      </div>
    );
  }

  return (
    <section
      className="canvas-generation"
      aria-label={copy.workbench.imageGeneration}
      onKeyDownCapture={e => {
        if (e.key === "Escape" && previewId && !(e.target as Element).closest("option")) { e.stopPropagation(); setPreviewId(null); }
      }}
      onClickCapture={e => {
        const id = (e.target as Element).closest<HTMLElement>("[data-reference-id]")?.dataset.referenceId;
        if (id) setPreviewId(prev => prev === id ? null : id);
      }}
      onKeyDown={(e) => e.stopPropagation()}
      onKeyUp={(e) => e.stopPropagation()}
      onPaste={(e) => void handleComposerPaste(e)}
      onDragOverCapture={e => { if (acceptsDrop(e.dataTransfer)) { e.preventDefault(); e.stopPropagation(); e.dataTransfer.dropEffect = "copy"; } }}
      onDropCapture={handleDrop}
    >
      <div className="canvas-panel-title">
        {generateImageIcon}
        <strong>{copy.workbench.imageGeneration}</strong>
        {maxRefs > 0 && inlineRefFileIds.length > 0 && (
          <button type="button" className="reference-count" aria-expanded={!!previewFile} onClick={() => setPreviewId(previewFile ? null : active[0]?.id ?? null)}>
            {copy.generateDialog.reference} {inlineRefFileIds.length}/{maxRefs}
          </button>
        )}
        <button
          type="button"
          title={copy.sideDock.close(copy.workbench.imageGeneration)}
          aria-label={copy.sideDock.close(copy.workbench.imageGeneration)}
          onClick={onClose}
        >
          {closeIcon}
        </button>
      </div>

      {previewFile && previewId && <div className="composer-reference" role="group" aria-label={copy.generateDialog.referencePreview}>
        {thumbUrls[previewFile] && <img src={thumbUrls[previewFile]} alt={active[previewIndex]?.label} />}
        <div>
          {active.map((ref, i) => <button type="button" key={ref.id} aria-pressed={ref.id === previewId} onClick={() => setPreviewId(ref.id)}>{i + 1}</button>)}
          <button type="button" disabled={!previewIndex} onClick={() => editorRef.current?.editReference(previewId, -1)}>{copy.generateDialog.towardStart}</button>
          <button type="button" disabled={previewIndex === active.length - 1} onClick={() => editorRef.current?.editReference(previewId, 1)}>{copy.generateDialog.towardEnd}</button>
          <button type="button" onClick={() => { editorRef.current?.editReference(previewId, 0); setPreviewId(null); }}>{copy.welcome.remove}</button>
          <button type="button" aria-label={copy.generateDialog.collapsePreview} onClick={() => setPreviewId(null)}>×</button>
        </div>
      </div>}
      {recentJobs.length > 0 && (
        <div className="v2-gen-jobs">
          {recentJobs.map((job) => (
            <div key={job.jobId} className={`v2-gen-job is-${job.status}`}>
              <span className="v2-gen-job__text" title={job.input.prompt}>
                {job.status === "running"
                  ? copy.generateDialog.jobRunning(job.input.prompt)
                  : job.status === "done"
                  ? copy.generateDialog.jobDone(job.input.prompt)
                  : job.status === "cancelled"
                  ? copy.generateDialog.jobCancelled(job.input.prompt)
                  : copy.generateDialog.jobFailed(job.errorMessage || job.input.prompt)}
              </span>
              <div className="v2-gen-job__actions">
                {job.status === "running" && (
                  <button
                    type="button"
                    onClick={() => void onCancelJob(job.jobId)}
                  >
                    {copy.generateDialog.cancel}
                  </button>
                )}
                {job.status === "error" && (
                  <button
                    type="button"
                    onClick={() => void onRetryJob(job.jobId).catch(err => setSubmitError(err.message))}
                  >
                    {copy.browse.retry}
                  </button>
                )}
                {job.status === "done" && job.resultElementIds[0] && (
                  <button
                    type="button"
                    onClick={() => onLocateElement(job.resultElementIds[0])}
                  >
                    {copy.assetLibrary.locate}
                  </button>
                )}
              </div>
            </div>
          ))}
        </div>
      )}

      <div className="generate-panel">
        <form
          className="generate-panel__form"
          onSubmit={(e) => {
            e.preventDefault();
            void handleSubmit();
          }}
        >
          {(() => {
            const modelFullName = activeModelMeta?.label || model || copy.generateDialog.noModel;
            const modelShortName = getCompactModelLabel(modelFullName);
            const canSubmit =
              !submitting &&
              Boolean(
                promptText ||
                  inlineRefFileIds.length > 0 ||
                  pendingReference,
              );
            const composerClasses = [
              "generate-composer",
              hydratedRefs.length > 0 || pendingReference
                ? "generate-composer--with-reference"
                : "",
              limitReached ? "generate-composer--with-notice" : "",
            ]
              .filter(Boolean)
              .join(" ");

            return (
              <div className={composerClasses}>
                <div className="generate-composer__field">
                  <InlinePromptEditor
                    ref={editorRef}
                    ariaLabel={copy.generateDialog.prompt}
                    placeholder={copy.generateDialog.promptPlaceholder}
                    parts={parts}
                    references={hydratedRefs}
                    pendingReference={pendingReference}
                    resetKey={resetKey}
                    onChange={setParts}
                    onPasteReferences={(pasted) =>
                      setReferences((prev) => [...prev, ...pasted])
                    }
                    onFocusIntent={() => {
                      confirmPendingReference();
                    }}
                    onKeyDown={(e) => {
                      if (
                        e.key === "Enter" &&
                        !e.shiftKey &&
                        !e.nativeEvent.isComposing
                      ) {
                        e.preventDefault();
                        void handleSubmit();
                      } else if (e.key === "Escape") {
                        e.preventDefault();
                        onClose();
                      }
                    }}
                    onMouseDown={(e) => e.stopPropagation()}
                    onKeyPressCapture={(e) => e.stopPropagation()}
                    onKeyUpCapture={(e) => e.stopPropagation()}
                  />
                </div>

                {limitReached && (
                  <div className="generate-composer__notice" role="status">
                    {maxRefs ? copy.generateDialog.limit(maxRefs) : copy.generateDialog.referenceUnsupported}
                  </div>
                )}

                <div className="generate-composer__controls">
                  <DesktopButton
                    type="button"
                    className={[
                      "generate-composer__icon",
                      "generate-composer__model-button",
                      advancedOpen ? "generate-composer__icon--active" : "",
                    ]
                      .filter(Boolean)
                      .join(" ")}
                    aria-label={copy.generateDialog.currentModel(
                      advancedOpen ? copy.generateDialog.collapseSettings : copy.generateDialog.expandSettings,
                      modelFullName,
                    )}
                    title={`${providerName} · ${modelFullName}`}
                    onMouseDown={(e) => e.stopPropagation()}
                    onClick={(e) => {
                      e.stopPropagation();
                      setAdvancedOpen((v) => !v);
                    }}
                  >
                    {settingsSlidersIcon}
                    <span className="generate-composer__model-button-label">
                      {modelShortName}
                    </span>
                  </DesktopButton>

                  <DesktopSelect className="composer-option" title={copy.generateDialog.aspectRatio} aria-label={copy.generateDialog.aspectRatio}
                    value={aspectRatio} onChange={e => setAspectRatio(e.target.value)}>
                    {(activeModelMeta?.aspectRatios ?? ["auto"]).map(r => <option key={r} value={r}>{r === "auto" ? copy.generateDialog.qualityAuto : r}</option>)}
                  </DesktopSelect>
                  <DesktopSelect className="composer-option" title={copy.generateDialog.imageCount} aria-label={copy.generateDialog.imageCount}
                    disabled={maxCount === 1} value={Math.min(count, maxCount)} onChange={e => setCount(Number(e.target.value))}>
                    {Array.from({ length: maxCount }, (_, i) => i + 1).map(n => <option key={n} value={n}>{copy.generateDialog.imageQuantity(n)}</option>)}
                  </DesktopSelect>
                  <DesktopButton
                    type="submit"
                    variant="primary"
                    className="generate-composer__action"
                    aria-label={copy.generateDialog.generate}
                    title={copy.generateDialog.generate}
                    disabled={!canSubmit}
                    onMouseDown={(e) => e.stopPropagation()}
                  >
                    {sendIcon}
                  </DesktopButton>
                </div>
              </div>
            );
          })()}
        </form>

        <div className="generate-panel__body">
          {submitError && (
            <p className="dialog-card__error" role="alert">
              {submitError}
            </p>
          )}

          {!activeProvider?.hasApiKey && (
            <div className="generate-panel__configuration-state">
              <div className="generate-panel__configuration-copy">
                {copy.generateDialog.addKey(providerName)}
              </div>
              {isDesktop && (
                <DesktopButton
                  type="button"
                  size="small"
                  className="generate-panel__configuration-action"
                  onClick={onOpenSettings}
                >
                  {copy.generateDialog.settings}
                </DesktopButton>
              )}
            </div>
          )}

          {advancedOpen && (
            <div className="dialog-form-grid">
              <label>
                {copy.generateDialog.provider}
                <DesktopSelect
                  value={provider}
                  onChange={(e) => {
                    const nextProv = e.target.value as ProviderId;
                    setManualModel(true);
                    setProvider(nextProv);
                    const found = providerConfig?.providers.find(
                      (p) => p.provider === nextProv,
                    );
                    if (found) {
                      setModel(found.model || found.models[0]?.id || "");
                    }
                  }}
                >
                  {(providerConfig?.providers ?? []).map((p) => (
                    <option key={p.provider} value={p.provider}>
                      {getProviderLabel(p)}
                      {p.hasApiKey ? "" : copy.applicationSettings.noKey}
                    </option>
                  ))}
                </DesktopSelect>
              </label>

              <label>
                {copy.generateDialog.model}
                <DesktopSelect
                  value={model}
                  onChange={(e) => { setManualModel(true); setModel(e.target.value); }}
                >
                  {(activeProvider?.models ?? []).map((m) => (
                    <option key={m.id} value={m.id}>
                      {m.label}
                    </option>
                  ))}
                </DesktopSelect>
              </label>

              {selectedResolution && <label>
                {copy.generateDialog.resolution}
                <DesktopSelect value={selectedResolution} onChange={(e) => setResolution(e.target.value)}>
                  {resolutions.map(size => <option key={size} value={size}>{size}</option>)}
                </DesktopSelect>
              </label>}

              <label>
                {copy.generateDialog.negativePrompt}
                <textarea
                  placeholder={copy.generateDialog.negativeHint}
                  value={negativePrompt}
                  onChange={(e) => setNegativePrompt(e.target.value)}
                />
              </label>
            </div>
          )}
        </div>
      </div>
    </section>
  );
};
