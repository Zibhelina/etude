import { useSyncExternalStore } from "react";

export const WINTER_COMPOSER_SNOW_KEY = "etude.winter.composerSnow";
export const WINTER_EVENT = "etude:winter-prefs";
export const WINTER_GREETING_SEEN_KEY = "etude.winter.greetingSeen2026";
export const WINTER_GREETING_OPEN_EVENT = "etude:winter-greeting-open";

const browser = globalThis as { window?: EventTarget };
let sessionOverride: boolean | undefined;
let greetingSeenInMemory = false;

export function isWinterSeason(date = new Date()): boolean {
  const m = date.getMonth();
  const d = date.getDate();
  return (m === 10 && d >= 15) || m === 11 || (m === 0 && d <= 15);
}

export function hasSeenWinterGreeting(): boolean {
  if (greetingSeenInMemory) return true;
  try {
    return localStorage.getItem(WINTER_GREETING_SEEN_KEY) === "1";
  } catch {
    return false;
  }
}

export function markWinterGreetingSeen(): void {
  try {
    localStorage.setItem(WINTER_GREETING_SEEN_KEY, "1");
    greetingSeenInMemory = false;
  } catch {
    greetingSeenInMemory = true;
  }
}

export function shouldShowWinterGreeting(date = new Date(), search = typeof location !== "undefined" ? location.search : ""): boolean {
  return new URLSearchParams(search).get("winter-card") === "1" || (isWinterSeason(date) && !hasSeenWinterGreeting());
}

/** Routes where the seasonal booster-pack greeting may auto-open on a calm launch. */
export function isWinterGreetingLandingRoute(path: string, search = ""): boolean {
  if (path === "/start" || path === "/decks") return true;
  if (path === "/") {
    const params = new URLSearchParams(search);
    return !params.has("library") && !params.has("archive");
  }
  return false;
}

export function openWinterGreeting(): void {
  browser.window?.dispatchEvent(new CustomEvent(WINTER_GREETING_OPEN_EVENT));
}

export function getComposerSnowEnabled(date?: Date): boolean {
  if (sessionOverride !== undefined) return sessionOverride;
  try {
    const value = localStorage.getItem(WINTER_COMPOSER_SNOW_KEY);
    if (value === "0" || value === "1") return value === "1";
  } catch {
    // Storage can be absent or blocked.
  }
  return isWinterSeason(date);
}

export function setComposerSnowEnabled(enabled: boolean): void {
  try {
    localStorage.setItem(WINTER_COMPOSER_SNOW_KEY, enabled ? "1" : "0");
    sessionOverride = undefined;
  } catch {
    if (browser.window) sessionOverride = enabled;
  }
  browser.window?.dispatchEvent(new CustomEvent(WINTER_EVENT, { detail: { composerSnow: enabled } }));
}

function subscribe(notify: () => void) {
  const { window } = browser;
  if (!window) return () => {};
  const onStorage = (event: Event) => {
    if ("key" in event && (event.key === WINTER_COMPOSER_SNOW_KEY || event.key === null)) {
      sessionOverride = undefined;
      notify();
    }
  };
  window.addEventListener(WINTER_EVENT, notify);
  window.addEventListener("storage", onStorage);
  return () => {
    window.removeEventListener(WINTER_EVENT, notify);
    window.removeEventListener("storage", onStorage);
  };
}

export function useComposerSnow(): [boolean, (enabled: boolean) => void] {
  return [useSyncExternalStore(subscribe, getComposerSnowEnabled, isWinterSeason), setComposerSnowEnabled];
}
