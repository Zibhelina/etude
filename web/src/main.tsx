import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import "./index.css";
import "./components/ui/workspace.css";
import "./phone-cleanup.css";
import "./agent-type.css";
import "./lib/plugin-ui.css";
import { LectureHost } from "@/components/lecture-host";
import { App } from "./App";
import { startThemeSync } from "@/lib/theme";
import { startReduceMotion } from "@/lib/reduce-motion";
import { startAppZoom } from "@/lib/app-zoom";
import { I18nProvider, startI18n } from "@/lib/i18n";
import { isAndroidApp, isIOSApp } from "@/lib/platform";
import { startViewRemote } from "@/lib/view-remote";
import { startTelemetry } from "@/lib/telemetry";
import { syncBrowserTrafficFromUrl } from "@/lib/traffic";
import { startActivity } from "@/lib/activity";
import { startScrollbars } from "@/lib/scrollbar";
import { ErrorBoundary } from "@/components/error-boundary";
import { applyDevice } from "@/lib/device";
import { startLiveReload } from "@/lib/live-reload";

void syncBrowserTrafficFromUrl();

// Phone or desktop, decided once for the session (lib/device.ts); CSS reads it from <html data-device>.
applyDevice();

// index.html already applied the cached theme; this confirms it with the server.
startThemeSync();
// Motion preference (Settings → Appearance → Reduce motion).
startReduceMotion();
// Device-local global zoom level (Settings → Appearance → Zoom).
startAppZoom();
// Interface language (Settings → Appearance → Language), updates <html lang> and Electron menus.
startI18n();
// The scrollbar that only shows while something scrolls.
startScrollbars();
// iOS / Android store apps: in-app purchase transactions waiting for the Sync server, and new ones as they come.
if (isIOSApp() || isAndroidApp()) {
  void import("@/lib/storekit").then((m) => m.startStoreKit()).catch(() => {});
}
startViewRemote();
// Anonymous error reports and usage counts, as Settings → Privacy allows.
startTelemetry();
// Your own activity for Stats, only if Settings → Privacy → Activity is on (lib/activity.ts).
startActivity();
// A new build of the app on the server: this window reloads itself on it at a safe moment.
startLiveReload();

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <ErrorBoundary>
      <I18nProvider>
        <App />
        <LectureHost />
      </I18nProvider>
    </ErrorBoundary>
  </StrictMode>,
);
