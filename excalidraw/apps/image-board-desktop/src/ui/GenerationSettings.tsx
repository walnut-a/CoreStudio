import React, { useState } from "react";
import { CUSTOM_MODEL_CAPABILITY_TEMPLATES } from "../../kernel/generation/providerCatalog";
import type {
  CustomModelCapabilityTemplateId,
  ProviderId,
} from "../../kernel/generation/providerTypes";
import type { PublicProviderView } from "../../kernel/generation/settingsStore";
import type { ApplicationSettingsDialogProps } from "./ApplicationSettingsDialog";
import { LineIcon, plusIcon, chevronDownIcon } from "./CoreStudioIcons";
import { DesktopButton } from "./DesktopButton";
import { DesktopSelect } from "./DesktopSelect";
import { copy, getProviderLabel } from "./copy";
import { useButtonMenu } from "./useButtonMenu";
import "./GenerationSettings.css";

type Props = Pick<
  ApplicationSettingsDialogProps,
  "providerConfig" | "onSaveProvider" | "onDeleteProvider" | "onTestProvider"
>;

const symbols: Record<ProviderId, string> = {
  zenmux: "M5 5h14L5 19h14M4 12h16",
  jimeng: "M3 17L11 4l4 7-5 8H4zM14 19l4-7 4 7z",
  gemini: "M12 2Q13 11 22 12Q13 13 12 22Q11 13 2 12Q11 11 12 2Z",
  fal: "M4 18L12 4l8 14H4ZM8 12h8",
  openai: "M12 3l8 5v8l-8 5-8-5V8zM12 8l4 2v4l-4 2-4-2v-4z",
  openrouter: "M3 12h5l5-6h8m-4-4 4 4-4 4M8 12l5 6h8m-4-4 4 4-4 4",
  "openai-compatible": "M8 6l-6 6 6 6M16 6l6 6-6 6M14 4l-4 16",
};

function ServiceIcon({ id }: { id: ProviderId }) {
  return (
    <span className="gen-symbol" data-service={id}>
      <LineIcon size={22}>
        <path d={symbols[id]} />
      </LineIcon>
    </span>
  );
}

function AddService({
  choices,
  disabled,
  edit,
}: {
  choices: PublicProviderView[];
  disabled: boolean;
  edit: (id: ProviderId) => void;
}) {
  const { root, trigger, open, setOpen, dismiss, onKeyDown } = useButtonMenu();
  const label = copy.applicationSettings.imageGenerationPage.addService;
  return (
    <div className="gen-add" ref={root} onKeyDown={onKeyDown}>
      <DesktopButton
        size="small"
        disabled={disabled}
        aria-haspopup="menu"
        aria-expanded={open}
        onClick={(e) => {
          trigger.current = e.currentTarget;
          setOpen(!open);
        }}
      >
        {plusIcon} {label}
      </DesktopButton>
      {open && (
        <div className="gen-menu" role="menu" aria-label={label}>
          {choices.map((p) => (
            <button
              key={p.provider}
              type="button"
              role="menuitem"
              onClick={() => {
                dismiss();
                edit(p.provider);
              }}
            >
              {getProviderLabel(p)}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

const errorText = (error: unknown) =>
  error instanceof Error ? error.message : String(error);

export function GenerationSettings(props: Props) {
  const { providerConfig, onSaveProvider } = props;
  const ui = copy.applicationSettings;
  const text = ui.imageGenerationPage;
  const [editing, setEditing] = useState<ProviderId>();
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const providers = providerConfig?.providers ?? [];
  const connected = providers.filter((p) => p.hasApiKey);
  const available = providers.filter((p) => !p.hasApiKey);
  const current =
    connected.find((p) => p.provider === providerConfig?.defaultProvider) ??
    connected[0];
  const service = providers.find((p) => p.provider === editing);
  if (service)
    return (
      <ServiceEditor
        {...props}
        service={service}
        key={service.provider}
        current={current?.provider}
        close={() => setEditing(undefined)}
      />
    );

  const choose = async (value: string) => {
    const target = connected.find((p) => value.startsWith(p.provider + ":"));
    if (!target) return;
    setError("");
    setSaving(true);
    try {
      await onSaveProvider(target.provider, {
        model: value.slice(target.provider.length + 1),
        setAsDefault: true,
      });
    } catch (e) {
      setError(errorText(e));
    } finally {
      setSaving(false);
    }
  };
  return (
    <div className="settings-page generation-settings">
      <div className="settings-page__header">
        <h3>{ui.imageGeneration}</h3>
      </div>
      {!providerConfig ? (
        <p role="status">{text.loading}</p>
      ) : (
        <>
          {current && (
            <div className="gen-line gen-default">
              <div>
                <h4>{ui.providerEditor.defaultModel}</h4>
                <p>{text.defaultHint}</p>
              </div>
              <DesktopSelect
                className="app-settings-section__select"
                aria-label={ui.providerEditor.defaultModel}
                disabled={saving}
                value={current.provider + ":" + current.model}
                onChange={(e) => void choose(e.currentTarget.value)}
              >
                {connected.map((p) => (
                  <optgroup key={p.provider} label={getProviderLabel(p)}>
                    {p.model && !p.models.some((m) => m.id === p.model) && (
                      <option value={p.provider + ":" + p.model}>
                        {p.model} · {getProviderLabel(p)}
                      </option>
                    )}
                    {p.models.map((m) => (
                      <option key={m.id} value={p.provider + ":" + m.id}>
                        {m.label} · {getProviderLabel(p)}
                      </option>
                    ))}
                  </optgroup>
                ))}
              </DesktopSelect>
            </div>
          )}
          {error && (
            <div role="alert" className="dialog-card__error">
              {error}
            </div>
          )}
          <div>
            <div className="gen-line">
              <h4>{current ? text.servicesTitle : text.emptyTitle}</h4>
              {!!available.length && (
                <AddService
                  choices={available}
                  disabled={saving}
                  edit={(id) => {
                    setError("");
                    setEditing(id);
                  }}
                />
              )}
            </div>
            {!current && <p>{text.emptyDescription}</p>}
            {connected
              .sort((a, b) => Number(b === current) - Number(a === current))
              .map((p) => (
                <button
                  type="button"
                  className="gen-service"
                  key={p.provider}
                  disabled={saving}
                  aria-label={text.editProvider(getProviderLabel(p))}
                  onClick={() => {
                    setError("");
                    setEditing(p.provider);
                  }}
                >
                  <ServiceIcon id={p.provider} />
                  <span className="gen-name">
                    <strong>{getProviderLabel(p)}</strong>
                    {p === current && (
                      <span className="gen-tag">{text.defaultStatus}</span>
                    )}
                    <small>
                      {p.models.find((m) => m.id === p.model)?.label ?? p.model}
                    </small>
                  </span>
                  {chevronDownIcon("gen-go")}
                </button>
              ))}
          </div>
          <div className="gen-privacy">
            <LineIcon size={14}>
              <path d="M5 10h14v11H5zM8 10V7a4 4 0 0 1 8 0v3" />
            </LineIcon>
            {text.keyHint}
          </div>
        </>
      )}
    </div>
  );
}

function ServiceEditor({
  service,
  current,
  close,
  onTestProvider,
  onSaveProvider,
  onDeleteProvider,
}: Props & {
  service: PublicProviderView;
  current?: ProviderId;
  close: () => void;
}) {
  const ui = copy.applicationSettings;
  const text = ui.imageGenerationPage;
  const [key, setKey] = useState("");
  const [displayName, setName] = useState(service.displayName ?? "");
  const [baseUrl, setUrl] = useState(service.baseUrl ?? "");
  const [model, setModel] = useState(
    service.model || service.models[0]?.id || "",
  );
  const [custom, setCustom] = useState(service.customModels);
  const [input, setInput] = useState("");
  const [template, setTemplate] = useState<CustomModelCapabilityTemplateId>(
    "image-editing-aspect-ratio",
  );
  const [makeDefault, setDefault] = useState(!current);
  const [confirm, setConfirm] = useState(false);
  const [pending, setPending] = useState<"test" | "save" | "remove">();
  const [result, setResult] = useState<{ error: boolean; text: string }>();
  const compatible = service.provider === "openai-compatible";
  const credentials = {
    ...(key.trim() ? { apiKey: key.trim() } : {}),
    ...(compatible && baseUrl.trim() ? { baseUrl: baseUrl.trim() } : {}),
  };
  const ready =
    (service.hasApiKey || !!key.trim()) && (!compatible || !!baseUrl.trim());
  const builtIns = service.models.filter(
    (m) => !service.customModels.some((c) => c.id === m.id),
  );
  const models = [...builtIns, ...custom];
  const duplicate = models.some((m) => m.id === input.trim());
  const addModel = () => {
    const id = input.trim();
    if (!id || duplicate) return;
    setCustom([...custom, { id, label: id, capabilityTemplate: template }]);
    setModel(id);
    setInput("");
  };
  const run = async (action: "test" | "save" | "remove") => {
    setPending(action);
    setResult(undefined);
    try {
      if (action === "test") {
        if (!onTestProvider) return;
        const response = await onTestProvider(service.provider, credentials);
        const message = response.code ? text.probe[response.code] : response.message;
        setResult({
          error: !response.reachable && response.code !== "unverified",
          text: !response.reachable && response.status
            ? message + " (HTTP " + response.status + ")"
            : message,
        });
        return;
      }
      if (action === "remove") await onDeleteProvider(service.provider);
      else
        await onSaveProvider(service.provider, {
          ...credentials,
          ...(compatible ? { displayName: displayName.trim() } : {}),
          model,
          customModels: custom,
          setAsDefault: makeDefault || current === service.provider,
        });
      close();
    } catch (e) {
      setResult({ error: true, text: errorText(e) });
    } finally {
      setPending(undefined);
    }
  };
  return (
    <div className="settings-page generation-settings">
      <button
        type="button"
        className="gen-back"
        disabled={!!pending}
        onClick={close}
      >
        {chevronDownIcon("gen-prev")}
        {ui.imageGeneration}
      </button>
      <div className="settings-page__header gen-heading">
        <ServiceIcon id={service.provider} />
        <h3>{getProviderLabel(service)}</h3>
      </div>
      <fieldset
        disabled={!!pending}
        className="gen-fields"
        onChange={() => {
          setResult(undefined);
          setConfirm(false);
        }}
      >
        {compatible && (
          <>
            <label>
              {ui.providerEditor.displayName}
              <input
                value={displayName}
                placeholder={ui.nameHint}
                onChange={(e) => setName(e.target.value)}
              />
            </label>
            <label>
              Base URL
              <input
                type="url"
                value={baseUrl}
                placeholder="https://api.example.com/v1"
                onChange={(e) => setUrl(e.target.value)}
              />
            </label>
          </>
        )}
        <div className="gen-field">
          <label htmlFor="gen-api-key">
            API Key{service.hasApiKey && ui.currentKey(service.apiKeyPreview)}
          </label>
          <div className="gen-line">
            <input
              id="gen-api-key"
              type="password"
              autoComplete="new-password"
              autoFocus
              placeholder={
                service.hasApiKey
                  ? ui.keepKey
                  : copy.providersDialog.pasteApiKey
              }
              value={key}
              onChange={(e) => setKey(e.target.value)}
            />
            {onTestProvider && (
              <DesktopButton
                size="small"
                disabled={!ready}
                onClick={() => void run("test")}
              >
                {pending === "test" ? ui.testing : ui.testConnection}
              </DesktopButton>
            )}
          </div>
          {result && (
            <div
              role={result.error ? "alert" : "status"}
              className={result.error ? "dialog-card__error" : "gen-success"}
            >
              {result.text}
            </div>
          )}
        </div>
        <label>
          {copy.generateDialog.model}
          <DesktopSelect
            className="app-settings-section__select"
            value={model}
            onChange={(e) => setModel(e.target.value)}
          >
            {model && !models.some((m) => m.id === model) && (
              <option value={model}>{model}</option>
            )}
            {models.map((m) => (
              <option key={m.id} value={m.id}>
                {m.label || m.id}
              </option>
            ))}
          </DesktopSelect>
        </label>
        <details>
          <summary>{ui.customModel}</summary>
          <div className="gen-line">
            <input
              placeholder={ui.modelIdHint}
              aria-label={ui.providerEditor.modelId}
              value={input}
              onChange={(e) => setInput(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter" && !e.nativeEvent.isComposing) {
                  e.preventDefault();
                  addModel();
                }
              }}
            />
            <DesktopSelect
              className="app-settings-section__select"
              aria-label={ui.modelTemplate}
              value={template}
              onChange={(e) =>
                setTemplate(e.target.value as CustomModelCapabilityTemplateId)
              }
            >
              {(
                Object.keys(
                  CUSTOM_MODEL_CAPABILITY_TEMPLATES,
                ) as CustomModelCapabilityTemplateId[]
              ).map((id) => (
                <option key={id} value={id}>
                  {ui.modelCapabilities[id]}
                </option>
              ))}
            </DesktopSelect>
            <DesktopButton
              size="small"
              disabled={!input.trim() || duplicate}
              onClick={addModel}
            >
              {copy.linked.add}
            </DesktopButton>
          </div>
          {duplicate && <p>{text.duplicate}</p>}
          {!!custom.length && (
            <div className="v2-custom-model-chips">
              {custom.map((m) => (
                <span key={m.id} className="v2-custom-model-chip">
                  {m.id}
                  <button
                    type="button"
                    aria-label={ui.providerEditor.removeModel(m.label || m.id)}
                    onClick={() => {
                      setCustom(custom.filter((c) => c.id !== m.id));
                      if (model === m.id)
                        setModel(models.find((c) => c.id !== m.id)?.id ?? "");
                    }}
                  >
                    ×
                  </button>
                </span>
              ))}
            </div>
          )}
        </details>
        {current !== service.provider && (
          <label className="gen-check">
            <input
              type="checkbox"
              disabled={!current}
              checked={makeDefault}
              onChange={(e) => setDefault(e.target.checked)}
            />
            {text.makeDefault}
          </label>
        )}
        {confirm && <p role="alert">{text.removeHint}</p>}
        <div className="v2-settings-modal__footer">
          {service.hasApiKey && (
            <DesktopButton
              className="gen-remove"
              size="small"
              variant="link"
              onClick={() => (confirm ? void run("remove") : setConfirm(true))}
            >
              {confirm ? text.confirmRemove : text.removeService}
            </DesktopButton>
          )}
          <DesktopButton size="small" onClick={close}>
            {copy.linked.cancel}
          </DesktopButton>
          <DesktopButton
            size="small"
            disabled={!ready || !model || confirm}
            variant="primary"
            onClick={() => void run("save")}
          >
            {copy.providersDialog.save}
          </DesktopButton>
        </div>
      </fieldset>
    </div>
  );
}
