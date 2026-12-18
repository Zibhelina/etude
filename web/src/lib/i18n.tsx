// Web/mobile/desktop-renderer i18n runtime: device-local preference, lazy locale loading,
// dynamic `<html lang>`, Electron IPC sync, React hook, and locale-aware formatters.
import { createContext, useContext, useMemo, useSyncExternalStore, type ReactNode } from "react";
import enCatalogJson from "../../../i18n/locales/en.json";
import {
  APPROVED_LOCALES,
  LOCALE_INFO,
  PSEUDO_LOCALE,
  SOURCE_LOCALE,
  createTranslator,
  formatCurrency,
  formatFixed,
  formatFixedPercent,
  formatDate,
  formatDateTime,
  formatHour,
  formatList,
  formatNumber,
  formatPercent,
  formatRelativeTime,
  formatTime,
  formatUsd,
  intlLocale,
  isLocalePreference,
  localeInfo,
  pickCardStrings,
  cardFallbackLocales,
  resolveLocale,
  resolvePreference,
  translateError,
  type LocaleId,
  type LocaleInfo,
  type LocalePreference,
  type MessageCatalog,
  type TranslateParams,
} from "../../../src/i18n/index.ts";
import { desktopApp, storeSafeMessage } from "@/lib/platform";
export type { TranslateFn } from "../../../src/i18n/index.ts";

const KEY = "etude.locale";
export const I18N_EVENT = "etude:locale";

const IS_DEV = Boolean(import.meta.env?.DEV);
let allowPseudo = IS_DEV;

const enCatalog: MessageCatalog = { ...(enCatalogJson as MessageCatalog) };
const loadedCatalogs = new Map<string, MessageCatalog>([[SOURCE_LOCALE, enCatalog]]);

// Lazy-loaded locale chunks so adding new languages does not bloat the initial bundle.
const localeModules = import.meta.glob([
  "../../../i18n/locales/*.json",
  "!../../../i18n/locales/en.json",
  "!../../../i18n/locales/*.context.json",
  "!../../../i18n/locales/*.pending.json",
  "!../../../i18n/locales/*.review.json",
]) as Record<string, () => Promise<{ default: MessageCatalog }>>;

function loaderFor(locale: string): (() => Promise<{ default: MessageCatalog }>) | undefined {
  for (const [path, loader] of Object.entries(localeModules)) {
    if (path.endsWith(`/${locale}.json`)) return loader;
  }
  return undefined;
}

function systemLanguages(): readonly string[] {
  if (typeof navigator === "undefined") return [SOURCE_LOCALE];
  if (Array.isArray(navigator.languages) && navigator.languages.length) return navigator.languages;
  return navigator.language ? [navigator.language] : [SOURCE_LOCALE];
}

function queryOverride(): LocalePreference | null {
  try {
    if (typeof location === "undefined") return null;
    const raw = new URLSearchParams(location.search).get("lang") ?? new URLSearchParams(location.search).get("locale");
    if (!raw) return null;
    if (isLocalePreference(raw, allowPseudo)) return raw;
  } catch {}
  return null;
}

function readStoredPref(): LocalePreference {
  const override = queryOverride();
  if (override) return override;
  try {
    if (typeof localStorage === "undefined") return "auto";
    const raw = localStorage.getItem(KEY);
    if (raw && isLocalePreference(raw, allowPseudo)) return raw;
  } catch {}
  return "auto";
}

function allowedLocales(): readonly string[] {
  return allowPseudo ? [...APPROVED_LOCALES, PSEUDO_LOCALE] : APPROVED_LOCALES;
}

interface Snapshot {
  pref: LocalePreference;
  locale: LocaleId;
  system: LocaleId;
  version: number;
}

let pref: LocalePreference = readStoredPref();
let systemTags: readonly string[] = systemLanguages();
let activeLocale: LocaleId = resolvePreference(pref, systemTags, APPROVED_LOCALES, allowPseudo);
let version = 0;
let snapshot: Snapshot = {
  pref,
  locale: activeLocale,
  system: resolveLocale(systemTags, APPROVED_LOCALES),
  version,
};
let activeTranslate = createTranslator({
  locale: activeLocale,
  catalog: loadedCatalogs.get(activeLocale) ?? (activeLocale === PSEUDO_LOCALE ? enCatalog : {}),
  fallbackCatalog: enCatalog,
});

const listeners = new Set<() => void>();

function applyDocumentLang(locale: LocaleId) {
  if (typeof document === "undefined") return;
  document.documentElement.lang = intlLocale(locale);
  if (locale === PSEUDO_LOCALE) document.documentElement.dataset.pseudo = "1";
  else delete document.documentElement.dataset.pseudo;
}

function emit() {
  version += 1;
  activeTranslate = createTranslator({
    locale: activeLocale,
    catalog: loadedCatalogs.get(activeLocale) ?? (activeLocale === PSEUDO_LOCALE ? enCatalog : {}),
    fallbackCatalog: enCatalog,
  });
  snapshot = {
    pref,
    locale: activeLocale,
    system: resolveLocale(systemTags, APPROVED_LOCALES),
    version,
  };
  applyDocumentLang(activeLocale);
  for (const l of listeners) l();
  if (typeof window !== "undefined") {
    window.dispatchEvent(new CustomEvent(I18N_EVENT, { detail: { pref, locale: activeLocale } }));
  }
}

/** Merges lazy-loaded English catalog chunks into the shared source catalog and notifies listeners if keys were added. */
export function registerEnCatalog(part: MessageCatalog | undefined): void {
  if (!part) return;
  const missing: MessageCatalog = {};
  let added = false;
  for (const [key, value] of Object.entries(part)) {
    if (!Object.hasOwn(enCatalog, key)) {
      missing[key] = value;
      added = true;
    }
  }
  if (!added) return;
  Object.assign(enCatalog, missing);
  if (activeLocale === SOURCE_LOCALE || activeLocale === PSEUDO_LOCALE) emit();
}

async function ensureCatalog(locale: LocaleId): Promise<void> {
  if (locale === SOURCE_LOCALE || locale === PSEUDO_LOCALE) return;
  if (loadedCatalogs.has(locale)) return;
  const loader = loaderFor(locale);
  if (!loader) return;
  try {
    const mod = await loader();
    if (mod?.default) {
      loadedCatalogs.set(locale, mod.default);
      if (activeLocale === locale) emit();
    }
  } catch {}
}

export function currentLocale(): LocaleId {
  return activeLocale;
}

export function currentLocalePref(): LocalePreference {
  return pref;
}

export function detectedSystemLocale(): LocaleId {
  return resolveLocale(systemTags, APPROVED_LOCALES);
}

const APPROVED_LOCALE_INFO: readonly LocaleInfo[] = LOCALE_INFO.filter((l) => l.approved);
const resolveLocaleName = (id: string) => localeInfo(id)?.nativeName ?? id;

export function availableLocales(): readonly LocaleInfo[] {
  return APPROVED_LOCALE_INFO;
}

export function showPseudoOption(): boolean {
  return allowPseudo;
}

export function t(key: string, params?: TranslateParams): string {
  return activeTranslate(key, params);
}

export function cardStrings(): { locale: LocaleId; strings: Record<string, unknown>; stringLocales: Record<string, string> } {
  const catalog = loadedCatalogs.get(activeLocale) ?? (activeLocale === PSEUDO_LOCALE ? enCatalog : {});
  return {
    locale: activeLocale,
    strings: pickCardStrings(activeLocale, catalog, enCatalog, "card."),
    stringLocales: cardFallbackLocales(catalog, enCatalog, "card."),
  };
}

export function setLocalePref(
  next: LocalePreference,
  opts: { persist?: boolean; notifyDesktop?: boolean } = {},
): LocaleId {
  const clean: LocalePreference = isLocalePreference(next, allowPseudo) ? next : "auto";
  pref = clean;
  activeLocale = resolvePreference(pref, systemTags, APPROVED_LOCALES, allowPseudo);
  if (opts.persist !== false) {
    try {
      if (typeof localStorage !== "undefined") {
        if (clean === "auto") localStorage.removeItem(KEY);
        else localStorage.setItem(KEY, clean);
      }
    } catch {}
  }
  if (opts.notifyDesktop !== false) {
    void desktopApp()?.locale?.set(clean).catch(() => {});
  }
  emit();
  void ensureCatalog(activeLocale);
  return activeLocale;
}

let started = false;

/** Initializes locale on boot, updates `<html lang>` and stays synced with Electron and other tabs. */
export function startI18n() {
  if (started || typeof window === "undefined") return;
  started = true;
  applyDocumentLang(activeLocale);
  void ensureCatalog(activeLocale);

  const bridge = desktopApp()?.locale;
  if (bridge) {
    void bridge.get().then((res) => {
      allowPseudo = IS_DEV || res?.allowPseudo === true;
      if (res?.system) systemTags = [res.system, ...systemLanguages()];
      const stored = queryOverride() ?? (() => {
        try {
          const raw = localStorage.getItem(KEY);
          return raw && isLocalePreference(raw, allowPseudo) ? raw : null;
        } catch {
          return null;
        }
      })();
      if (stored) {
        setLocalePref(stored);
      } else if (res?.pref && isLocalePreference(res.pref, allowPseudo)) {
        setLocalePref(res.pref, { notifyDesktop: false });
      } else {
        setLocalePref(pref, { persist: false, notifyDesktop: false });
      }
    }).catch(() => {});
    bridge.onChange((d) => {
      if (d?.pref && isLocalePreference(d.pref, allowPseudo) && d.pref !== pref) {
        setLocalePref(d.pref, { notifyDesktop: false });
      }
    });
  }

  window.addEventListener("storage", (e) => {
    if (e.key !== KEY) return;
    const next = readStoredPref();
    if (next !== pref) setLocalePref(next, { persist: false, notifyDesktop: false });
  });

  window.addEventListener("languagechange", () => {
    systemTags = systemLanguages();
    if (pref === "auto") {
      const next = resolvePreference("auto", systemTags, APPROVED_LOCALES, allowPseudo);
      if (next !== activeLocale) {
        activeLocale = next;
        emit();
        void ensureCatalog(activeLocale);
      }
    }
  });
}

function subscribe(cb: () => void) {
  listeners.add(cb);
  return () => {
    listeners.delete(cb);
  };
}

function getSnapshot(): Snapshot {
  return snapshot;
}

const I18nContext = createContext<Snapshot>(snapshot);

/** Provides reactive locale updates to the React tree without reloading the page. */
export function I18nProvider({ children }: { children: ReactNode }) {
  const snap = useSyncExternalStore(subscribe, getSnapshot, getSnapshot);
  return <I18nContext.Provider value={snap}>{children}</I18nContext.Provider>;
}

export function useI18n() {
  const snap = useContext(I18nContext);
  // Also subscribe directly so components rendered outside I18nProvider (e.g. portals/tests) stay reactive.
  const live = useSyncExternalStore(subscribe, getSnapshot, getSnapshot);
  const s = live.version >= snap.version ? live : snap;
  const showPseudo = allowPseudo;
  return useMemo(
    () => ({
      pref: s.pref,
      locale: s.locale,
      systemLocale: s.system,
      setLocalePref,
      t,
      availableLocales: APPROVED_LOCALE_INFO,
      showPseudo,
      localeName: resolveLocaleName,
      fmtNumber,
      fmtPercent,
      fmtCurrency,
      fmtDate,
      fmtTime,
      fmtDateTime,
      fmtRelativeTime,
      fmtHour,
      fmtList,
    }),
    [s.pref, s.locale, s.system, s.version, showPseudo],
  );
}

// Imperative locale-aware formatters using the active Etude locale.
export const fmtNumber = (value: number, options?: Intl.NumberFormatOptions) =>
  formatNumber(activeLocale, value, options);
export const fmtFixed = (value: number, digits: number) => formatFixed(activeLocale, value, digits);
export const fmtFixedPercent = (ratio: number, digits: number) => formatFixedPercent(activeLocale, ratio, digits);
export const fmtPercent = (ratio: number, options?: Intl.NumberFormatOptions) =>
  formatPercent(activeLocale, ratio, options);
export const fmtCurrency = (amount: number, currency = "USD", options?: Intl.NumberFormatOptions) =>
  formatCurrency(activeLocale, amount, currency, options);
export const fmtUsd = (amount: number, digits: number, englishPrefix = "US$") => formatUsd(activeLocale, amount, digits, englishPrefix);
export const fmtDate = (value: Date | string | number, options?: Intl.DateTimeFormatOptions) =>
  formatDate(activeLocale, value, options);
export const fmtTime = (value: Date | string | number, options?: Intl.DateTimeFormatOptions) =>
  formatTime(activeLocale, value, options);
export const fmtDateTime = (value: Date | string | number, options?: Intl.DateTimeFormatOptions) =>
  formatDateTime(activeLocale, value, options);
export const fmtRelativeTime = (
  value: number,
  unit: Intl.RelativeTimeFormatUnit,
  options?: Intl.RelativeTimeFormatOptions,
) => formatRelativeTime(activeLocale, value, unit, options);
export const fmtHour = (hour: number) => formatHour(activeLocale, hour);
export const fmtList = (items: readonly string[], options?: Intl.ListFormatOptions) =>
  formatList(activeLocale, items, options);

export const translateApiError = (message: string, code?: string | null) =>
  translateError(t, message, code, activeLocale);

export const localizedStoreSafeMessage = (message: string, code?: string | null) =>
  storeSafeMessage(message, code, undefined, t);

export { allowedLocales, intlLocale, localeInfo, PSEUDO_LOCALE, SOURCE_LOCALE };
export type { LocaleId, LocaleInfo, LocalePreference, TranslateParams };
