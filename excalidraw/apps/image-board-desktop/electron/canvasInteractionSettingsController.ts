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
  let mutationSeq = 0;

  const apply = (nextSettings: DesktopCanvasInteractionSettings) => {
    settings = nextSettings;
    onSettingsChanged(settings);
    return settings;
  };

  return {
    initialize: async () => {
      const seq = ++mutationSeq;
      const loaded = await store.load();
      return seq === mutationSeq ? apply(loaded) : settings;
    },
    getSettings: () => settings,
    saveNavigationCollapsed: async (collapsed: boolean) => {
      const seq = ++mutationSeq;
      const previous = settings;
      const optimistic: DesktopCanvasInteractionSettings = {
        ...settings,
        navigationCollapsed: collapsed,
      };
      apply(optimistic);
      try {
        const persisted = await store.saveNavigationCollapsed(collapsed);
        if (seq === mutationSeq) {
          settings = persisted;
        }
        return persisted;
      } catch (error) {
        if (seq === mutationSeq) {
          apply(previous);
        }
        throw error;
      }
    },
    saveTrackpadZoomSpeed: async (trackpadZoomSpeed: TrackpadZoomSpeed) => {
      const seq = ++mutationSeq;
      const persisted = await store.save(trackpadZoomSpeed);
      return seq === mutationSeq ? apply(persisted) : settings;
    },
    savePreferences: async (preferences: Partial<DesktopCanvasPreferences>) => {
      const seq = ++mutationSeq;
      const persisted = await store.savePreferences(preferences);
      return seq === mutationSeq ? apply(persisted) : settings;
    },
  };
};
