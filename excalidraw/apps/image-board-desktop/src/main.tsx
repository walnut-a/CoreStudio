import { lazy, StrictMode, Suspense } from "react";
import { createRoot } from "react-dom/client";

import "./app/App.css";
import { DesktopShellApp } from "./app/DesktopShellApp";
import { RuntimeIdentityBadge } from "./app/components/RuntimeIdentityBadge";
import {
  DesktopLocaleProvider,
  useDesktopLocale,
} from "./app/localization/DesktopLocaleProvider";
import {
  CanvasInteractionSettingsProvider,
  useCanvasInteractionSettings,
} from "./app/canvasInteraction/CanvasInteractionSettingsProvider";
import { parseDesktopRendererRoute } from "./shared/desktopRendererRoute";

const ProjectApp = lazy(() => import("./app/App"));

const LocalizedApp = () => {
  const { locale, preference, setPreference } = useDesktopLocale();
  const { trackpadZoomSpeed, setTrackpadZoomSpeed, navigationCollapsed } =
    useCanvasInteractionSettings();
  const route = parseDesktopRendererRoute(window.location.href);
  if (route.mode === "shell") {
    return (
      <DesktopShellApp
        navigationCollapsed={navigationCollapsed}
        localePreference={preference}
        onLocalePreferenceChange={setPreference}
        trackpadZoomSpeed={trackpadZoomSpeed}
        onTrackpadZoomSpeedChange={setTrackpadZoomSpeed}
      />
    );
  }
  return (
    <Suspense fallback={null}>
      <ProjectApp
        navigationCollapsed={route.mode === "project" && navigationCollapsed}
        locale={locale}
        localePreference={preference}
        onLocalePreferenceChange={setPreference}
        trackpadZoomSpeed={trackpadZoomSpeed}
        onTrackpadZoomSpeedChange={setTrackpadZoomSpeed}
        desktopProjectPath={
          route.mode === "project" ? route.projectPath : undefined
        }
      />
    </Suspense>
  );
};

const rootElement = document.getElementById("root");

if (!rootElement) {
  throw new Error("Root element not found.");
}

createRoot(rootElement).render(
  <StrictMode>
    <DesktopLocaleProvider>
      <CanvasInteractionSettingsProvider>
        <LocalizedApp />
        <RuntimeIdentityBadge />
      </CanvasInteractionSettingsProvider>
    </DesktopLocaleProvider>
  </StrictMode>,
);
