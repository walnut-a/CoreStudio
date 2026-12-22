import React, { useEffect, useMemo, useState } from "react";
import type {
  GenerationJob,
  StartGenerationInput,
} from "../../kernel/generation/engine";
import type { ProviderId } from "../../kernel/generation/providerTypes";
import type { ProviderConfigSnapshot } from "../../kernel/generation/settingsStore";
import type { KernelHttpClient } from "../client/kernelClient";
import type { ImageRecordMap } from "../client/types";
import { closeIcon, sendIcon, settingsGearIcon } from "../shell/CoreStudioIcons";
import { AssetThumb } from "../workspace/AssetThumb";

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
  onStartGeneration: (input: StartGenerationInput) => Promise<void>;
  onCancelJob: (jobId: string) => Promise<void>;
  onRetryJob: (jobId: string) => Promise<void>;
  onLocateElement: (elementId: string) => void;
  onOpenSettings: () => void;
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
  onStartGeneration,
  onCancelJob,
  onRetryJob,
  onLocateElement,
  onOpenSettings,
}) => {
  const [prompt, setPrompt] = useState("");
  const [provider, setProvider] = useState<ProviderId>("gemini");
  const [model, setModel] = useState("");
  const [aspectRatio, setAspectRatio] = useState("auto");
  const [count, setCount] = useState(1);
  const [referenceFileIds, setReferenceFileIds] = useState<string[]>([]);
  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);

  // Initialize provider/model from saved config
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
        active.models.some((m) => m.id === prev) ? prev : active.model || active.models[0]?.id || "",
      );
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [providerConfig?.defaultProvider, providerConfig?.providers.length]);

  const activeProvider = useMemo(
    () => providerConfig?.providers.find((p) => p.provider === provider) ?? null,
    [provider, providerConfig],
  );

  const activeModelMeta = useMemo(
    () => activeProvider?.models.find((m) => m.id === model) ?? activeProvider?.models[0] ?? null,
    [activeProvider, model],
  );

  const maxRefs = activeModelMeta?.supportsReferenceImages
    ? activeModelMeta.maxReferenceImageCount || 4
    : 0;

  const addSelectedAsReferences = () => {
    if (!selectedImageFileIds.length || maxRefs === 0) return;
    setReferenceFileIds((prev) => {
      const next = [...prev];
      for (const id of selectedImageFileIds) {
        if (!next.includes(id) && next.length < maxRefs) {
          next.push(id);
        }
      }
      return next;
    });
  };

  const handleSubmit = async () => {
    const trimmed = prompt.trim();
    if (!trimmed || submitting) return;
    if (!activeProvider?.hasApiKey) {
      setSubmitError(`尚未配置 ${activeProvider?.label || provider} API Key`);
      if (isDesktop) onOpenSettings();
      return;
    }
    setSubmitting(true);
    setSubmitError(null);
    try {
      await onStartGeneration({
        provider,
        model: model || activeProvider.model,
        prompt: trimmed,
        aspectRatio,
        count,
        ...(referenceFileIds.length ? { referenceFileIds } : {}),
      });
      setPrompt("");
    } catch (err) {
      setSubmitError(err instanceof Error ? err.message : String(err));
    } finally {
      setSubmitting(false);
    }
  };

  const recentJobs = jobs.slice(0, 3);
  const runningJobs = jobs.filter((j) => j.status === "running");
  const newSelectableRefs = selectedImageFileIds.filter(
    (id) => !referenceFileIds.includes(id),
  );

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
    <div className="v2-composer-dock">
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

      <div className="v2-composer">
        {(referenceFileIds.length > 0 || (newSelectableRefs.length > 0 && maxRefs > 0)) && (
          <div className="v2-composer__refs">
            {referenceFileIds.map((fileId, idx) => {
              const rec = imageRecords[fileId];
              return (
                <div key={fileId} className="v2-ref-chip">
                  <AssetThumb
                    client={client}
                    projectId={projectId}
                    fileId={fileId}
                    source="canvas"
                    revision={rec?.contentHash ?? rec?.assetPath}
                    alt={rec?.fileName || fileId}
                  />
                  <span>图 {idx + 1}</span>
                  <button
                    type="button"
                    title="移除参考图"
                    onClick={() =>
                      setReferenceFileIds((prev) => prev.filter((id) => id !== fileId))
                    }
                  >
                    ×
                  </button>
                </div>
              );
            })}
            {newSelectableRefs.length > 0 && referenceFileIds.length < maxRefs && (
              <button
                type="button"
                className="v2-ref-add-btn"
                onClick={addSelectedAsReferences}
              >
                + 引用选中图 ({newSelectableRefs.length})
              </button>
            )}
          </div>
        )}

        <textarea
          className="v2-composer__input"
          rows={2}
          placeholder="描述你想生成的工业设计图、材质或改图方向… (Enter 生成，Shift+Enter 换行)"
          value={prompt}
          onChange={(e) => setPrompt(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
              e.preventDefault();
              void handleSubmit();
            }
          }}
        />

        {submitError && <div className="v2-composer__error">{submitError}</div>}

        <div className="v2-composer__bar">
          <div className="v2-composer__controls">
            <select
              aria-label="生图服务"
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
                  {p.hasApiKey ? "" : " (未配置)"}
                </option>
              ))}
            </select>

            <select
              aria-label="模型"
              value={model}
              onChange={(e) => setModel(e.target.value)}
            >
              {(activeProvider?.models ?? []).map((m) => (
                <option key={m.id} value={m.id}>
                  {m.label}
                </option>
              ))}
            </select>

            <select
              aria-label="画幅比例"
              value={aspectRatio}
              onChange={(e) => setAspectRatio(e.target.value)}
            >
              {(activeModelMeta?.aspectRatios ?? ["auto", "1:1", "4:3", "16:9"]).map(
                (r) => (
                  <option key={r} value={r}>
                    {r === "auto" ? "自动比例" : r}
                  </option>
                ),
              )}
            </select>

            <select
              aria-label="生成张数"
              value={count}
              onChange={(e) => setCount(Number(e.target.value))}
            >
              {[1, 2, 3, 4].map((n) => (
                <option key={n} value={n}>
                  {n} 张
                </option>
              ))}
            </select>
          </div>

          <div className="v2-composer__right">
            {isDesktop && (
              <button
                type="button"
                className="v2-icon-btn"
                title="配置 AI 生图服务与 API Key"
                onClick={onOpenSettings}
              >
                {settingsGearIcon}
              </button>
            )}
            <button
              type="button"
              className="v2-icon-btn"
              title="收起生图输入框 (Esc)"
              onClick={onClose}
            >
              {closeIcon}
            </button>
            <button
              type="button"
              className="v2-primary-btn v2-composer__send v2-btn-with-icon"
              disabled={submitting || !prompt.trim()}
              onClick={() => void handleSubmit()}
            >
              {sendIcon}
              <span>{submitting ? "提交中…" : "生成"}</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
