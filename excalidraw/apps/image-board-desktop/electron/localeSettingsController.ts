import type {
  DesktopLocalePreference,
  DesktopLocaleSettings,
} from "../src/shared/desktopLocale";

interface LocaleSettingsStore {
  load: () => Promise<DesktopLocaleSettings>;
  save: (preference: DesktopLocalePreference) => Promise<DesktopLocaleSettings>;
}

interface LocaleSettingsControllerOptions {
  store: LocaleSettingsStore;
  onSettingsChanged: (settings: DesktopLocaleSettings) => void;
}

export const createLocaleSettingsController = ({
  store,
  onSettingsChanged,
}: LocaleSettingsControllerOptions) => {
  let settings: DesktopLocaleSettings = {
    preference: "system",
    locale: "en",
  };

  const apply = (nextSettings: DesktopLocaleSettings) => {
    settings = nextSettings;
    onSettingsChanged(settings);
    return settings;
  };

  return {
    initialize: async () => apply(await store.load()),
    getSettings: () => settings,
    savePreference: async (preference: DesktopLocalePreference) =>
      apply(await store.save(preference)),
  };
};
