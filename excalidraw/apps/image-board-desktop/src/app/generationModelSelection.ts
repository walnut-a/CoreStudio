import {
  getDefaultModel,
  getConfiguredProviderIds,
  getProviderModels,
} from "../shared/providerCatalog";
import type {
  ProviderConfigurationSnapshot,
  PublicProviderSettings,
} from "../shared/desktopBridgeTypes";
import type { ProviderId } from "../shared/providerTypes";

export interface GenerationModelSelection {
  provider: ProviderId;
  model: string;
}

type MutableCurrent<T> = {
  current: T;
};

const getDefaultModelForProvider = (
  provider: ProviderId,
  providerSettings: PublicProviderSettings | null,
) => providerSettings?.[provider]?.defaultModel || getDefaultModel(provider);

export const getKnownModelForProvider = (
  provider: ProviderId,
  model: string | undefined,
  providerSettings: PublicProviderSettings | null,
) => {
  const fallbackModel = getDefaultModelForProvider(provider, providerSettings);
  if (!model) {
    return fallbackModel;
  }

  const providerModels = getProviderModels(
    provider,
    providerSettings?.[provider]?.customModels ?? [],
  );

  return providerModels[model] ? model : fallbackModel;
};

export const runGenerationModelSelectionRememberAction = ({
  selection,
  selectionLockedRef,
  rememberedSelectionRef,
  rememberSelection,
}: {
  selection: GenerationModelSelection;
  selectionLockedRef: MutableCurrent<boolean>;
  rememberedSelectionRef: MutableCurrent<GenerationModelSelection | null>;
  rememberSelection: (selection: GenerationModelSelection) => void;
}) => {
  selectionLockedRef.current = true;
  rememberedSelectionRef.current = selection;
  rememberSelection(selection);

  return {
    selectionLocked: true,
    rememberedSelection: selection,
  };
};

export const createGenerationModelSelectionRendererActions = ({
  selectionLockedRef,
  rememberedSelectionRef,
  rememberSelection,
}: {
  selectionLockedRef: MutableCurrent<boolean>;
  rememberedSelectionRef: MutableCurrent<GenerationModelSelection | null>;
  rememberSelection: (selection: GenerationModelSelection) => void;
}) => ({
  rememberSelection: (selection: GenerationModelSelection) =>
    runGenerationModelSelectionRememberAction({
      selection,
      selectionLockedRef,
      rememberedSelectionRef,
      rememberSelection,
    }),
});

export const resolvePreferredGenerationModelSelection = ({
  configuration,
  rememberedSelection,
}: {
  configuration: ProviderConfigurationSnapshot | null;
  rememberedSelection: GenerationModelSelection | null;
}): GenerationModelSelection | null => {
  const providerSettings = configuration?.providers ?? null;
  const configuredProviders = getConfiguredProviderIds(providerSettings);
  if (!configuredProviders.length) {
    return null;
  }

  const configuredProvider =
    rememberedSelection &&
    configuredProviders.includes(rememberedSelection.provider)
      ? rememberedSelection.provider
      : configuration?.defaultProvider &&
        configuredProviders.includes(configuration.defaultProvider)
      ? configuration.defaultProvider
      : configuredProviders[0];

  return {
    provider: configuredProvider,
    model: getKnownModelForProvider(
      configuredProvider,
      rememberedSelection?.provider === configuredProvider
        ? rememberedSelection.model
        : undefined,
      providerSettings,
    ),
  };
};
