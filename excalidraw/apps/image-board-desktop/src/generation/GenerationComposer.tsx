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
import type { ImageRecordMap } from "../client/types";
import {
  closeIcon,
  generateImageIcon,
  sendIcon,
  settingsSlidersIcon,
} from "../ui/CoreStudioIcons";
import { DesktopButton } from "../ui/DesktopButton";
import { copy } from "../ui/copy";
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
}

export interface GenerationComposerProps {
  open: boolean;
  onClose: () => void;
  client: KernelHttpClient;
  projectId: string;
  imageRecords: ImageRecordMap;
  selectedImageFileIds: string[];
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

function partsToPromptText(
  parts: readonly GenerationPromptPart[],
  refs: readonly GenerationPromptReferencePayload[],
): { text: string; fileIds: string[] } {
  const refMap = new Map(refs.map((r) => [r.id, r]));
  const orderedIds: string[] = [];
  const pieces: string[] = [];
  for (const part of parts) {
    if (part.type === "text") {
      pieces.push(part.text);
    } else {
      const ref = refMap.get(part.referenceId);
      const fid = ref?.source?.fileIds?.[0];
      if (fid) {
        let idx = orderedIds.indexOf(fid);
        if (idx < 0) {
          idx = orderedIds.length;
          orderedIds.push(fid);
        }
        pieces.push(`图${idx + 1}`);
      }
    }
  }
  return { text: pieces.join("").trim(), fileIds: orderedIds };
}

export const GenerationComposer: React.FC<GenerationComposerProps> = ({
  open,
  onClose,
  client,
  projectId,
  imageRecords,
  selectedImageFileIds,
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
  const [parts, setParts] = useState<GenerationPromptPart[]>([]);
  const [references, setReferences] = useState<GenerationPromptReferencePayload[]>([]);
  const [resetKey, setResetKey] = useState(0);
  const [provider, setProvider] = useState<ProviderId>("gemini");
  const [model, setModel] = useState("");
  const [aspectRatio, setAspectRatio] = useState("auto");
  const [count, setCount] = useState(1);
  const [resolution, setResolution] = useState("1K");
  const [negativePrompt, setNegativePrompt] = useState("");
  const [advancedOpen, setAdvancedOpen] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [thumbUrls, setThumbUrls] = useState<Record<string, string>>({});

  useEffect(() => {
    if (!providerConfig) return;
    const active =
      providerConfig.providers.find((p) => p.provider === provider && p.hasApiKey) ??
      providerConfig.providers.find(
        (p) => p.provider === providerConfig.defaultProvider,
      ) ??
      providerConfig.providers[0];
    if (active) {
      setProvider(active.provider);
      setModel((prev) =>
        active.models.some((m) => m.id === prev)
          ? prev
          : active.model || active.models[0]?.id || "",
      );
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [providerConfig?.defaultProvider, providerConfig?.providers.length]);

  useEffect(() => {
    if (!reuseDraft) return;
    if (reuseDraft.provider) setProvider(reuseDraft.provider);
    if (reuseDraft.model) setModel(reuseDraft.model);
    const nextRefs: GenerationPromptReferencePayload[] = [];
    const nextParts: GenerationPromptPart[] = [];
    for (const fileId of reuseDraft.referenceFileIds ?? []) {
      const rec = imageRecords[fileId];
      if (!rec) continue;
      const refId = `ref-${fileId}`;
      nextRefs.push({
        id: refId,
        label: rec.fileName || "参考图",
        enabled: true,
        elementCount: 1,
        textCount: 0,
        thumbnailDataUrl: thumbUrls[fileId],
        source: { fileIds: [fileId] },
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
    setTimeout(() => editorRef.current?.focus(), 40);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [reuseDraft?.seq]);

  const neededThumbFileIds = useMemo(() => {
    const ids = new Set<string>(selectedImageFileIds);
    for (const r of references) {
      const fid = r.source?.fileIds?.[0];
      if (fid) ids.add(fid);
    }
    return Array.from(ids);
  }, [references, selectedImageFileIds]);

  useEffect(() => {
    let cancelled = false;
    const toFetch = neededThumbFileIds.filter((id) => !thumbUrls[id]);
    if (!toFetch.length) return;
    void Promise.all(
      toFetch.map(async (fileId) => {
        try {
          const { blob } = await client.fetchAssetBlob(projectId, fileId, "thumb");
          if (cancelled) return;
          const url = URL.createObjectURL(blob);
          setThumbUrls((prev) => ({ ...prev, [fileId]: url }));
        } catch {
          // Ignore unavailable thumb
        }
      }),
    );
    return () => {
      cancelled = true;
    };
  }, [client, neededThumbFileIds, projectId, thumbUrls]);

  const hydratedRefs = useMemo(
    () =>
      references.map((r) => {
        const fid = r.source?.fileIds?.[0];
        const url = fid ? thumbUrls[fid] : undefined;
        return url && r.thumbnailDataUrl !== url
          ? { ...r, thumbnailDataUrl: url }
          : r;
      }),
    [references, thumbUrls],
  );

  const activeProvider = useMemo(
    () => providerConfig?.providers.find((p) => p.provider === provider) ?? null,
    [provider, providerConfig],
  );

  const activeModelMeta = useMemo(
    () =>
      activeProvider?.models.find((m) => m.id === model) ??
      activeProvider?.models[0] ??
      null,
    [activeProvider, model],
  );

  const maxRefs = activeModelMeta?.supportsReferenceImages
    ? activeModelMeta.maxReferenceImageCount || 4
    : 0;

  const referencedFileIds = useMemo(() => {
    const usedIds = new Set(
      parts
        .filter((p): p is { type: "reference"; referenceId: string } => p.type === "reference")
        .map((p) => p.referenceId),
    );
    return new Set(
      hydratedRefs
        .filter((r) => usedIds.has(r.id))
        .map((r) => r.source?.fileIds?.[0])
        .filter((id): id is string => Boolean(id)),
    );
  }, [hydratedRefs, parts]);

  const unreferencedSelected = useMemo(
    () => selectedImageFileIds.filter((id) => !referencedFileIds.has(id)),
    [referencedFileIds, selectedImageFileIds],
  );

  const pendingReference = useMemo<GenerationReferencePayload | null>(() => {
    if (!open || maxRefs === 0 || unreferencedSelected.length === 0) return null;
    if (referencedFileIds.size >= maxRefs) return null;
    return {
      enabled: true,
      elementCount: unreferencedSelected.length,
      textCount: 0,
      items: unreferencedSelected.map((fid, i) => ({
        id: `pending-${fid}`,
        index: i + 1,
        kind: "image" as const,
        label: imageRecords[fid]?.fileName || `参考图 ${i + 1}`,
        fileId: fid,
        thumbnailDataUrl: thumbUrls[fid],
      })),
      source: { fileIds: unreferencedSelected },
    };
  }, [imageRecords, maxRefs, open, referencedFileIds.size, thumbUrls, unreferencedSelected]);

  const confirmPendingReference = () => {
    if (!unreferencedSelected.length || maxRefs === 0) return;
    const roomLeft = Math.max(0, maxRefs - referencedFileIds.size);
    const toInsert = unreferencedSelected.slice(0, roomLeft);
    if (!toInsert.length) return;
    const added: GenerationPromptReferencePayload[] = [];
    for (const fileId of toInsert) {
      const rec = imageRecords[fileId];
      const refId = `ref-${fileId}-${Date.now().toString(36)}`;
      added.push({
        id: refId,
        label: rec?.fileName || "参考图",
        enabled: true,
        elementCount: 1,
        textCount: 0,
        thumbnailDataUrl: thumbUrls[fileId],
        source: { fileIds: [fileId] },
      });
    }
    setReferences((prev) => [...prev, ...added]);
    if (added[0] && editorRef.current) {
      editorRef.current.confirmPendingReference(added[0].id);
      for (let i = 1; i < added.length; i += 1) {
        editorRef.current.insertReference(added[i].id);
      }
      editorRef.current.focus();
    }
  };

  // Support pasting an image file directly into the prompt composer to embed as inline reference!
  const handleComposerPaste = async (e: React.ClipboardEvent) => {
    if (maxRefs === 0 || referencedFileIds.size >= maxRefs) return;
    const items = Array.from(e.clipboardData?.items ?? []);
    const imageItem = items.find((item) => item.type.startsWith("image/"));
    if (!imageItem) return;
    const file = imageItem.getAsFile();
    if (!file) return;
    e.preventDefault();
    try {
      const record = await client.uploadImageBlob(projectId, file, file.name || "pasted-ref.png");
      const thumbObjUrl = URL.createObjectURL(file);
      setThumbUrls((prev) => ({ ...prev, [record.fileId]: thumbObjUrl }));
      const refId = `ref-${record.fileId}-${Date.now().toString(36)}`;
      setReferences((prev) => [
        ...prev,
        {
          id: refId,
          label: record.fileName || "粘贴参考图",
          enabled: true,
          elementCount: 1,
          textCount: 0,
          thumbnailDataUrl: thumbObjUrl,
          source: { fileIds: [record.fileId] },
        },
      ]);
      editorRef.current?.insertReference(refId);
    } catch (err) {
      setSubmitError(err instanceof Error ? err.message : String(err));
    }
  };

  const { text: promptText, fileIds: inlineRefFileIds } = useMemo(
    () => partsToPromptText(parts, hydratedRefs),
    [hydratedRefs, parts],
  );

  const handleSubmit = async () => {
    const liveParts = editorRef.current?.getParts() ?? parts;
    const { text: trimmed, fileIds } = partsToPromptText(liveParts, hydratedRefs);
    if (!trimmed || submitting) return;
    if (!activeProvider?.hasApiKey) {
      setSubmitError(`尚未配置 ${activeProvider?.label || provider} API Key`);
      if (isDesktop) onOpenSettings();
      return;
    }
    setSubmitting(true);
    setSubmitError(null);
    try {
      const allRefIds = Array.from(
        new Set([
          ...fileIds,
          ...(fileIds.length === 0 && pendingReference
            ? unreferencedSelected.slice(0, maxRefs)
            : []),
        ]),
      );
      await onStartGeneration({
        provider,
        model: model || activeProvider.model,
        prompt: trimmed,
        negativePrompt: negativePrompt.trim() || undefined,
        aspectRatio,
        resolution,
        count,
        ...(allRefIds.length ? { referenceFileIds: allRefIds } : {}),
      });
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
                生成中… {job.input.prompt}
              </span>
              <div className="v2-gen-job__actions">
                <button
                  type="button"
                  onClick={() => void onCancelJob(job.jobId)}
                >
                  取消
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
      onKeyDown={(e) => e.stopPropagation()}
      onKeyUp={(e) => e.stopPropagation()}
      onPaste={(e) => void handleComposerPaste(e)}
    >
      <div className="canvas-panel-title">
        {generateImageIcon}
        <strong>{copy.workbench.imageGeneration}</strong>
        {maxRefs > 0 && referencedFileIds.size > 0 && (
          <small>
            参考图 {referencedFileIds.size}/{maxRefs}
          </small>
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

      {recentJobs.length > 0 && (
        <div className="v2-gen-jobs">
          {recentJobs.map((job) => (
            <div key={job.jobId} className={`v2-gen-job is-${job.status}`}>
              <span className="v2-gen-job__text" title={job.input.prompt}>
                {job.status === "running"
                  ? `生成中… ${job.input.prompt}`
                  : job.status === "done"
                  ? `已完成：${job.input.prompt}`
                  : job.status === "cancelled"
                  ? `已取消：${job.input.prompt}`
                  : `失败：${job.errorMessage || job.input.prompt}`}
              </span>
              <div className="v2-gen-job__actions">
                {job.status === "running" && (
                  <button
                    type="button"
                    onClick={() => void onCancelJob(job.jobId)}
                  >
                    取消
                  </button>
                )}
                {job.status === "error" && (
                  <button
                    type="button"
                    onClick={() => void onRetryJob(job.jobId)}
                  >
                    重试
                  </button>
                )}
                {job.status === "done" && job.resultElementIds[0] && (
                  <button
                    type="button"
                    onClick={() => onLocateElement(job.resultElementIds[0])}
                  >
                    定位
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
            const limitReached =
              maxRefs > 0 &&
              referencedFileIds.size >= maxRefs &&
              unreferencedSelected.length > 0;
            const modelFullName = activeModelMeta?.label || model || "未选择模型";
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
                    当前模型最多支持 {maxRefs} 张参考图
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
                    aria-label={`${
                      advancedOpen
                        ? copy.generateDialog.collapseSettings
                        : copy.generateDialog.expandSettings
                    }，当前模型：${modelFullName}`}
                    title={`${activeProvider?.label || provider} · ${modelFullName}`}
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
                尚未配置 {activeProvider?.label || provider} API Key，配置后即可直接在画布中生图。
              </div>
              {isDesktop && (
                <DesktopButton
                  type="button"
                  size="small"
                  className="generate-panel__configuration-action"
                  onClick={onOpenSettings}
                >
                  前往设置
                </DesktopButton>
              )}
            </div>
          )}

          {advancedOpen && (
            <div className="dialog-form-grid">
              <label>
                {copy.generateDialog.provider}
                <select
                  value={provider}
                  onChange={(e) => {
                    const nextProv = e.target.value as ProviderId;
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
                      {p.label}
                      {p.hasApiKey ? "" : "（未配置）"}
                    </option>
                  ))}
                </select>
              </label>

              <label>
                {copy.generateDialog.model}
                <select
                  value={model}
                  onChange={(e) => setModel(e.target.value)}
                >
                  {(activeProvider?.models ?? []).map((m) => (
                    <option key={m.id} value={m.id}>
                      {m.label}
                    </option>
                  ))}
                </select>
              </label>

              <label>
                {copy.generateDialog.aspectRatio}
                <select
                  value={aspectRatio}
                  onChange={(e) => setAspectRatio(e.target.value)}
                >
                  {(
                    activeModelMeta?.aspectRatios ?? ["auto", "1:1", "4:3", "16:9"]
                  ).map((r) => (
                    <option key={r} value={r}>
                      {r === "auto" ? copy.generateDialog.aspectRatioAuto : r}
                    </option>
                  ))}
                </select>
              </label>

              <label>
                {copy.generateDialog.imageCount}
                <select
                  value={count}
                  onChange={(e) => setCount(Number(e.target.value))}
                >
                  {[1, 2, 3, 4].map((n) => (
                    <option key={n} value={n}>
                      {n} 张
                    </option>
                  ))}
                </select>
              </label>

              <label>
                分辨率档位
                <select
                  value={resolution}
                  onChange={(e) => setResolution(e.target.value)}
                >
                  <option value="1K">1K</option>
                  <option value="2K">2K</option>
                </select>
              </label>

              <label>
                {copy.generateDialog.negativePrompt}
                <textarea
                  placeholder="不希望出现的元素、杂乱背景、文字水印等（可选）"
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
