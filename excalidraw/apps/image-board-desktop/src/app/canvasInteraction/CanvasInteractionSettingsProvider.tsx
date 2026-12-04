import {
  createContext,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from "react";

import {
  DEFAULT_TRACKPAD_ZOOM_SPEED,
  normalizeCanvasPreferences,
  type DesktopCanvasInputDevice,
  type DesktopCanvasInteractionSettings,
  type DesktopCanvasTheme,
  type TrackpadZoomSpeed,
} from "../../shared/canvasInteractionSettings";

interface CanvasInteractionSettingsContextValue
  extends DesktopCanvasInteractionSettings {
  inputDevice: DesktopCanvasInputDevice;
  appTheme?: DesktopCanvasTheme;
  setTrackpadZoomSpeed: (speed: TrackpadZoomSpeed) => Promise<void>;
  setInputDevice: (device: DesktopCanvasInputDevice) => Promise<void>;
  setAppTheme: (theme: DesktopCanvasTheme) => Promise<void>;
}

const CanvasInteractionSettingsContext =
  createContext<CanvasInteractionSettingsContextValue | null>(null);

const DEFAULT_SETTINGS: DesktopCanvasInteractionSettings = {
  schemaVersion: 1,
  trackpadZoomSpeed: DEFAULT_TRACKPAD_ZOOM_SPEED,
};

export const CanvasInteractionSettingsProvider = ({
  children,
}: {
  children: ReactNode;
}) => {
  const [settings, setSettings] =
    useState<DesktopCanvasInteractionSettings>(DEFAULT_SETTINGS);

  useEffect(() => {
    let active = true;
    let receivedChange = false;
    const unsubscribe =
      window.imageBoardDesktop?.onCanvasInteractionSettingsChanged?.(
        (nextSettings) => {
          if (active) {
            receivedChange = true;
            setSettings(nextSettings);
          }
        },
      );
    void window.imageBoardDesktop
      ?.loadCanvasInteractionSettings?.()
      .then((loadedSettings) => {
        if (active && !receivedChange) {
          setSettings(loadedSettings);
        }
      });
    return () => {
      active = false;
      unsubscribe?.();
    };
  }, []);

  const value = useMemo<CanvasInteractionSettingsContextValue>(() => {
    const savePreferencesPatch = async (
      patch: Partial<{
        inputDevice: DesktopCanvasInputDevice;
        theme: DesktopCanvasTheme;
      }>,
    ) => {
      if (window.imageBoardDesktop?.saveCanvasPreferences) {
        const saved = await window.imageBoardDesktop.saveCanvasPreferences(
          patch,
        );
        setSettings(saved);
      } else {
        setSettings((current) => ({
          ...current,
          canvasPreferences: normalizeCanvasPreferences({
            ...current.canvasPreferences,
            ...patch,
          }),
        }));
      }
    };

    return {
      ...settings,
      inputDevice: settings.canvasPreferences?.inputDevice ?? "auto",
      appTheme: settings.canvasPreferences?.theme,
      setTrackpadZoomSpeed: async (speed) => {
        const savedSettings =
          await window.imageBoardDesktop?.saveTrackpadZoomSpeed?.(speed);
        setSettings(
          savedSettings ?? {
            ...settings,
            schemaVersion: 1,
            trackpadZoomSpeed: speed,
          },
        );
      },
      setInputDevice: (inputDevice) => savePreferencesPatch({ inputDevice }),
      setAppTheme: (theme) => savePreferencesPatch({ theme }),
    };
  }, [settings]);

  return (
    <CanvasInteractionSettingsContext.Provider value={value}>
      {children}
    </CanvasInteractionSettingsContext.Provider>
  );
};

export const useCanvasInteractionSettings = () => {
  const value = useContext(CanvasInteractionSettingsContext);
  if (!value) {
    throw new Error(
      "useCanvasInteractionSettings must be used inside CanvasInteractionSettingsProvider",
    );
  }
  return value;
};
