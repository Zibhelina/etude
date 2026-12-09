// Device-local offline spelling & diacritic preferences stored in localStorage.
// Uses useSyncExternalStore + custom "etude:spelling" event (matching i18n.tsx)
// and guards browser globals so Node unit tests can import this module directly.
import { useSyncExternalStore } from "react";
import {
  APPROVED_LOCALES,
  PSEUDO_LOCALE,
  SOURCE_LOCALE,
  resolveLocale,
  type PlannedLocale,
} from "../../../src/i18n/locales.ts";
import { SPELL_LOCALE_MODE, type SpellLocaleMode } from "./spell-engine.ts";

export { SPELL_LOCALE_MODE, type SpellLocaleMode };

export const SPELL_PREFS_KEY = "etude.spelling";
export const SPELL_PREFS_EVENT = "etude:spelling";

export const LATIN_SPELL_LOCALES = new Set<PlannedLocale>([
  "en",
  "pt-BR",
  "es",
  "fr",
  "de",
  "it",
  "nl",
  "pl",
  "tr",
  "vi",
  "id",
]);

export const SUPPORTED_SPELL_LOCALES: PlannedLocale[] = APPROVED_LOCALES.filter(
  (l) => SPELL_LOCALE_MODE[l] !== "ime",
);

export const IME_SPELL_LOCALES: PlannedLocale[] = APPROVED_LOCALES.filter(
  (l) => SPELL_LOCALE_MODE[l] === "ime",
);

const SUPPORTED_SET = new Set<string>(SUPPORTED_SPELL_LOCALES);
const AUTO_MAX_LANGUAGES = 3;

export interface SpellPrefs {
  enabled: boolean;
  mode: "auto" | "custom";
  languages: PlannedLocale[];
  accents: boolean;
  typos: boolean;
  ignored: string[];
}

const DEFAULT_PREFS: SpellPrefs = {
  enabled: true,
  mode: "auto",
  languages: [],
  accents: true,
  typos: true,
  ignored: [],
};

interface StorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

interface NavigatorLike {
  languages?: readonly string[];
  language?: string;
}

interface WindowLike {
  addEventListener(type: string, listener: (e: { key?: string | null }) => void): void;
  dispatchEvent(event: unknown): boolean;
}

function getStorage(): StorageLike | undefined {
  try {
    return (globalThis as { localStorage?: StorageLike }).localStorage;
  } catch {
    return undefined;
  }
}

function browserLangs(): readonly string[] {
  const nav = (globalThis as { navigator?: NavigatorLike }).navigator;
  if (!nav) return [SOURCE_LOCALE];
  if (Array.isArray(nav.languages) && nav.languages.length > 0) return nav.languages;
  return nav.language ? [nav.language] : [SOURCE_LOCALE];
}

function isSupportedSpellLocale(value: unknown): value is PlannedLocale {
  return typeof value === "string" && SUPPORTED_SET.has(value);
}

function matchSupportedSpellLocale(raw: string): PlannedLocale | null {
  if (typeof raw !== "string") return null;
  const cleaned = raw.trim().replace(/_/g, "-");
  if (!cleaned) return null;
  const base = cleaned.split("-")[0]?.toLowerCase() ?? "";
  if (!base) return null;
  // resolveLocale falls back to "en" on unknown tags; guard so e.g. "sv-SE" doesn't masquerade as English.
  const resolved = resolveLocale(cleaned, APPROVED_LOCALES);
  if (resolved === PSEUDO_LOCALE) return null;
  if (resolved === SOURCE_LOCALE && base !== "en") return null;
  if (SPELL_LOCALE_MODE[resolved] === "ime") return null;
  return SUPPORTED_SET.has(resolved) ? resolved : null;
}

function dedupeSupported(list: readonly unknown[]): PlannedLocale[] {
  const out: PlannedLocale[] = [];
  const seen = new Set<PlannedLocale>();
  for (const item of list) {
    if (!isSupportedSpellLocale(item) || seen.has(item)) continue;
    seen.add(item);
    out.push(item);
  }
  return out;
}

function normalizeIgnoredWord(raw: string): string {
  return raw.trim().normalize("NFC").replace(/\u0130/g, "i").toLowerCase();
}

function dedupeIgnored(list: readonly unknown[]): string[] {
  const out: string[] = [];
  const seen = new Set<string>();
  for (const item of list) {
    if (typeof item !== "string") continue;
    const clean = normalizeIgnoredWord(item);
    if (!clean || seen.has(clean)) continue;
    seen.add(clean);
    out.push(clean);
  }
  return out;
}

/**
 * Resolves initial automatic writing languages from the active Etude locale and
 * browser/OS `navigator.languages`. Skips IME-handled CJK locales, deduplicates
 * preserving priority order, caps at 3 languages, and falls back to `["en"]`.
 */
export function resolveAutoSpellLanguages(
  appLocale: string,
  systemLangs: readonly string[],
): PlannedLocale[] {
  const out: PlannedLocale[] = [];
  const seen = new Set<PlannedLocale>();
  const add = (tag: string) => {
    if (out.length >= AUTO_MAX_LANGUAGES) return;
    const hit = matchSupportedSpellLocale(tag);
    if (!hit || seen.has(hit)) return;
    seen.add(hit);
    out.push(hit);
  };
  add(appLocale);
  for (const tag of systemLangs) {
    add(tag);
    if (out.length >= AUTO_MAX_LANGUAGES) break;
  }
  return out.length > 0 ? out : ["en"];
}

/** Returns the active writing languages after resolving `"auto"` or sanitizing `"custom"`. */
export function effectiveSpellLanguages(
  prefs: SpellPrefs,
  appLocale: string,
  systemLangs?: readonly string[],
): PlannedLocale[] {
  if (prefs.mode === "auto") {
    return resolveAutoSpellLanguages(appLocale, systemLangs ?? browserLangs());
  }
  const clean = dedupeSupported(prefs.languages);
  return clean.length > 0
    ? clean
    : resolveAutoSpellLanguages(appLocale, systemLangs ?? browserLangs());
}

function sanitizePrefs(raw: unknown): SpellPrefs {
  if (!raw || typeof raw !== "object") return { ...DEFAULT_PREFS };
  const obj = raw as Record<string, unknown>;
  const accents = typeof obj.accents === "boolean" ? obj.accents : true;
  const typos = typeof obj.typos === "boolean" ? obj.typos : true;
  const rawEnabled = typeof obj.enabled === "boolean" ? obj.enabled : true;
  const enabled = !accents && !typos ? false : rawEnabled;
  const mode = obj.mode === "custom" ? "custom" : "auto";
  const languages = Array.isArray(obj.languages) ? dedupeSupported(obj.languages) : [];
  const ignored = Array.isArray(obj.ignored) ? dedupeIgnored(obj.ignored) : [];
  return { enabled, mode, languages, accents, typos, ignored };
}

function readStoredPrefs(): SpellPrefs {
  const storage = getStorage();
  if (!storage) return { ...DEFAULT_PREFS };
  try {
    const raw = storage.getItem(SPELL_PREFS_KEY);
    if (!raw) return { ...DEFAULT_PREFS };
    return sanitizePrefs(JSON.parse(raw));
  } catch {
    return { ...DEFAULT_PREFS };
  }
}

function sameStringArray(a: readonly string[], b: readonly string[]): boolean {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return false;
  return true;
}

function samePrefs(a: SpellPrefs, b: SpellPrefs): boolean {
  return (
    a.enabled === b.enabled &&
    a.mode === b.mode &&
    a.accents === b.accents &&
    a.typos === b.typos &&
    sameStringArray(a.languages, b.languages) &&
    sameStringArray(a.ignored, b.ignored)
  );
}

let snapshot: SpellPrefs = readStoredPrefs();
const listeners = new Set<() => void>();

function emit(): void {
  for (const fn of listeners) fn();
  const win = (globalThis as { window?: WindowLike }).window;
  const CustomEvt = (globalThis as { CustomEvent?: new (type: string, init?: { detail?: unknown }) => unknown }).CustomEvent;
  if (win && typeof win.dispatchEvent === "function" && typeof CustomEvt === "function") {
    win.dispatchEvent(new CustomEvt(SPELL_PREFS_EVENT, { detail: snapshot }));
  }
}

function commit(next: SpellPrefs, persist = true): void {
  const clean = sanitizePrefs(next);
  if (samePrefs(snapshot, clean)) return;
  snapshot = clean;
  if (persist) {
    try {
      getStorage()?.setItem(SPELL_PREFS_KEY, JSON.stringify(clean));
    } catch {}
  }
  emit();
}

/** Re-reads spelling preferences from localStorage (used by cross-tab sync and tests). */
export function syncSpellPrefsFromStorage(): void {
  const next = readStoredPrefs();
  if (!samePrefs(snapshot, next)) {
    snapshot = next;
    for (const fn of listeners) fn();
  }
}

const win = (globalThis as { window?: WindowLike }).window;
if (win && typeof win.addEventListener === "function") {
  win.addEventListener("storage", (e) => {
    if (e.key == null || e.key === SPELL_PREFS_KEY) {
      syncSpellPrefsFromStorage();
    }
  });
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function getSpellPrefs(): SpellPrefs {
  return snapshot;
}

export function useSpellPrefs(): SpellPrefs {
  return useSyncExternalStore(subscribe, getSpellPrefs, getSpellPrefs);
}

export function setSpellEnabled(on: boolean): void {
  const next = Boolean(on);
  // If both sub-toggles were previously flipped off (auto-disabling master), restore both when re-enabling.
  if (next && !snapshot.accents && !snapshot.typos) {
    commit({ ...snapshot, enabled: true, accents: true, typos: true });
    return;
  }
  commit({ ...snapshot, enabled: next });
}

export function setSpellAuto(): void {
  commit({ ...snapshot, mode: "auto" });
}

export function addSpellLanguage(id: PlannedLocale, appLocale: string): void {
  if (!isSupportedSpellLocale(id)) return;
  const base = effectiveSpellLanguages(snapshot, appLocale);
  const next = base.includes(id) ? base : [...base, id];
  commit({ ...snapshot, mode: "custom", languages: next });
}

export function removeSpellLanguage(id: PlannedLocale, appLocale: string): void {
  const base = effectiveSpellLanguages(snapshot, appLocale);
  const next = base.filter((l) => l !== id);
  // Keep at least one active writing language.
  if (next.length === 0) return;
  commit({ ...snapshot, mode: "custom", languages: next });
}

export function setSpellSubToggle(key: "accents" | "typos", on: boolean): void {
  const nextVal = Boolean(on);
  const accents = key === "accents" ? nextVal : snapshot.accents;
  const typos = key === "typos" ? nextVal : snapshot.typos;
  const enabled = !accents && !typos ? false : nextVal ? true : snapshot.enabled;
  commit({ ...snapshot, accents, typos, enabled });
}

export function addIgnoredWord(word: string): void {
  const clean = normalizeIgnoredWord(word);
  if (!clean) return;
  if (snapshot.ignored.includes(clean)) return;
  commit({ ...snapshot, ignored: [...snapshot.ignored, clean] });
}

export function removeIgnoredWord(word: string): void {
  const clean = normalizeIgnoredWord(word);
  const next = snapshot.ignored.filter((w) => w !== clean && w !== word);
  if (next.length === snapshot.ignored.length) return;
  commit({ ...snapshot, ignored: next });
}
