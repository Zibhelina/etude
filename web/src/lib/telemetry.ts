// The app window's side of anonymous error reports and usage telemetry (src/core/telemetry.ts has the rules,
// local deck-name hashing and offline queue). Uncaught errors, rejected promises and React render errors go
// to the core as reports; `track()` counts legacy v1 events; `trackEvent()`, `trackScreen()` and `[data-track]`
// clicks feed the structured v2 stream.
// Nothing here runs in a dev build, in an automated browser (unless ETUDE_TELEMETRY=1) or when the core says
// this app doesn't send (the `etude serve` an agent started, ETUDE_TELEMETRY=0).
import { useEffect, type RefObject } from "react";
import { isAutomatedBrowser, scrub } from "../../../src/core/traffic-core.ts";
import { api } from "@/lib/api";

let state: "unknown" | "on" | "off" = "unknown";
let ready: Promise<void> | null = null;
let checkedAt = 0;
const recent = new Map<string, number>();
let sentThisMinute = 0;
let minute = 0;

let activeScreen = "";
let screenEnteredAt = 0;
let hiddenAt = 0;
const seenImpressions = new Set<string>();
const RESUME_GAP_MS = 30 * 60_000;

// Noise browsers raise that says nothing about Etude.
const IGNORE = [/ResizeObserver loop/i, /^Script error\.?$/i, /Load failed$/i, /Failed to fetch$/i, /NetworkError when attempting/i, /The operation was aborted/i];

function check(): Promise<void> {
  // "Off" is looked at again after a minute (an engine restarting, a core still starting up).
  if (ready && state === "off" && Date.now() - checkedAt > 60_000) ready = null;
  if (!ready) checkedAt = Date.now();
  if (!ready)
    ready = api.telemetry().then(
      (t) => {
        // Automated browsers (tests, scripts) send nothing unless ETUDE_TELEMETRY=1 says so.
        const automated = isAutomatedBrowser(navigator);
        state = t.active && (!automated || t.forced) ? "on" : "off";
      },
      () => {
        state = "off";
      },
    );
  return ready;
}

/** Sends an error to the core as an anonymous report (at most 10 a minute, each distinct message once a minute). */
export function reportError(kind: string, err: unknown) {
  if (import.meta.env.DEV) return;
  const e = err as { name?: string; message?: string; stack?: string } | undefined;
  const raw = e && typeof e === "object" && e.message ? `${e.name ?? "Error"}: ${e.message}` : String(err);
  if (IGNORE.some((r) => r.test(raw))) return;
  const message = scrub(raw);
  const stack = scrub(typeof e?.stack === "string" ? e.stack : "");
  const now = Date.now();
  if (now - minute > 60_000) (minute = now), (sentThisMinute = 0);
  if (sentThisMinute >= 10 || now - (recent.get(message) ?? 0) < 60_000) return;
  recent.set(message, now);
  sentThisMinute++;
  void check().then(() => {
    if (state === "on") void api.telemetryReport({ kind, message, stack }).catch(() => {});
  });
}

/** Adds one to a legacy v1 usage counter (counted only when usage stats are on). */
export function track(name: string) {
  if (import.meta.env.DEV) return;
  void check().then(() => {
    if (state === "on") void api.telemetryEvent(name).catch(() => {});
  });
}

export interface TrackEventData {
  screen?: string;
  target?: string;
  deckName?: string;
  deckSource?: "" | "market" | "custom" | "anki";
  deckId?: string;
  props?: Record<string, unknown>;
}

/** Sends a structured v2 behavioral event to the core (private deck names are hashed locally before storage). */
export function trackEvent(event: string, data: TrackEventData = {}) {
  if (import.meta.env.DEV) return;
  const screen = data.screen ?? (activeScreen || undefined);
  void check().then(() => {
    if (state === "on") void api.telemetryTrack({ event, ...data, screen }).catch(() => {});
  });
}

/** Maps an app pathname to a clean, low-cardinality screen token (never includes user IDs or deck names). */
export function screenFromPath(path: string): string {
  const p = path.replace(/\/+$/, "") || "/";
  if (p === "/") return "decks";
  if (p.startsWith("/types")) return "types";
  const seg = p.slice(1).split("/")[0]?.toLowerCase() ?? "decks";
  return /^[a-z0-9_-]{1,32}$/.test(seg) ? seg : "other";
}

export function currentScreen(): string {
  return activeScreen;
}

/** Records a screen transition (`screen.view`) with `from_screen` and elapsed `prev_dwell_ms`. */
export function trackScreen(screen: string) {
  if (!screen || screen === activeScreen) return;
  const now = Date.now();
  const prev = activeScreen;
  const dwell = prev && screenEnteredAt ? Math.max(0, Math.min(24 * 3600_000, now - screenEnteredAt)) : undefined;
  activeScreen = screen;
  screenEnteredAt = now;
  trackEvent("screen.view", {
    screen,
    props: {
      ...(prev ? { from_screen: prev } : {}),
      ...(dwell !== undefined ? { prev_dwell_ms: dwell } : {}),
    },
  });
}

/** Records a `ui.impression` once per session for a (screen, target) pair so CTR and ignored buttons can be measured. */
export function trackImpression(target: string, screen?: string) {
  if (!target) return;
  const scr = screen ?? activeScreen;
  const key = `${scr}|${target}`;
  if (seenImpressions.has(key)) return;
  seenImpressions.add(key);
  trackEvent("ui.impression", { screen: scr, target });
}

/** React hook: records a `ui.impression` once per session when `ref` enters the viewport. */
export function useTrackImpression(ref: RefObject<HTMLElement | null>, target: string, screen?: string) {
  useEffect(() => {
    const el = ref.current;
    if (!el || !target) return;
    if (typeof IntersectionObserver === "undefined") {
      trackImpression(target, screen);
      return;
    }
    const obs = new IntersectionObserver(
      (entries) => {
        if (entries.some((e) => e.isIntersecting)) {
          trackImpression(target, screen);
          obs.disconnect();
        }
      },
      { threshold: 0.25 },
    );
    obs.observe(el);
    return () => obs.disconnect();
  }, [ref, target, screen]);
}

function endSession(reason: "background" | "close") {
  if (import.meta.env.DEV || state !== "on") return;
  void api.telemetryEndSession({ reason, screen: activeScreen || undefined, flush: true }).catch(() => {});
}

function handleBackground() {
  if (hiddenAt) return;
  hiddenAt = Date.now();
  endSession("background");
}

function handleForeground() {
  if (!hiddenAt) return;
  const away = Date.now() - hiddenAt;
  hiddenAt = 0;
  if (away >= RESUME_GAP_MS) {
    seenImpressions.clear();
    trackEvent("session.start", { screen: activeScreen || undefined, props: { trigger: "resume" } });
  }
}

type DesktopTelemetry = { pending?: () => Promise<{ kind: string; message: string; stack?: string }[]> };

/** Listens for uncaught errors, declarative `[data-track]` clicks, session lifecycle, and desktop main-process errors. */
export function startTelemetry() {
  if (import.meta.env.DEV) return;
  window.addEventListener("error", (ev) => reportError("window.error", ev.error ?? ev.message));
  window.addEventListener("unhandledrejection", (ev) => reportError("window.rejection", ev.reason));
  track("app.open");
  trackEvent("session.start", { screen: screenFromPath(location.pathname), props: { trigger: "cold_launch" } });

  // Declarative UI click tracking: any element with `data-track="screen.action"` emits `ui.click`.
  document.addEventListener(
    "click",
    (ev) => {
      const targetEl = (ev.target as HTMLElement | null)?.closest?.<HTMLElement>("[data-track]");
      if (!targetEl) return;
      const target = targetEl.dataset.track?.trim();
      if (!target) return;
      const deckName = targetEl.dataset.trackDeck?.trim() || undefined;
      trackEvent("ui.click", { screen: activeScreen || screenFromPath(location.pathname), target, deckName });
    },
    true,
  );

  // Web & Desktop visibility/close lifecycle.
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "hidden") handleBackground();
    else handleForeground();
  });
  window.addEventListener("pagehide", () => endSession("close"));

  // Mobile (Capacitor iOS/Android) app state changes from src/browser/native-shell.ts.
  window.addEventListener("etude:app-state", (ev) => {
    const active = (ev as CustomEvent<{ isActive?: boolean }>).detail?.isActive;
    if (active === false) handleBackground();
    else if (active === true) handleForeground();
  });

  const desk = (globalThis as { etudeDesktop?: { telemetry?: DesktopTelemetry } }).etudeDesktop?.telemetry;
  void desk?.pending?.()
    .then((list) => {
      for (const r of list ?? [])
        void check().then(() => {
          if (state === "on") void api.telemetryReport({ kind: r.kind, message: scrub(r.message), stack: scrub(r.stack ?? "") }).catch(() => {});
        });
    })
    .catch(() => {});
}
