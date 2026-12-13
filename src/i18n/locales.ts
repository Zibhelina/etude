// Supported locales, approval gates and BCP 47 tag resolution.

export const SOURCE_LOCALE = "en" as const;
export const PSEUDO_LOCALE = "en-XA" as const;

export const PLANNED_LOCALES = [
  "en",
  "pt-BR",
  "es",
  "fr",
  "de",
  "it",
  "nl",
  "pl",
  "ru",
  "uk",
  "tr",
  "id",
  "vi",
  "hi",
  "ja",
  "ko",
  "zh-CN",
  "zh-TW",
] as const;

export type PlannedLocale = (typeof PLANNED_LOCALES)[number];
export type LocaleId = PlannedLocale | typeof PSEUDO_LOCALE;
export type LocalePreference = "auto" | LocaleId;

export interface LocaleInfo {
  id: PlannedLocale;
  nativeName: string;
  englishName: string;
  /** True once reviewed and ready to appear in Settings for all users. */
  approved: boolean;
}

export const LOCALE_INFO: readonly LocaleInfo[] = [
  { id: "en", nativeName: "English", englishName: "English", approved: true },
  { id: "pt-BR", nativeName: "Português (Brasil)", englishName: "Portuguese (Brazil)", approved: true },
  { id: "es", nativeName: "Español", englishName: "Spanish", approved: true },
  { id: "fr", nativeName: "Français", englishName: "French", approved: true },
  { id: "de", nativeName: "Deutsch", englishName: "German", approved: true },
  { id: "it", nativeName: "Italiano", englishName: "Italian", approved: true },
  { id: "nl", nativeName: "Nederlands", englishName: "Dutch", approved: true },
  { id: "pl", nativeName: "Polski", englishName: "Polish", approved: true },
  { id: "ru", nativeName: "Русский", englishName: "Russian", approved: true },
  { id: "uk", nativeName: "Українська", englishName: "Ukrainian", approved: true },
  { id: "tr", nativeName: "Türkçe", englishName: "Turkish", approved: true },
  { id: "id", nativeName: "Bahasa Indonesia", englishName: "Indonesian", approved: true },
  { id: "vi", nativeName: "Tiếng Việt", englishName: "Vietnamese", approved: true },
  { id: "hi", nativeName: "हिन्दी", englishName: "Hindi", approved: true },
  { id: "ja", nativeName: "日本語", englishName: "Japanese", approved: true },
  { id: "ko", nativeName: "한국어", englishName: "Korean", approved: true },
  { id: "zh-CN", nativeName: "简体中文", englishName: "Chinese (Simplified)", approved: true },
  { id: "zh-TW", nativeName: "繁體中文", englishName: "Chinese (Traditional)", approved: true },
];

export const APPROVED_LOCALES: readonly PlannedLocale[] = LOCALE_INFO.filter((l) => l.approved).map((l) => l.id);

export function isPlannedLocale(value: string): value is PlannedLocale {
  return (PLANNED_LOCALES as readonly string[]).includes(value);
}

export function isLocaleId(value: string, includePseudo = false): value is LocaleId {
  if (value === PSEUDO_LOCALE) return includePseudo;
  return isPlannedLocale(value);
}

export function isLocalePreference(value: string, includePseudo = false): value is LocalePreference {
  return value === "auto" || isLocaleId(value, includePseudo);
}

export function localeInfo(id: string): LocaleInfo | undefined {
  return LOCALE_INFO.find((l) => l.id === id);
}

/** Effective BCP 47 tag for Intl APIs and `<html lang>`: pseudolocale formats like English. */
export function intlLocale(locale: string): string {
  return locale === PSEUDO_LOCALE ? SOURCE_LOCALE : locale;
}

function matchSingleTag(raw: string, allowed: Set<string>): LocaleId | null {
  const cleaned = raw.trim().replace(/_/g, "-");
  if (!cleaned) return null;
  const parts = cleaned.split("-").filter(Boolean);
  if (!parts.length) return null;

  const lang = parts[0].toLowerCase();
  const extension = parts.findIndex((part, i) => i > 0 && part.length === 1);
  const rest = parts.slice(1, extension < 0 ? undefined : extension).map((p) => p.toLowerCase());

  if (lang === "en" && rest.includes("xa") && allowed.has(PSEUDO_LOCALE)) {
    return PSEUDO_LOCALE;
  }

  // Exact match (case-insensitive)
  for (const candidate of allowed) {
    if (candidate.toLowerCase() === cleaned.toLowerCase()) return candidate as LocaleId;
  }

  // Chinese script and region rules
  if (lang === "zh") {
    const isTraditional = rest.includes("hant") || (!rest.includes("hans") && rest.some((p) => ["tw", "hk", "mo"].includes(p)));
    if (isTraditional) {
      if (allowed.has("zh-TW")) return "zh-TW";
      if (allowed.has("zh-CN")) return "zh-CN";
      return null;
    }
    if (allowed.has("zh-CN")) return "zh-CN";
    if (allowed.has("zh-TW")) return "zh-TW";
    return null;
  }

  // Portuguese variants map to pt-BR until pt-PT exists
  if (lang === "pt") {
    if (allowed.has("pt-BR")) return "pt-BR";
    return null;
  }

  // Legacy ISO 639-1 code for Indonesian (Android/Java)
  if (lang === "in" && allowed.has("id")) return "id";

  // Direct language match (e.g. es-MX -> es, fr-CA -> fr, de-CH -> de, ja-JP -> ja, ko-KR -> ko, en-GB -> en)
  if (allowed.has(lang)) return lang as LocaleId;

  // Fallback to any allowed locale sharing the base language
  for (const candidate of allowed) {
    if (candidate.toLowerCase().startsWith(`${lang}-`)) return candidate as LocaleId;
  }

  return null;
}

/**
 * Resolves a BCP 47 tag (or ordered preference list like `navigator.languages`) to the closest
 * available locale, falling back to `en`.
 */
export function resolveLocale(
  input: string | readonly string[] | null | undefined,
  available: readonly string[] = APPROVED_LOCALES,
): LocaleId {
  const allowed = new Set<string>(available.length ? available : [SOURCE_LOCALE]);
  if (typeof input === "string") {
    return matchSingleTag(input, allowed) ?? SOURCE_LOCALE;
  }
  if (Array.isArray(input)) {
    for (const tag of input) {
      if (typeof tag !== "string") continue;
      const hit = matchSingleTag(tag, allowed);
      if (hit) return hit;
    }
  }
  return SOURCE_LOCALE;
}

/** Resolves a stored preference ("auto" or explicit tag) against system tags and allowed locales. */
export function resolvePreference(
  pref: string | null | undefined,
  systemTags: string | readonly string[] | null | undefined,
  available: readonly string[] = APPROVED_LOCALES,
  includePseudo = false,
): LocaleId {
  const allowed = includePseudo && !available.includes(PSEUDO_LOCALE)
    ? [...available, PSEUDO_LOCALE]
    : [...available];
  if (pref && pref !== "auto") {
    if (pref === PSEUDO_LOCALE && includePseudo) return PSEUDO_LOCALE;
    const direct = matchSingleTag(pref, new Set(allowed));
    if (direct) return direct;
  }
  return resolveLocale(systemTags, allowed);
}
