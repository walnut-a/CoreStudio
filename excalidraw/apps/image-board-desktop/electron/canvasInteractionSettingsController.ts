import {
  DEFAULT_TRACKPAD_ZOOM_SPEED,
  type DesktopCanvasInteractionSettings,
  type DesktopCanvasPreferences,
  type TrackpadZoomSpeed,
} from "../src/shared/canvasInteractionSettings";

interface CanvasInteractionSettingsStore {
  load: () => Promise<DesktopCanvasInteractionSettings>;
  save: (
    trackpadZoomSpeed: TrackpadZoomSpeed,
  ) => Promise<DesktopCanvasInteractionSettings>;
  saveNavigationCollapsed: (
    collapsed: boolean,
  ) => Promise<DesktopCanvasInteractionSettings>;
  savePreferences: (
    preferences: Partial<DesktopCanvasPreferences>,
  ) => Promise<DesktopCanvasInteractionSettings>;
}

interface CanvasInteractionSettingsControllerOptions {
  store: CanvasInteractionSettingsStore;
  onSettingsChanged: (settings: DesktopCanvasInteractionSettings) => void;
}

export const createCanvasInteractionSettingsController = ({
  store,
  onSettingsChanged,
}: CanvasInteractionSettingsControllerOptions) => {
  let settings: DesktopCanvasInteractionSettings = {
    schemaVersion: 1,
    trackpadZoomSpeed: DEFAULT_TRACKPAD_ZOOM_SPEED,
  };

  const apply = (nextSettings: DesktopCanvasInteractionSettings) => {
    settings = nextSettings;
    onSettingsChanged(settings);
    return settings;
  };

  return {
    initialize: async () => apply(await store.load()),
    getSettings: () => settings,
    saveNavigationCollapsed: async (collapsed: boolean) => {
      const previous = settings;
      const optimistic: DesktopCanvasInteractionSettings = {
        ...settings,
        navigationCollapsed: collapsed,
      };
      apply(optimistic);
      try {
        const persisted = await store.saveNavigationCollapsed(collapsed);
        settings = persisted;
        return persisted;
      } catch (error) {
        apply(previous);
        throw error;
      }
    },
    saveTrackpadZoomSpeed: async (trackpadZoomSpeed: TrackpadZoomSpeed) =>
      apply(await store.save(trackpadZoomSpeed)),
    savePreferences: async (preferences: Partial<DesktopCanvasPreferences>) =>
      apply(await store.savePreferences(preferences)),
  };
};
